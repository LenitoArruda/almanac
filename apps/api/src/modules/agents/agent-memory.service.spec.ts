import { beforeEach, describe, expect, it } from 'vitest';
import {
  AgentMemoryService,
  MEMORY_LIMITS,
  hasLongTermMemory,
  selectTopFacts,
} from './agent-memory.service.js';
import { FakeMemoryStore } from './memory-store.fake.js';

const AGENT = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

describe('AgentMemoryService (spec 012)', () => {
  let store: FakeMemoryStore;
  let service: AgentMemoryService;

  beforeEach(() => {
    store = new FakeMemoryStore();
    service = new AgentMemoryService(store as never);
  });

  describe('long-term facts', () => {
    it('saves a fact for the agent and lists it (CA3)', async () => {
      const memory = service.forRun(AGENT);
      await expect(memory.save('color', 'blue')).resolves.toEqual({
        key: 'color',
        replaced: false,
      });
      const facts = await service.list(AGENT);
      expect(facts.map((f) => [f.key, f.value])).toEqual([['color', 'blue']]);
    });

    it('upserts by key without growing the key count (CA4)', async () => {
      const memory = service.forRun(AGENT);
      await memory.save('color', 'blue');
      await expect(memory.save('color', 'green')).resolves.toEqual({
        key: 'color',
        replaced: true,
      });
      const facts = await service.list(AGENT);
      expect(facts).toHaveLength(1);
      expect(facts[0]?.value).toBe('green');
    });

    it('refuses a new key at the limit but still updates existing keys (CA5)', async () => {
      const memory = service.forRun(AGENT);
      for (let i = 0; i < MEMORY_LIMITS.maxKeys; i += 1) {
        await memory.save(`k${i}`, 'v');
      }
      await expect(memory.save('one-more', 'v')).rejects.toThrow(
        /limit reached.*100 distinct keys/,
      );
      expect(await service.list(AGENT)).toHaveLength(100);
      await expect(memory.save('k0', 'changed')).resolves.toMatchObject({
        replaced: true,
      });
    });

    it('validates keys and values and stores nothing on failure (CA6)', async () => {
      const memory = service.forRun(AGENT);
      await expect(memory.save('   ', 'v')).rejects.toThrow(
        /key must not be empty/,
      );
      await expect(memory.save('k', '  ')).rejects.toThrow(
        /value must not be empty/,
      );
      await expect(memory.save('k'.repeat(101), 'v')).rejects.toThrow(
        /key is too long/,
      );
      await expect(memory.save('k', 'v'.repeat(2001))).rejects.toThrow(
        /value is too long/,
      );
      expect(await service.list(AGENT)).toEqual([]);
    });

    it('trims the key and keeps matching exact and case-sensitive (decision 6)', async () => {
      const memory = service.forRun(AGENT);
      await memory.save('  Color  ', 'blue');
      await expect(memory.recall('Color')).resolves.toMatchObject({
        found: true,
        value: 'blue',
      });
      await expect(memory.recall('color')).resolves.toEqual({
        key: 'color',
        found: false,
      });
    });

    it('recalls by exact key and reports a missing key without failing (CA7)', async () => {
      const memory = service.forRun(AGENT);
      await memory.save('city', 'Recife');
      await expect(memory.recall('city')).resolves.toEqual({
        key: 'city',
        found: true,
        value: 'Recife',
      });
      await expect(memory.recall('nope')).resolves.toEqual({
        key: 'nope',
        found: false,
      });
    });

    it('forgets a fact and is idempotent for a missing key (CA8)', async () => {
      const memory = service.forRun(AGENT);
      await memory.save('city', 'Recife');
      await expect(memory.forget('city')).resolves.toEqual({
        key: 'city',
        deleted: true,
      });
      await expect(memory.forget('city')).resolves.toEqual({
        key: 'city',
        deleted: false,
      });
      expect(await service.list(AGENT)).toEqual([]);
    });

    it('keeps the facts of each agent apart (CA12)', async () => {
      await service.forRun(AGENT).save('secret', 'mine');
      expect(await service.list(OTHER)).toEqual([]);
      await expect(
        service.forRun(OTHER).recall('secret'),
      ).resolves.toMatchObject({ found: false });
      await service.forRun(OTHER).forget('secret');
      expect(await service.list(AGENT)).toHaveLength(1);
    });

    it('masks secrets before they are stored (CA13)', async () => {
      const memory = service.forRun(AGENT);
      await memory.save('api', 'use Bearer abc.def and sk-live_123');
      const [fact] = await service.list(AGENT);
      expect(fact?.value).toBe('use Bearer *** and sk-***');
    });
  });

  describe('top facts for the context (CA9)', () => {
    const fact = (key: string, value: string) => ({
      key,
      value,
      updatedAt: '2026-12-14T00:00:00.000Z',
    });

    it('shows every fact when they fit', () => {
      expect(selectTopFacts([fact('a', '1'), fact('b', '2')])).toEqual({
        facts: [
          { key: 'a', value: '1' },
          { key: 'b', value: '2' },
        ],
        otherKeys: [],
      });
    });

    it('keeps the 20 most recent and lists the other keys', () => {
      const facts = Array.from({ length: 25 }, (_, i) => fact(`k${i}`, 'v'));
      const snapshot = selectTopFacts(facts);
      expect(snapshot.facts).toHaveLength(MEMORY_LIMITS.topFacts);
      expect(snapshot.facts[0]?.key).toBe('k0');
      expect(snapshot.otherKeys).toEqual(['k20', 'k21', 'k22', 'k23', 'k24']);
    });

    it('stops at the character budget and moves the rest to keys', () => {
      const big = 'x'.repeat(1500);
      const snapshot = selectTopFacts([
        fact('a', big),
        fact('b', big),
        fact('c', big),
        fact('d', 'small'),
      ]);
      expect(snapshot.facts.map((f) => f.key)).toEqual(['a', 'b']);
      expect(snapshot.otherKeys).toEqual(['c', 'd']);
    });

    it('snapshots the store with the most recently saved fact first', async () => {
      const memory = service.forRun(AGENT);
      await memory.save('old', '1');
      await memory.save('new', '2');
      const snapshot = await service.snapshot(AGENT);
      expect(snapshot.facts.map((f) => f.key)).toEqual(['new', 'old']);
    });
  });

  describe('short-term notes', () => {
    it('keeps notes in the run only, upserting by key (CA15)', () => {
      const memory = service.forRun(AGENT);
      expect(memory.saveNote('step', 'one')).toEqual({
        key: 'step',
        replaced: false,
      });
      expect(memory.saveNote('step', 'two')).toEqual({
        key: 'step',
        replaced: true,
      });
      expect(memory.notes()).toEqual([{ key: 'step', value: 'two' }]);
    });

    it('never writes notes to the long-term store (CA16)', async () => {
      const memory = service.forRun(AGENT);
      memory.saveNote('step', 'one');
      expect(await service.list(AGENT)).toEqual([]);
      expect(service.forRun(AGENT).notes()).toEqual([]);
    });

    it('isolates notes between simultaneous runs of the same agent (CA17)', () => {
      const a = service.forRun(AGENT);
      const b = service.forRun(AGENT);
      a.saveNote('x', 'from a');
      expect(b.notes()).toEqual([]);
    });

    it('limits the number and size of notes (CA18)', () => {
      const memory = service.forRun(AGENT);
      for (let i = 0; i < MEMORY_LIMITS.maxNotes; i += 1) {
        memory.saveNote(`n${i}`, 'v');
      }
      expect(() => memory.saveNote('extra', 'v')).toThrow(
        /notes limit reached/,
      );
      expect(memory.saveNote('n0', 'again')).toMatchObject({ replaced: true });
      expect(() => memory.saveNote('n0', 'v'.repeat(1001))).toThrow(
        /value is too long/,
      );
      expect(() => memory.saveNote('', 'v')).toThrow(/key must not be empty/);
    });

    it('masks secrets in notes', () => {
      const memory = service.forRun(AGENT);
      memory.saveNote('k', 'Bearer abc');
      expect(memory.notes()).toEqual([{ key: 'k', value: 'Bearer ***' }]);
    });
  });

  it('detects the long-term memory tools', () => {
    expect(hasLongTermMemory([])).toBe(false);
    expect(hasLongTermMemory(['memory.soft.save', 'web_search'])).toBe(false);
    expect(hasLongTermMemory(['memory.recall'])).toBe(true);
    expect(hasLongTermMemory(['memory.save'])).toBe(true);
    expect(hasLongTermMemory(['memory.forget'])).toBe(true);
  });
});
