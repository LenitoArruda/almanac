import { Inject, Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { checkOutput, checkRunInput } from '../agents/guardrails.js';
import {
  accountKeyOf,
  RunAdmission,
  RunLimitError,
  type RunLease,
} from '../agents/run-admission.js';
import { RunDeadline } from '../agents/run-deadline.js';
import {
  LimitReachedError,
  readRunLimits,
  validateRunInputSize,
} from '../agents/run-limits.config.js';
import { TokenMeter } from '../agents/run-meter.js';
import { splitIntoChunks } from '../chat/chat.service.js';
import { AuditService } from './audit.service.js';
import { MemoryService } from './memory.service.js';
import { PersonalAiAgent } from './personal-ai.agent.js';
import {
  PERSONAL_AI_CONFIG,
  type PersonalAiConfig,
} from './personal-ai.config.js';
import { LEARNING_SYSTEM, PERSONAL_AI_RULES } from './personal-ai.prompt.js';
import {
  PERSONAL_AI_MODEL,
  PERSONAL_AI_STORE,
  PersonalAiError,
  type ConversationTurn,
  type PersonalAiEvent,
  type PersonalAiModel,
  type PersonalAiStore,
  type VoiceReply,
} from './personal-ai.types.js';
import { VOICE_SERVICE, type VoiceService } from './voice.service.js';

const turnSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string(),
});
export const messageSchema = z.object({
  input: z.string().trim().min(1),
  history: z.array(turnSchema).max(100).optional(),
});

const learningSchema = z.object({
  memories: z
    .array(
      z.object({
        category: z.enum(['preference', 'fact', 'decision']),
        content: z.string(),
      }),
    )
    .max(3)
    .default([]),
  requestLabel: z.string().nullable().optional(),
});

export type VoiceInput = {
  audio: Buffer;
  mime: string;
  durationSeconds?: number;
  history?: ConversationTurn[];
};

const BLOCKED = 'Your request was blocked by the platform guardrails.';
const BUSY = 'Too many requests. Try again in a moment.';

/**
 * One turn of the Personal AI (spec 042): limits and guardrails of the platform
 * (specs 017/018), the agent loop, the verified answer, then learning. Text in
 * gives text out in streamed pieces; audio in gives audio out.
 */
@Injectable()
export class PersonalAiService {
  private readonly logger = new Logger(PersonalAiService.name);
  private readonly pending = new Set<Promise<void>>();

  /* eslint-disable no-dupe-args, no-redeclare --
     False positive: each `@Inject(...)` parameter decorator is read as a repeated
     parameter named `Inject`. It is how Nest injects by token. */
  constructor(
    private readonly agent: PersonalAiAgent,
    private readonly memory: MemoryService,
    private readonly audit: AuditService,
    private readonly admission: RunAdmission,
    @Inject(PERSONAL_AI_MODEL) private readonly model: PersonalAiModel,
    @Inject(PERSONAL_AI_STORE) private readonly store: PersonalAiStore,
    @Inject(VOICE_SERVICE) private readonly voice: VoiceService,
    @Inject(PERSONAL_AI_CONFIG) private readonly config: PersonalAiConfig,
  ) {}
  /* eslint-enable no-dupe-args, no-redeclare */

  /** Throws `invalid_request` for a malformed payload (before anything is sent anywhere). */
  validate(body: unknown): { input: string; history: ConversationTurn[] } {
    const parsed = messageSchema.safeParse(body);
    if (!parsed.success) {
      throw new PersonalAiError('invalid_request', 'Invalid message.');
    }
    return { input: parsed.data.input, history: parsed.data.history ?? [] };
  }

  /** Resolves when the background learning of earlier turns has finished (tests, shutdown). */
  async idle(): Promise<void> {
    await Promise.all([...this.pending]);
  }

  async *stream(
    accountId: string,
    payload: { input: string; history: ConversationTurn[] },
    signal?: AbortSignal,
  ): AsyncGenerator<PersonalAiEvent> {
    yield { type: 'thinking' };
    try {
      const text = await this.answer(
        accountId,
        payload.input,
        payload.history,
        signal,
      );
      for (const piece of splitIntoChunks(text)) {
        if (signal?.aborted) return;
        yield { type: 'chunk', text: piece };
      }
      yield { type: 'done' };
    } catch (error) {
      const known = error instanceof PersonalAiError ? error : null;
      yield {
        type: 'error',
        code: known?.code ?? 'run_failed',
        message: known?.message ?? 'Something went wrong. Try again.',
      };
    }
  }

  async respondToVoice(
    accountId: string,
    input: VoiceInput,
  ): Promise<VoiceReply> {
    if (input.audio.byteLength === 0) {
      throw new PersonalAiError('audio_invalid', 'That audio is empty.');
    }
    if (input.audio.byteLength > this.config.maxAudioBytes) {
      throw new PersonalAiError('audio_too_large', 'That audio is too large.');
    }
    if (
      input.durationSeconds !== undefined &&
      input.durationSeconds > this.config.maxAudioSeconds
    ) {
      throw new PersonalAiError('audio_too_large', 'That audio is too long.');
    }
    if (
      !/^audio\//i.test(input.mime) &&
      !/^video\/(webm|mp4)/i.test(input.mime)
    ) {
      throw new PersonalAiError('audio_invalid', 'That is not an audio file.');
    }

    // The slot is taken before any paid call, so a limited account does not spend transcription.
    const lease = this.acquire(accountId);
    try {
      let transcript: string;
      try {
        transcript = await this.voice.transcribe(input.audio, input.mime);
      } catch (error) {
        await this.audit.record(
          accountId,
          'voice_transcribe',
          'error',
          'Transcription failed.',
        );
        throw error;
      }
      await this.audit.record(
        accountId,
        'voice_transcribe',
        'ok',
        'Voice message transcribed.',
      );

      const text = await this.answer(
        accountId,
        transcript,
        input.history ?? [],
        undefined,
        lease,
      );
      try {
        const speech = await this.voice.synthesize(text);
        await this.audit.record(
          accountId,
          'voice_speak',
          'ok',
          'Voice reply generated.',
        );
        return {
          transcript,
          text,
          audio: speech.audio.toString('base64'),
          mime: speech.mime,
        };
      } catch {
        // The text is still delivered (CA20).
        await this.audit.record(
          accountId,
          'voice_speak',
          'error',
          'Voice reply failed.',
        );
        return { transcript, text, audio: null, mime: null };
      }
    } finally {
      lease.release();
    }
  }

  /** Same limits as any run of the account (spec 017): one shared allowance, not a second one. */
  private acquire(accountId: string): RunLease {
    try {
      return this.admission.acquire(accountKeyOf({ ownerId: accountId }));
    } catch (error) {
      if (error instanceof RunLimitError) {
        throw new PersonalAiError('rate_limited', BUSY);
      }
      throw error;
    }
  }

  /** The verified answer to one request. Throws `PersonalAiError` with a generic message. */
  async answer(
    accountId: string,
    input: string,
    history: ConversationTurn[],
    outer?: AbortSignal,
    held?: RunLease,
  ): Promise<string> {
    const limits = readRunLimits();
    if (validateRunInputSize({ input, history }, limits).length > 0) {
      throw new PersonalAiError('invalid_request', 'That message is too long.');
    }
    const refused = checkRunInput(input, history);
    if (refused) {
      await this.audit.record(
        accountId,
        'blocked',
        'denied',
        `Input guardrail: ${refused}`,
      );
      throw new PersonalAiError('blocked', BLOCKED);
    }

    const lease = held ?? this.acquire(accountId);
    const deadline = new RunDeadline(limits.maxDurationMs);
    try {
      const signal = outer
        ? AbortSignal.any([deadline.signal, outer])
        : deadline.signal;
      const text = await deadline.race(
        this.agent.respond({
          accountId,
          input,
          history,
          signal,
          meter: new TokenMeter(limits.tokenBudget),
        }),
      );
      if (text.trim() === '') {
        throw new PersonalAiError(
          'run_failed',
          'The assistant returned an empty answer. Try again.',
        );
      }
      const blocked = checkOutput(text, PERSONAL_AI_RULES);
      if (blocked) {
        await this.audit.record(
          accountId,
          'blocked',
          'denied',
          `Output guardrail: ${blocked}`,
        );
        throw new PersonalAiError('blocked', BLOCKED);
      }
      this.learnInBackground(accountId, input, text);
      return text;
    } catch (error) {
      if (error instanceof PersonalAiError) throw error;
      if (error instanceof LimitReachedError) {
        throw new PersonalAiError(
          'run_failed',
          'That request used too many resources. Try something smaller.',
        );
      }
      this.logger.warn(
        `Turn failed: ${error instanceof Error ? error.name : 'unknown'}`,
      );
      throw new PersonalAiError(
        'run_failed',
        'Something went wrong. Try again.',
      );
    } finally {
      deadline.dispose();
      // A lease taken by the caller (voice) is released by the caller.
      if (!held) lease.release();
    }
  }

  private learnInBackground(
    accountId: string,
    input: string,
    answer: string,
  ): void {
    const task = this.learn(accountId, input, answer)
      .catch(() => this.logger.warn('Learning step failed'))
      .finally(() => this.pending.delete(task));
    this.pending.add(task);
  }

  /** Learns from one exchange: durable memories, and a pattern memory when a kind of request repeats (CA8, CA9). */
  async learn(accountId: string, input: string, answer: string): Promise<void> {
    if (input.trim().length < 8) return;
    const limits = readRunLimits();
    const meter = new TokenMeter(limits.tokenBudget);
    meter.ensureAvailable();
    const reply = await this.model.complete({
      system: LEARNING_SYSTEM,
      messages: [
        {
          role: 'user',
          content: `USER: ${input}\n\nASSISTANT: ${answer.slice(0, 1500)}`,
        },
      ],
      maxOutputTokens: 400,
      signal: AbortSignal.timeout(30_000),
    });
    const parsed = parseLearning(reply.text);
    if (!parsed) return;
    for (const item of parsed.memories) {
      await this.memory.remember(accountId, { ...item, origin: 'agent' });
    }
    const label = parsed.requestLabel
      ?.toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40);
    if (label) {
      const count = await this.store.bumpSignal(accountId, label);
      if (count === this.config.patternThreshold) {
        await this.memory.remember(accountId, {
          category: 'pattern',
          content: `The user often asks for: ${label.replace(/-/g, ' ')} (${count} times). Anticipate the format and offer to make it a routine.`,
          origin: 'pattern',
        });
      }
    }
  }
}

function parseLearning(raw: string) {
  const text = raw.trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  const first = text.indexOf('{');
  const last = text.lastIndexOf('}');
  if (first < 0 || last <= first) return null;
  try {
    const parsed = learningSchema.safeParse(
      JSON.parse(text.slice(first, last + 1)),
    );
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
