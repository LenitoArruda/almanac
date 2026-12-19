import type { INestApplication } from '@nestjs/common';
import { WsAdapter } from '@nestjs/platform-ws';
import { Test } from '@nestjs/testing';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { AgentsRepository } from '../agents/agents.repository.js';
import { AUTH_CONFIG } from '../auth/auth.config.js';
import { AuthService } from '../auth/auth.service.js';
import { SecurityLog } from '../auth/security-log.js';
import { TELEMETRY_CONFIG, type TelemetryConfig } from './telemetry.config.js';
import { TelemetryGateway } from './telemetry.gateway.js';
import { TelemetryHub } from './telemetry.hub.js';
import { TelemetryService } from './telemetry.service.js';

const ORIGIN = 'http://localhost:5173';
const ACCOUNT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ACCOUNT_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const AGENT_A = '11111111-1111-4111-8111-111111111111';
const AGENT_B = '22222222-2222-4222-8222-222222222222';

const config: TelemetryConfig = {
  maxConnectionsPerAccount: 2,
  maxSubscriptionsPerConnection: 200,
  maxEventsPerSecond: 20,
  sessionCheckIntervalMs: 40,
  maxBufferedBytes: 4 * 1024 * 1024,
};

type Message = { event: string; data: Record<string, unknown> };

/** Opens a socket and records every message it receives. */
function open(
  port: number,
  headers: Record<string, string>,
): Promise<{
  socket: WebSocket;
  messages: Message[];
  next: (event: string) => Promise<Message>;
}> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/telemetry`, {
      headers,
    });
    const messages: Message[] = [];
    const waiting: { event: string; done: (message: Message) => void }[] = [];
    socket.on('message', (raw: Buffer) => {
      const message = JSON.parse(raw.toString()) as Message;
      const index = waiting.findIndex((wait) => wait.event === message.event);
      if (index >= 0) {
        const [wait] = waiting.splice(index, 1);
        wait?.done(message);
      } else {
        messages.push(message);
      }
    });
    const next = (event: string) =>
      new Promise<Message>((done) => {
        const found = messages.find((message) => message.event === event);
        if (found) {
          messages.splice(messages.indexOf(found), 1);
          done(found);
        } else waiting.push({ event, done });
      });
    socket.once('open', () => resolve({ socket, messages, next }));
    socket.once('unexpected-response', (_request, response) =>
      reject(new Error(`status ${response.statusCode}`)),
    );
    socket.once('error', (error: Error) => reject(error));
  });
}

describe('TelemetryGateway over a real WebSocket (spec 026)', () => {
  let app: INestApplication;
  let port: number;
  let bus: TelemetryService;
  let hub: TelemetryHub;
  let sessions: Map<string, string>;
  let securityEvents: { type: string; fields: unknown }[];

  beforeEach(async () => {
    sessions = new Map([
      ['tok-a', ACCOUNT_A],
      ['tok-a2', ACCOUNT_A],
      ['tok-a3', ACCOUNT_A],
      ['tok-b', ACCOUNT_B],
    ]);
    securityEvents = [];
    const owners: Record<string, string> = {
      [AGENT_A]: ACCOUNT_A,
      [AGENT_B]: ACCOUNT_B,
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        TelemetryService,
        TelemetryHub,
        TelemetryGateway,
        { provide: TELEMETRY_CONFIG, useValue: config },
        { provide: AUTH_CONFIG, useValue: { webOrigin: ORIGIN } },
        {
          provide: AuthService,
          useValue: {
            authenticate: (token: string) => {
              const id = sessions.get(token);
              return Promise.resolve(
                id ? { id, email: 'x', ragNamespace: '' } : null,
              );
            },
          },
        },
        {
          provide: SecurityLog,
          useValue: {
            event: (type: string, fields: unknown) =>
              securityEvents.push({ type, fields }),
          },
        },
        {
          provide: AgentsRepository,
          useValue: {
            findById: (id: string) =>
              Promise.resolve(owners[id] ? { id, ownerId: owners[id] } : null),
          },
        },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useWebSocketAdapter(new WsAdapter(app));
    await app.listen(0);
    port = (app.getHttpServer().address() as AddressInfo).port;
    bus = moduleRef.get(TelemetryService);
    hub = moduleRef.get(TelemetryHub);
  });
  afterEach(() => app.close());

  const cookie = (token: string) => `almanac_session=${token}`;
  const good = (token = 'tok-a') => ({ Cookie: cookie(token), Origin: ORIGIN });

  it('refuses without a session, with a forged session and from another Origin (CA11)', async () => {
    await expect(open(port, { Origin: ORIGIN })).rejects.toThrow('status 401');
    await expect(
      open(port, { Cookie: cookie('forged'), Origin: ORIGIN }),
    ).rejects.toThrow('status 401');
    await expect(
      open(port, { Cookie: cookie('tok-a'), Origin: 'http://evil.example' }),
    ).rejects.toThrow('status 403');
    expect(hub.size).toBe(0);
    expect(securityEvents.map((item) => item.type)).toEqual([
      'telemetry_refused',
      'telemetry_refused',
      'telemetry_refused',
    ]);
  });

  it('serves a subscribed agent and nothing of other accounts (CA3, CA10, CA11)', async () => {
    const client = await open(port, good());
    client.socket.send(
      JSON.stringify({
        event: 'subscribe',
        data: { channel: 'agent', agentId: AGENT_A },
      }),
    );
    const ack = await client.next('subscribed');
    expect(ack.data).toMatchObject({ channel: 'agent', agentId: AGENT_A });

    client.socket.send(
      JSON.stringify({
        event: 'subscribe',
        data: { channel: 'agent', agentId: AGENT_B },
      }),
    );
    const refused = await client.next('refused');
    expect(refused.data).toMatchObject({ reason: 'not_found' });

    bus.publishAgent(ACCOUNT_B, AGENT_B, { type: 'agent.removed' });
    bus.publishAgent(ACCOUNT_A, AGENT_A, {
      type: 'agent.updated',
      name: 'Renamed',
      status: 'active',
    });
    const event = await client.next('telemetry');
    expect(event.data).toMatchObject({
      type: 'agent.updated',
      agentId: AGENT_A,
      name: 'Renamed',
    });
    expect(client.messages.filter((m) => m.event === 'telemetry')).toHaveLength(
      0,
    );
    client.socket.close();
  });

  it('accepts a client without Origin when the session is valid (not a browser)', async () => {
    const client = await open(port, { Cookie: cookie('tok-a') });
    client.socket.close();
  });

  it('refuses the connection over the account limit with 429 (CA18)', async () => {
    const one = await open(port, good('tok-a'));
    const two = await open(port, good('tok-a2'));
    await expect(open(port, good('tok-a3'))).rejects.toThrow('status 429');
    // Another account is not affected, and the open ones keep working.
    const other = await open(port, good('tok-b'));
    expect(hub.size).toBe(3);
    for (const client of [one, two, other]) client.socket.close();
  });

  it('closes the connection after the session ends, within the check interval (CA12)', async () => {
    const client = await open(port, good());
    const closed = new Promise<number>((resolve) =>
      client.socket.once('close', (code: number) => resolve(code)),
    );
    sessions.delete('tok-a');
    expect(await closed).toBe(4401);
    expect(hub.size).toBe(0);
  });

  it('frees everything when the client disconnects (CA15)', async () => {
    const client = await open(port, good());
    client.socket.send(
      JSON.stringify({ event: 'subscribe', data: { channel: 'account' } }),
    );
    await client.next('subscribed');
    expect(hub.size).toBe(1);
    const closed = new Promise((resolve) =>
      client.socket.once('close', resolve),
    );
    client.socket.close();
    await closed;
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(hub.size).toBe(0);
    expect(securityEvents.map((item) => item.type)).toContain(
      'telemetry_closed',
    );
  });

  it('ignores malformed messages without dropping the connection', async () => {
    const client = await open(port, good());
    client.socket.send('not json');
    client.socket.send(
      JSON.stringify({ event: 'subscribe', data: { channel: 'x' } }),
    );
    const refused = await client.next('refused');
    expect(refused.data).toMatchObject({ reason: 'invalid_request' });
    expect(client.socket.readyState).toBe(WebSocket.OPEN);
    client.socket.close();
  });
});
