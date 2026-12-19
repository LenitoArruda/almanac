import { describe, expect, it } from 'vitest';
import { isMemorizable } from './memory.service.js';
import {
  ACCOUNT_A,
  ACCOUNT_B,
  buildPersonalAi,
} from './personal-ai.testing.js';

describe('isMemorizable', () => {
  it.each(['I prefer short answers', 'The contract with ACME renews in March'])(
    'accepts %s',
    (text) => expect(isMemorizable(text)).toBe(true),
  );

  it.each([
    ['an API key', 'my key is sk-abcdefghijklmnopqrstuvwxyz123456'],
    ['a card number', 'my card is 4111 1111 1111 1111'],
    ['a CPF', 'my cpf is 123.456.789-09'],
    ['an SSN', 'ssn 123-45-6789'],
  ])('refuses %s', (_name, text) => expect(isMemorizable(text)).toBe(false));
});

describe('MemoryService', () => {
  it('saves a memory once, even when it is repeated', async () => {
    const { memory } = buildPersonalAi();
    await memory.remember(ACCOUNT_A, {
      category: 'preference',
      content: 'Short answers',
      origin: 'user',
    });
    await memory.remember(ACCOUNT_A, {
      category: 'preference',
      content: 'short answers',
      origin: 'user',
    });
    expect(await memory.list(ACCOUNT_A)).toHaveLength(1);
  });

  it('refuses sensitive content and audits the denial (CA6 of memory, decision 4)', async () => {
    const { memory, audit } = buildPersonalAi();
    const saved = await memory.remember(ACCOUNT_A, {
      category: 'fact',
      content: 'password: sk-abcdefghijklmnopqrstuvwxyz123456',
      origin: 'user',
    });
    expect(saved).toBeNull();
    expect(await memory.list(ACCOUNT_A)).toHaveLength(0);
    expect((await audit.list(ACCOUNT_A))[0]).toMatchObject({
      kind: 'memory_save',
      outcome: 'denied',
    });
  });

  it('keeps memories of one account away from another (CA24)', async () => {
    const { memory } = buildPersonalAi();
    await memory.remember(ACCOUNT_A, {
      category: 'fact',
      content: 'Only A knows this',
      origin: 'user',
    });
    expect(await memory.list(ACCOUNT_B)).toHaveLength(0);
    expect(await memory.relevantFor(ACCOUNT_B, 'knows')).toHaveLength(0);
  });

  it('puts preferences always, and facts only when they match the request', async () => {
    const { memory } = buildPersonalAi();
    await memory.remember(ACCOUNT_A, {
      category: 'preference',
      content: 'Answer in Portuguese',
      origin: 'user',
    });
    await memory.remember(ACCOUNT_A, {
      category: 'fact',
      content: 'The Orion project ships in May',
      origin: 'agent',
    });
    const unrelated = await memory.relevantFor(
      ACCOUNT_A,
      'how many agents are active',
    );
    expect(unrelated.map((m) => m.content)).toEqual(['Answer in Portuguese']);
    const related = await memory.relevantFor(ACCOUNT_A, 'when does Orion ship');
    expect(related).toHaveLength(2);
    expect(related[0]?.content).toContain('Orion');
  });

  it('edits and forgets; forgotten memories stop being used (CA10)', async () => {
    const { memory } = buildPersonalAi();
    const saved = await memory.remember(ACCOUNT_A, {
      category: 'preference',
      content: 'Use metric units',
      origin: 'user',
    });
    const edited = await memory.edit(
      ACCOUNT_A,
      saved!.id,
      'Use imperial units',
    );
    expect(edited?.content).toBe('Use imperial units');
    expect(await memory.forgetMatching(ACCOUNT_A, 'imperial')).toBe(1);
    expect(await memory.relevantFor(ACCOUNT_A, 'units')).toHaveLength(0);
    expect(await memory.forget(ACCOUNT_A, saved!.id)).toBe(false);
  });

  it('refuses to edit a memory into something sensitive', async () => {
    const { memory } = buildPersonalAi();
    const saved = await memory.remember(ACCOUNT_A, {
      category: 'fact',
      content: 'A fact',
      origin: 'user',
    });
    await expect(
      memory.edit(ACCOUNT_A, saved!.id, 'my card 4111 1111 1111 1111'),
    ).rejects.toMatchObject({
      code: 'invalid_request',
    });
  });
});
