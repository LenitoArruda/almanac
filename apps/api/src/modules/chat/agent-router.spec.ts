import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JevAgentRouter } from './agent-router.js';
import { RouterUnavailableError } from './chat.types.js';

const systemOne = vi.fn();
const constructed = vi.fn();
vi.mock('@typesafe-ai/sdk', () => ({
  TypeSafeClient: class {
    constructor(config: unknown) {
      constructed(config);
    }
    systemOne = systemOne;
  },
  choice: (instructions: string, criteria: Record<string, string>) => ({
    type: 'choice',
    instructions,
    criteria,
  }),
}));

const agents = [
  { id: 'id-billing', name: 'Billing', description: 'Billing questions' },
  { id: 'id-poet', name: 'Poet', description: 'Writes poems' },
];
const ask = (router: JevAgentRouter) =>
  router.choose({ prompt: 'write a poem', history: [], agents });

describe('JevAgentRouter', () => {
  beforeEach(() => {
    systemOne.mockReset();
    constructed.mockReset();
    vi.stubEnv('TYPESAFE_API_KEY', 'k-test');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('maps the chosen label back to the agent id and offers positions, not ids', async () => {
    systemOne.mockResolvedValue({ answers: { agent: { choice: 'a2' } } });
    await expect(ask(new JevAgentRouter())).resolves.toBe('id-poet');
    const question = (
      systemOne.mock.calls[0]?.[0] as {
        questions: { agent: { criteria: Record<string, string> } };
      }
    ).questions.agent;
    expect(Object.keys(question.criteria)).toEqual(['none', 'a1', 'a2']);
    expect(JSON.stringify(question)).not.toContain('id-poet');
    expect(question.criteria.a2).toBe('Poet: Writes poems');
  });

  it('returns null for none and for an unknown label', async () => {
    systemOne.mockResolvedValueOnce({ answers: { agent: { choice: 'none' } } });
    await expect(ask(new JevAgentRouter())).resolves.toBeNull();
    systemOne.mockResolvedValueOnce({ answers: { agent: { choice: 'a9' } } });
    await expect(ask(new JevAgentRouter())).resolves.toBeNull();
  });

  it('limits the history it sends and the length of each turn', async () => {
    systemOne.mockResolvedValue({ answers: { agent: { choice: 'none' } } });
    const history = Array.from({ length: 12 }, (_, i) => ({
      role: 'user' as const,
      content: `${i}`.padEnd(900, 'x'),
    }));
    await new JevAgentRouter().choose({ prompt: 'p', history, agents });
    const state = (
      systemOne.mock.calls[0]?.[0] as {
        state: { conversation: { content: string }[] };
      }
    ).state;
    expect(state.conversation).toHaveLength(8);
    expect(state.conversation[0]?.content.length).toBeLessThanOrEqual(501);
  });

  it('is unavailable without a key, without calling the SDK', async () => {
    vi.stubEnv('TYPESAFE_API_KEY', '');
    await expect(ask(new JevAgentRouter())).rejects.toBeInstanceOf(
      RouterUnavailableError,
    );
    expect(constructed).not.toHaveBeenCalled();
  });

  it('wraps any SDK failure and sets a 5 s timeout with no retry', async () => {
    systemOne.mockRejectedValue(new Error('boom'));
    await expect(ask(new JevAgentRouter())).rejects.toBeInstanceOf(
      RouterUnavailableError,
    );
    expect(systemOne.mock.calls[0]?.[1]).toEqual({
      timeout: 5000,
      retry: { maxRetries: 0 },
    });
  });
});
