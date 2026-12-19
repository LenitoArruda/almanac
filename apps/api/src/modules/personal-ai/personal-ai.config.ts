import { positiveInt } from '../agents/run-limits.config.js';

export type PersonalAiConfig = {
  /** Account ids or e-mails allowed to use the agent. Empty = feature off (spec 042, decision 1). */
  accounts: readonly string[];
  /** Connection of the restricted `personal_ai_agent` database role; empty = database tools off. */
  agentDatabaseUrl: string;
  model: string;
  transcriptionModel: string;
  speechModel: string;
  voice: string;
  maxAudioBytes: number;
  maxAudioSeconds: number;
  maxSteps: number;
  statementTimeoutMs: number;
  maxRows: number;
  webMaxBytes: number;
  webTimeoutMs: number;
  /** Repetitions of the same kind of request before a pattern memory is created. */
  patternThreshold: number;
  maxMemoriesInPrompt: number;
};

export const PERSONAL_AI_CONFIG = Symbol('PERSONAL_AI_CONFIG');

export function readPersonalAiConfig(
  env: NodeJS.ProcessEnv = process.env,
): PersonalAiConfig {
  return {
    accounts: (env.PERSONAL_AI_ACCOUNTS ?? '')
      .split(',')
      .map((item) => item.trim().toLowerCase())
      .filter((item) => item !== ''),
    agentDatabaseUrl: env.PERSONAL_AI_DATABASE_URL?.trim() ?? '',
    model:
      env.PERSONAL_AI_MODEL?.trim() ||
      env.MASTRA_MODEL?.trim() ||
      'openai/gpt-4o-mini',
    transcriptionModel:
      env.PERSONAL_AI_STT_MODEL?.trim() || 'gpt-4o-mini-transcribe',
    speechModel: env.PERSONAL_AI_TTS_MODEL?.trim() || 'gpt-4o-mini-tts',
    voice: env.PERSONAL_AI_VOICE?.trim() || 'alloy',
    // Proposals of spec 042, decision 6.
    maxAudioBytes: positiveInt(
      env.PERSONAL_AI_MAX_AUDIO_BYTES,
      10 * 1024 * 1024,
    ),
    maxAudioSeconds: positiveInt(env.PERSONAL_AI_MAX_AUDIO_SECONDS, 120),
    maxSteps: positiveInt(env.PERSONAL_AI_MAX_STEPS, 6),
    statementTimeoutMs: positiveInt(env.PERSONAL_AI_STATEMENT_TIMEOUT_MS, 5000),
    maxRows: positiveInt(env.PERSONAL_AI_MAX_ROWS, 200),
    webMaxBytes: positiveInt(env.PERSONAL_AI_WEB_MAX_BYTES, 1_000_000),
    webTimeoutMs: positiveInt(env.PERSONAL_AI_WEB_TIMEOUT_MS, 10_000),
    patternThreshold: positiveInt(env.PERSONAL_AI_PATTERN_THRESHOLD, 3),
    maxMemoriesInPrompt: positiveInt(env.PERSONAL_AI_MAX_MEMORIES, 30),
  };
}

/** Authorization of an account against the configured list (ids and e-mails, case-insensitive). */
export function isAuthorized(
  config: Pick<PersonalAiConfig, 'accounts'>,
  account: { id: string; email: string },
): boolean {
  return (
    config.accounts.includes(account.id.toLowerCase()) ||
    config.accounts.includes(account.email.toLowerCase())
  );
}
