import { z } from 'zod';
import type { TokenMeterPort } from '../agents/run-meter.js';

export const openaiInputSchema = z.object({
  prompt: z
    .string()
    .trim()
    .min(1)
    .max(20000)
    .describe('The task or question to delegate to OpenAI'),
});

export type OpenaiInput = z.infer<typeof openaiInputSchema>;

export type OpenaiResult = {
  response: string;
  model: string;
  durationMs: number;
  totalTokens?: number;
};

export type OpenaiToolConfig = {
  timeoutMs: number;
  maxTokens: number;
  model: string;
};

const CHAT_COMPLETIONS_URL = 'https://api.openai.com/v1/chat/completions';
const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_MAX_TOKENS = 1024;
const DEFAULT_MODEL = 'gpt-4o-mini';

const responseSchema = z.object({
  model: z.string(),
  choices: z
    .array(z.object({ message: z.object({ content: z.string().nullable() }) }))
    .min(1),
  usage: z
    .object({
      total_tokens: z.number(),
      prompt_tokens: z.number().optional(),
      completion_tokens: z.number().optional(),
    })
    .optional(),
});

function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function readOpenaiToolConfig(
  env: NodeJS.ProcessEnv = process.env,
): OpenaiToolConfig {
  return {
    timeoutMs: positiveInt(env.OPENAI_TOOL_TIMEOUT_MS, DEFAULT_TIMEOUT_MS),
    maxTokens: positiveInt(env.OPENAI_TOOL_MAX_TOKENS, DEFAULT_MAX_TOKENS),
    model: env.OPENAI_TOOL_MODEL?.trim() || DEFAULT_MODEL,
  };
}

/** What the calling run lends to the tool: its budget, its time limit and its output cap (spec 017). */
export type OpenaiRunContext = {
  tokens?: TokenMeterPort;
  signal?: AbortSignal;
  maxOutputTokens?: number;
};

/** Delegates a single prompt to OpenAI (Chat Completions, no tools) and returns the answer. */
export async function runOpenai(
  input: OpenaiInput,
  config: OpenaiToolConfig = readOpenaiToolConfig(),
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl: typeof fetch = fetch,
  run: OpenaiRunContext = {},
): Promise<OpenaiResult> {
  const apiKey = env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('OpenAI tool is not configured: OPENAI_API_KEY is missing');
  }
  // No new model call once the run's token budget is spent (spec 017, CA3).
  run.tokens?.ensureAvailable();
  const maxTokens = Math.min(
    config.maxTokens,
    run.maxOutputTokens ?? Number.POSITIVE_INFINITY,
  );
  const timeout = AbortSignal.timeout(config.timeoutMs);

  const startedAt = Date.now();
  let response: Response;
  try {
    response = await fetchImpl(CHAT_COMPLETIONS_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: config.model,
        max_tokens: maxTokens,
        messages: [{ role: 'user', content: input.prompt }],
      }),
      signal: run.signal ? AbortSignal.any([timeout, run.signal]) : timeout,
    });
  } catch (error) {
    // Never forward transport details (they may include request data).
    throw new Error(
      `OpenAI request failed (network error or timeout after ${config.timeoutMs} ms)`,
      { cause: error },
    );
  }

  if (!response.ok) {
    throw new Error(`OpenAI responded with ${response.status}`);
  }

  const parsed = responseSchema.safeParse(await response.json());
  if (!parsed.success) {
    throw new Error('OpenAI returned an unexpected response');
  }

  const content = parsed.data.choices[0]?.message.content ?? '';
  run.tokens?.record(
    {
      inputTokens: parsed.data.usage?.prompt_tokens,
      outputTokens: parsed.data.usage?.completion_tokens,
      totalTokens: parsed.data.usage?.total_tokens,
    },
    { input: input.prompt.length, output: content.length },
  );

  return {
    response: content,
    model: parsed.data.model,
    durationMs: Date.now() - startedAt,
    totalTokens: parsed.data.usage?.total_tokens,
  };
}
