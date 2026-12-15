import { describe, expect, it, vi } from 'vitest';
import { LimitReachedError } from '../agents/run-limits.config.js';
import { TokenMeter } from '../agents/run-meter.js';
import {
  openaiInputSchema,
  readOpenaiToolConfig,
  runOpenai,
} from './openai.tool.js';

const config = { timeoutMs: 1000, maxTokens: 100, model: 'gpt-4o-mini' };
const env = { OPENAI_API_KEY: 'sk-secret' } as NodeJS.ProcessEnv;
const body = {
  model: 'gpt-4o-mini-2024',
  choices: [{ message: { content: 'Answer' } }],
  usage: { total_tokens: 42 },
};
const ok = (payload: unknown, status = 200) =>
  vi.fn().mockResolvedValue(new Response(JSON.stringify(payload), { status }));

describe('runOpenai', () => {
  it('sends the prompt without tools and returns the answer', async () => {
    const fetchImpl = ok(body);
    const out = await runOpenai(
      { prompt: 'hi' },
      config,
      env,
      fetchImpl as never,
    );
    expect(out).toMatchObject({
      response: 'Answer',
      model: 'gpt-4o-mini-2024',
      totalTokens: 42,
    });
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.openai.com/v1/chat/completions');
    const sent = JSON.parse(init.body as string);
    expect(sent).toMatchObject({ model: 'gpt-4o-mini', max_tokens: 100 });
    expect(sent.tools).toBeUndefined();
  });

  it('fails without a key and never calls OpenAI', async () => {
    const fetchImpl = ok(body);
    await expect(
      runOpenai({ prompt: 'hi' }, config, {}, fetchImpl as never),
    ).rejects.toThrow('OPENAI_API_KEY is missing');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('reports HTTP errors without leaking the key or body', async () => {
    const failure = runOpenai(
      { prompt: 'hi' },
      config,
      env,
      ok({ error: { message: 'bad key sk-secret' } }, 401) as never,
    );
    await expect(failure).rejects.toThrow('OpenAI responded with 401');
    await expect(failure).rejects.not.toThrow(/sk-secret/);
  });

  it('handles network errors and unexpected formats', async () => {
    await expect(
      runOpenai(
        { prompt: 'hi' },
        config,
        env,
        vi.fn().mockRejectedValue(new Error('sk-secret')) as never,
      ),
    ).rejects.toThrow('network error or timeout');
    await expect(
      runOpenai({ prompt: 'hi' }, config, env, ok({ nope: true }) as never),
    ).rejects.toThrow('unexpected response');
  });
});

describe('runOpenai inside a run (spec 017)', () => {
  const usageBody = {
    ...body,
    usage: { total_tokens: 42, prompt_tokens: 30, completion_tokens: 12 },
  };

  it('records the provider tokens in the run budget (CA3/CA4)', async () => {
    const tokens = new TokenMeter(1000);
    await runOpenai({ prompt: 'hi' }, config, env, ok(usageBody) as never, {
      tokens,
    });
    expect(tokens.tokens).toEqual({
      inputTokens: 30,
      outputTokens: 12,
      estimated: false,
    });
  });

  it('estimates when the provider sends only a total', async () => {
    const tokens = new TokenMeter(1000);
    await runOpenai({ prompt: 'hi' }, config, env, ok(body) as never, {
      tokens,
    });
    expect(tokens.tokens.estimated).toBe(true);
    expect(tokens.total).toBe(42);
  });

  it('does not call OpenAI once the budget is spent', async () => {
    const tokens = new TokenMeter(10);
    tokens.record(
      { inputTokens: 10, outputTokens: 0 },
      { input: 0, output: 0 },
    );
    const fetchImpl = ok(body);
    await expect(
      runOpenai({ prompt: 'hi' }, config, env, fetchImpl as never, { tokens }),
    ).rejects.toBeInstanceOf(LimitReachedError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('caps max_tokens by the per-generation limit and forwards the run signal', async () => {
    const fetchImpl = ok(body);
    const controller = new AbortController();
    await runOpenai({ prompt: 'hi' }, config, env, fetchImpl as never, {
      maxOutputTokens: 50,
      signal: controller.signal,
    });
    const [, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(init.body as string).max_tokens).toBe(50);
    controller.abort();
    expect(init.signal?.aborted).toBe(true);
  });
});

describe('openai input and config', () => {
  it('validates the prompt', () => {
    expect(openaiInputSchema.safeParse({ prompt: ' ' }).success).toBe(false);
    expect(
      openaiInputSchema.safeParse({ prompt: 'x'.repeat(20001) }).success,
    ).toBe(false);
  });
  it('uses defaults', () => {
    expect(readOpenaiToolConfig({})).toEqual({
      timeoutMs: 60000,
      maxTokens: 1024,
      model: 'gpt-4o-mini',
    });
  });
});
