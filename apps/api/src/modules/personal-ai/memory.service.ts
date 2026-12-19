import { Inject, Injectable } from '@nestjs/common';
import { detectCredentials } from '../agents/guardrails.js';
import { AuditService } from './audit.service.js';
import {
  PERSONAL_AI_CONFIG,
  type PersonalAiConfig,
} from './personal-ai.config.js';
import {
  PERSONAL_AI_STORE,
  PersonalAiError,
  type Memory,
  type MemoryCategory,
  type MemoryOrigin,
  type PersonalAiStore,
} from './personal-ai.types.js';

const MAX_MEMORY_CHARS = 500;

/** Digit runs that look like a card (13-19 digits, Luhn) or a national id (CPF / SSN). */
function looksLikeSensitiveNumber(text: string): boolean {
  if (/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/.test(text)) return true; // CPF
  if (/\b\d{3}-\d{2}-\d{4}\b/.test(text)) return true; // SSN
  for (const match of text.matchAll(/\b(?:\d[ -]?){13,19}\b/g)) {
    const digits = match[0].replace(/\D/g, '');
    if (digits.length < 13 || digits.length > 19) continue;
    let sum = 0;
    let double = false;
    for (let i = digits.length - 1; i >= 0; i -= 1) {
      let n = Number(digits[i]);
      if (double) {
        n *= 2;
        if (n > 9) n -= 9;
      }
      sum += n;
      double = !double;
    }
    if (sum % 10 === 0) return true;
  }
  return false;
}

/**
 * What the agent never memorizes (spec 042, decision 4): credentials and
 * secrets, payment data and identification documents, even if the user types them.
 */
export function isMemorizable(content: string): boolean {
  return !detectCredentials(content) && !looksLikeSensitiveNumber(content);
}

const words = (text: string) =>
  new Set(
    text
      .toLowerCase()
      .split(/\W+/)
      .filter((word) => word.length > 2),
  );

/** The agent's learned memories: save, relevance for the prompt, edit and forget. */
@Injectable()
export class MemoryService {
  /* eslint-disable no-dupe-args, no-redeclare --
     False positive: each `@Inject(...)` parameter decorator is read as a repeated
     parameter named `Inject`. It is how Nest injects by token. */
  constructor(
    @Inject(PERSONAL_AI_STORE) private readonly store: PersonalAiStore,
    @Inject(PERSONAL_AI_CONFIG) private readonly config: PersonalAiConfig,
    private readonly audit: AuditService,
  ) {}
  /* eslint-enable no-dupe-args, no-redeclare */

  list(accountId: string): Promise<Memory[]> {
    return this.store.listMemories(accountId);
  }

  /** Returns null (and audits a denial) when the content must not be memorized. */
  async remember(
    accountId: string,
    input: { category: MemoryCategory; content: string; origin: MemoryOrigin },
  ): Promise<Memory | null> {
    const content = input.content
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_MEMORY_CHARS);
    if (content === '') return null;
    if (!isMemorizable(content)) {
      await this.audit.record(
        accountId,
        'memory_save',
        'denied',
        'Refused to memorize sensitive data.',
      );
      return null;
    }
    const existing = (await this.store.listMemories(accountId)).find(
      (memory) => memory.content.toLowerCase() === content.toLowerCase(),
    );
    if (existing) {
      const updated = await this.store.updateMemory(
        accountId,
        existing.id,
        content,
      );
      return updated ?? existing;
    }
    const created = await this.store.addMemory(accountId, {
      ...input,
      content,
    });
    await this.audit.record(
      accountId,
      'memory_save',
      'ok',
      `${input.category}: ${content}`,
    );
    return created;
  }

  async edit(
    accountId: string,
    id: string,
    content: string,
  ): Promise<Memory | null> {
    const clean = content.replace(/\s+/g, ' ').trim();
    if (
      clean === '' ||
      clean.length > MAX_MEMORY_CHARS ||
      !isMemorizable(clean)
    ) {
      throw new PersonalAiError(
        'invalid_request',
        'That memory text is not valid.',
      );
    }
    const updated = await this.store.updateMemory(accountId, id, clean);
    if (updated)
      await this.audit.record(accountId, 'memory_update', 'ok', clean);
    return updated;
  }

  async forget(accountId: string, id: string): Promise<boolean> {
    const removed = await this.store.deleteMemory(accountId, id);
    if (removed)
      await this.audit.record(
        accountId,
        'memory_delete',
        'ok',
        `Memory ${id} removed.`,
      );
    return removed;
  }

  /** Forgets the memories whose text contains the phrase; returns how many. */
  async forgetMatching(accountId: string, phrase: string): Promise<number> {
    const needle = phrase.trim().toLowerCase();
    if (needle.length < 3) return 0;
    let count = 0;
    for (const memory of await this.store.listMemories(accountId)) {
      if (
        memory.content.toLowerCase().includes(needle) &&
        (await this.forget(accountId, memory.id))
      ) {
        count += 1;
      }
    }
    return count;
  }

  /** The memories most relevant to a request (word overlap, then recency), capped for the prompt. */
  async relevantFor(accountId: string, query: string): Promise<Memory[]> {
    const memories = await this.store.listMemories(accountId);
    const queryWords = words(query);
    return memories
      .map((memory, index) => {
        const overlap = [...words(memory.content)].filter((w) =>
          queryWords.has(w),
        ).length;
        // Preferences and patterns shape every answer; facts need a match to be worth the space.
        const base =
          memory.category === 'preference' || memory.category === 'pattern'
            ? 1
            : 0;
        return { memory, score: overlap * 2 + base - index * 0.001 };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, this.config.maxMemoriesInPrompt)
      .map((item) => item.memory);
  }
}
