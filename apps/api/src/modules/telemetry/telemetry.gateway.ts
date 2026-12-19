import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import {
  ConnectedSocket,
  MessageBody,
  type OnGatewayConnection,
  type OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
} from '@nestjs/websockets';
import type { IncomingMessage } from 'node:http';
import type { WebSocket } from 'ws';
import { AUTH_CONFIG, type AuthConfig } from '../auth/auth.config.js';
import { AuthService } from '../auth/auth.service.js';
import { parseCookies, SESSION_COOKIE } from '../auth/cookies.js';
import { SecurityLog } from '../auth/security-log.js';
import {
  TelemetryHub,
  type ServerMessage,
  type TelemetryConnection,
} from './telemetry.hub.js';

/** Path of the telemetry WebSocket. */
export const TELEMETRY_PATH = '/telemetry';

type VerifyInfo = { origin: string; secure: boolean; req: IncomingMessage };
type VerifyCallback = (
  result: boolean,
  code?: number,
  message?: string,
) => void;
type Verifier = (info: VerifyInfo, callback: VerifyCallback) => void;

/**
 * `verifyClient` is fixed in the gateway decorator, before any provider
 * exists, so each application registers its verifier here, keyed by its HTTP
 * server (several apps can live in one process, e.g. in tests).
 */
const verifiers = new WeakMap<object, Verifier>();
/** Who the handshake of a request authenticated, read again when it connects. */
const handshakes = new WeakMap<
  IncomingMessage,
  { accountId: string; token: string }
>();

function verifyClient(info: VerifyInfo, callback: VerifyCallback): void {
  const server = (info.req.socket as unknown as { server?: object }).server;
  const verifier = server ? verifiers.get(server) : undefined;
  if (!verifier) {
    callback(false, 503, 'Service Unavailable');
    return;
  }
  verifier(info, callback);
}

const HEARTBEAT_MS = 30_000;

/**
 * Live telemetry over WebSocket (spec 026). The handshake needs the console
 * session cookie and the console `Origin`; subscriptions are checked per
 * account by the hub. The WebSocket adapter of the app must be `WsAdapter`.
 */
@Injectable()
@WebSocketGateway({ path: TELEMETRY_PATH, verifyClient })
export class TelemetryGateway
  implements
    OnGatewayConnection,
    OnGatewayDisconnect,
    OnModuleInit,
    OnModuleDestroy
{
  private readonly logger = new Logger(TelemetryGateway.name);
  private readonly connections = new Map<WebSocket, TelemetryConnection>();
  private readonly alive = new WeakMap<WebSocket, boolean>();
  private server: object | undefined;
  private heartbeat: NodeJS.Timeout | undefined;

  constructor(
    private readonly hub: TelemetryHub,
    private readonly auth: AuthService,
    private readonly securityLog: SecurityLog,
    private readonly httpAdapterHost: HttpAdapterHost,
    @Inject(AUTH_CONFIG) private readonly config: AuthConfig,
  ) {}

  onModuleInit(): void {
    const server = this.httpAdapterHost.httpAdapter?.getHttpServer() as
      object | undefined;
    if (server) {
      this.server = server;
      verifiers.set(server, (info, callback) => this.handshake(info, callback));
    }
    // Finds connections that vanished without a close (network drop).
    this.heartbeat = setInterval(() => {
      for (const client of this.connections.keys()) {
        if (this.alive.get(client) === false) {
          client.terminate();
          continue;
        }
        this.alive.set(client, false);
        try {
          client.ping();
        } catch {
          client.terminate();
        }
      }
    }, HEARTBEAT_MS);
    this.heartbeat.unref();
  }

  onModuleDestroy(): void {
    if (this.heartbeat) clearInterval(this.heartbeat);
    if (this.server) verifiers.delete(this.server);
  }

  /** CA11: no session or another `Origin` never gets a connection. */
  private handshake(info: VerifyInfo, callback: VerifyCallback): void {
    const origin = info.req.headers.origin;
    if (origin && origin.replace(/\/+$/, '') !== this.config.webOrigin) {
      this.securityLog.event('telemetry_refused', { reason: 'origin' });
      callback(false, 403, 'Origin not allowed');
      return;
    }
    const token = parseCookies(info.req.headers.cookie)[SESSION_COOKIE];
    if (!token) {
      this.securityLog.event('telemetry_refused', { reason: 'no_session' });
      callback(false, 401, 'Unauthorized');
      return;
    }
    this.auth
      .authenticate(token)
      .then((principal) => {
        if (!principal) {
          this.securityLog.event('telemetry_refused', {
            reason: 'invalid_session',
          });
          callback(false, 401, 'Unauthorized');
          return;
        }
        if (!this.hub.canConnect(principal.id)) {
          this.securityLog.event('telemetry_refused', {
            accountId: principal.id,
            reason: 'connection_limit',
          });
          callback(false, 429, 'Too Many Connections');
          return;
        }
        handshakes.set(info.req, { accountId: principal.id, token });
        callback(true);
      })
      .catch((error: unknown) => {
        this.logger.warn(
          `Telemetry handshake failed: ${error instanceof Error ? error.message : String(error)}`,
        );
        callback(false, 503, 'Service Unavailable');
      });
  }

  handleConnection(client: WebSocket, request: IncomingMessage): void {
    const who = handshakes.get(request);
    handshakes.delete(request);
    if (!who) {
      client.close(1008, 'unauthorized');
      return;
    }
    const connection = this.hub.open(client, who.accountId, who.token);
    if (!connection) return;
    this.connections.set(client, connection);
    this.alive.set(client, true);
    client.on('pong', () => this.alive.set(client, true));
  }

  handleDisconnect(client: WebSocket): void {
    const connection = this.connections.get(client);
    this.connections.delete(client);
    if (connection) this.hub.release(connection);
  }

  @SubscribeMessage('subscribe')
  subscribe(
    @ConnectedSocket() client: WebSocket,
    @MessageBody() body: unknown,
  ): Promise<ServerMessage> | ServerMessage {
    const connection = this.connections.get(client);
    if (!connection) return { event: 'refused', data: { reason: 'closed' } };
    return this.hub.subscribe(connection, body);
  }

  @SubscribeMessage('unsubscribe')
  unsubscribe(
    @ConnectedSocket() client: WebSocket,
    @MessageBody() body: unknown,
  ): ServerMessage {
    const connection = this.connections.get(client);
    if (!connection) return { event: 'refused', data: { reason: 'closed' } };
    return this.hub.unsubscribeFrom(connection, body);
  }
}
