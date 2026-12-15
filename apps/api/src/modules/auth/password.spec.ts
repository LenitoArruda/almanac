import { describe, expect, it } from 'vitest';
import {
  hashPassword,
  verifyAgainstDummy,
  verifyPassword,
} from './password.js';

describe('password hashing', () => {
  it('never contains the password and differs for the same password (random salt)', async () => {
    const a = await hashPassword('correct horse battery');
    const b = await hashPassword('correct horse battery');
    expect(a).not.toContain('correct horse battery');
    expect(a).not.toBe(b);
    expect(a.startsWith('scrypt$')).toBe(true);
  });

  it('verifies the right password and rejects a wrong one', async () => {
    const hash = await hashPassword('correct horse battery');
    await expect(verifyPassword('correct horse battery', hash)).resolves.toBe(
      true,
    );
    await expect(verifyPassword('correct horse batterz', hash)).resolves.toBe(
      false,
    );
  });

  it('treats a malformed stored hash as a mismatch', async () => {
    await expect(verifyPassword('x', 'garbage')).resolves.toBe(false);
    await expect(verifyPassword('x', 'scrypt$nope$a$b')).resolves.toBe(false);
  });

  it('can verify against the dummy hash without throwing', async () => {
    await expect(verifyAgainstDummy('anything')).resolves.toBeUndefined();
  });
});
