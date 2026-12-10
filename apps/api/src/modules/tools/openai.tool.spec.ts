import { describe, expect, it, vi } from 'vitest';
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
