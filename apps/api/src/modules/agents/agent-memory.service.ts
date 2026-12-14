import { Injectable } from '@nestjs/common';
import type { RunMemory } from '../tools/tool-context.js';
import {
  AgentMemoryRepository,
  type MemoryFact,
} from './agent-memory.repository.js';
import { maskSecrets } from './secrets.js';

/** Platform limits for agent memory (spec 012, decision 1). */
export const MEMORY_LIMITS = {
  maxKeys: 100,
  maxKeyLength: 100,
  maxValueLength: 2000,
  /** Facts injected with their values in every iteration. */
  topFacts: 20,
  topFactsChars: 4000,
  /** Short-term notes of a single run. */
  maxNotes: 20,
  maxNoteValueLength: 1000,
} as const;

/** Tools whose presence turns on long-term memory injection. */
export const LONG_TERM_MEMORY_TOOLS = [
  'memory.save',
  'memory.forget',
  'memory.recall',
] as const;

export function hasLongTermMemory(tools: string[]): boolean {
  return LONG_TERM_MEMORY_TOOLS.some((id) => tools.includes(id));
}

export type MemoryNote = { key: string; value: string };

/** What a run knows from long-term memory at the start of an iteration. */
export type MemorySnapshot = {
  facts: { key: string; value: string }[];
  /** Keys that did not fit; readable with `memory.recall`. */
  otherKeys: string[];
};

/** Splits facts (most recent first) into the injected top facts and the rest. */
export function selectTopFacts(facts: MemoryFact[]): MemorySnapshot {
  const top: MemorySnapshot['facts'] = [];
  let chars = 0;
  let index = 0;
  for (; index < facts.length; index += 1) {
    const fact = facts[index] as MemoryFact;
    if (
      top.length >= MEMORY_LIMITS.topFacts ||
      chars + fact.value.length > MEMORY_LIMITS.topFactsChars
    ) {
      break;
    }
    top.push({ key: fact.key, value: fact.value });
    chars += fact.value.length;
  }
  return {
    facts: top,
    otherKeys: facts.slice(index).map((fact) => fact.key),
  };
}

/** Trims, validates and masks a memory key (exact, case-sensitive). */
function normalizeKey(raw: string): string {
  const key = raw.trim();
  if (key.length === 0) throw new Error('Memory key must not be empty.');
  if (key.length > MEMORY_LIMITS.maxKeyLength) {
    throw new Error(
      `Memory key is too long (max ${MEMORY_LIMITS.maxKeyLength} characters).`,
    );
  }
  return maskSecrets(key);
}

function normalizeValue(raw: string, max: number): string {
  const value = raw.trim();
  if (value.length === 0) throw new Error('Memory value must not be empty.');
  if (value.length > max) {
    throw new Error(`Memory value is too long (max ${max} characters).`);
  }
  return maskSecrets(value);
}

@Injectable()
export class AgentMemoryService {
  constructor(private readonly repository: AgentMemoryRepository) {}

  /** All facts of an agent, most recently updated first. */
  list(agentId: string): Promise<MemoryFact[]> {
    return this.repository.list(agentId);
  }

  /** Long-term context for one iteration: top facts plus the remaining keys. */
  async snapshot(agentId: string): Promise<MemorySnapshot> {
    return selectTopFacts(await this.repository.list(agentId));
  }

  /**
   * Memory handle for one run. Notes live only in this closure, so they are
   * invisible to other runs and vanish when the run ends.
   */
  forRun(agentId: string): RunMemory & { notes(): MemoryNote[] } {
    const notes = new Map<string, string>();
    return {
      save: async (rawKey, rawValue) => {
        const key = normalizeKey(rawKey);
        const value = normalizeValue(rawValue, MEMORY_LIMITS.maxValueLength);
        const result = await this.repository.save(
          agentId,
          key,
          value,
          MEMORY_LIMITS.maxKeys,
        );
        if (!result.saved) {
          throw new Error(
            `Memory limit reached: this agent already has ${MEMORY_LIMITS.maxKeys} distinct keys. Use memory.forget to free one, or reuse an existing key.`,
          );
        }
        return { key, replaced: result.replaced };
      },
      forget: async (rawKey) => {
        const key = normalizeKey(rawKey);
        return { key, deleted: await this.repository.remove(agentId, key) };
      },
      recall: async (rawKey) => {
        const key = normalizeKey(rawKey);
        const fact = await this.repository.get(agentId, key);
        return fact
          ? { key, found: true as const, value: fact.value }
          : { key, found: false as const };
      },
      saveNote: (rawKey, rawValue) => {
        const key = normalizeKey(rawKey);
        const value = normalizeValue(
          rawValue,
          MEMORY_LIMITS.maxNoteValueLength,
        );
        const replaced = notes.has(key);
        if (!replaced && notes.size >= MEMORY_LIMITS.maxNotes) {
          throw new Error(
            `Run notes limit reached (max ${MEMORY_LIMITS.maxNotes} notes). Reuse an existing key.`,
          );
        }
        notes.set(key, value);
        return { key, replaced };
      },
      notes: () => [...notes].map(([key, value]) => ({ key, value })),
    };
  }
}
