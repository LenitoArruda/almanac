import {
  BadRequestException,
  ConflictException,
  HttpException,
  UnauthorizedException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InMemoryAccountsStore } from './accounts.store.fake.js';
import { readAuthConfig } from './auth.config.js';
import { AuthService } from './auth.service.js';
import { SecurityLog } from './security-log.js';

const PASSWORD = 'a-long-enough-password';
const HOUR = 3_600_000;

describe('AuthService', () => {
  let now: number;
  let store: InMemoryAccountsStore;
  let securityLog: { event: ReturnType<typeof vi.fn> };
  let service: AuthService;

  beforeEach(() => {
    now = Date.parse('2026-01-01T00:00:00.000Z');
    store = new InMemoryAccountsStore(() => now);
    securityLog = { event: vi.fn() };
    service = new AuthService(
      store,
      readAuthConfig({}),
      securityLog as unknown as SecurityLog,
      () => now,
    );
  });

  describe('signUp', () => {
    it('creates an account, normalizing the email, without returning the password (CA1)', async () => {
      const created = await service.signUp(
        { email: '  Ana@Example.COM ', password: PASSWORD },
        '1.1.1.1',
      );
      expect(created.email).toBe('ana@example.com');
      expect(JSON.stringify(created)).not.toContain(PASSWORD);
      const stored = await store.findByEmail('ana@example.com');
      expect(stored?.passwordHash).not.toContain(PASSWORD);
    });

    it('rejects invalid payloads with 400 (CA2)', async () => {
      for (const body of [
        {},
        { email: 'not-an-email', password: PASSWORD },
        { email: 'a@b.co', password: 'short' },
        { email: 'a@b.co', password: 'x'.repeat(129) },
        { email: 'a@b.co', password: PASSWORD, admin: true },
      ]) {
        await expect(service.signUp(body, 'ip')).rejects.toBeInstanceOf(
          BadRequestException,
        );
      }
    });

    it('answers 409 for a repeated email ignoring case, and keeps one account (CA2)', async () => {
      await service.signUp({ email: 'a@b.co', password: PASSWORD }, 'ip');
      await expect(
        service.signUp({ email: 'A@B.CO', password: PASSWORD }, 'ip'),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(store.accounts.size).toBe(1);
    });

    it('creates exactly one account for simultaneous sign-ups of the same email (CA2)', async () => {
      const results = await Promise.allSettled([
        service.signUp({ email: 'a@b.co', password: PASSWORD }, 'ip'),
        service.signUp({ email: 'a@b.co', password: PASSWORD }, 'ip'),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(store.accounts.size).toBe(1);
    });

    it('limits sign-ups per origin to 10 per hour (CA4)', async () => {
      for (let i = 0; i < 10; i += 1) {
        await service.signUp(
          { email: `u${i}@b.co`, password: PASSWORD },
          'same-ip',
        );
      }
      const blocked = await service
        .signUp({ email: 'u11@b.co', password: PASSWORD }, 'same-ip')
        .catch((error: unknown) => error);
      expect(blocked).toBeInstanceOf(HttpException);
      expect((blocked as HttpException).getStatus()).toBe(429);
      await expect(
        service.signUp({ email: 'x@b.co', password: PASSWORD }, 'other-ip'),
      ).resolves.toBeDefined();
      now += HOUR + 1;
      await expect(
        service.signUp({ email: 'y@b.co', password: PASSWORD }, 'same-ip'),
      ).resolves.toBeDefined();
    });
  });

  describe('login', () => {
    beforeEach(async () => {
      await service.signUp({ email: 'a@b.co', password: PASSWORD }, 'ip');
    });

    it('returns a session for valid credentials (CA3)', async () => {
      const session = await service.login({
        email: 'A@b.co',
        password: PASSWORD,
      });
      expect(session.account.email).toBe('a@b.co');
      expect(session.token.length).toBeGreaterThanOrEqual(40);
      expect(session.expiresAt.getTime()).toBe(now + 8 * HOUR);
      await expect(service.authenticate(session.token)).resolves.toMatchObject({
        email: 'a@b.co',
      });
    });

    it('does not store the token, only its hash', async () => {
      const session = await service.login({
        email: 'a@b.co',
        password: PASSWORD,
      });
      expect([...store.sessions.keys()]).not.toContain(session.token);
    });

    it('answers the same 401 for a wrong password and an unknown email (CA3)', async () => {
      const wrong = await service
        .login({ email: 'a@b.co', password: 'wrong-password-123' })
        .catch((error: unknown) => error as UnauthorizedException);
      const unknown = await service
        .login({ email: 'nobody@b.co', password: 'wrong-password-123' })
        .catch((error: unknown) => error as UnauthorizedException);
      expect(wrong).toBeInstanceOf(UnauthorizedException);
      expect(unknown).toBeInstanceOf(UnauthorizedException);
      expect((wrong as UnauthorizedException).getResponse()).toEqual(
        (unknown as UnauthorizedException).getResponse(),
      );
    });

    it('rejects a malformed login body with 400', async () => {
      await expect(service.login({ email: 'a@b.co' })).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('locks after 5 failures even for the right password, then unlocks (CA4)', async () => {
      for (let i = 0; i < 5; i += 1) {
        await expect(
          service.login({ email: 'a@b.co', password: 'wrong-password-123' }),
        ).rejects.toBeInstanceOf(UnauthorizedException);
      }
      const locked = await service
        .login({ email: 'a@b.co', password: PASSWORD })
        .catch((error: unknown) => error);
      expect((locked as HttpException).getStatus()).toBe(429);
      expect(securityLog.event).toHaveBeenCalledWith('login_locked');

      now += 16 * 60_000;
      await expect(
        service.login({ email: 'a@b.co', password: PASSWORD }),
      ).resolves.toBeDefined();
    });

    it('locks unknown emails too, so the lockout does not reveal which accounts exist (CA4)', async () => {
      for (let i = 0; i < 5; i += 1) {
        await service
          .login({ email: 'ghost@b.co', password: 'wrong-password-123' })
          .catch(() => undefined);
      }
      const locked = await service
        .login({ email: 'ghost@b.co', password: 'wrong-password-123' })
        .catch((error: unknown) => error);
      expect((locked as HttpException).getStatus()).toBe(429);
    });

    it('records login failures without the email or password (CA13)', async () => {
      await service
        .login({ email: 'a@b.co', password: 'wrong-password-123' })
        .catch(() => undefined);
      const calls = JSON.stringify(securityLog.event.mock.calls);
      expect(calls).toContain('login_failed');
      expect(calls).not.toContain('a@b.co');
      expect(calls).not.toContain('wrong-password-123');
    });
  });

  describe('sessions (CA5)', () => {
    it('expires after 8 hours', async () => {
      await service.signUp({ email: 'a@b.co', password: PASSWORD }, 'ip');
      const { token } = await service.login({
        email: 'a@b.co',
        password: PASSWORD,
      });
      now += 8 * HOUR - 1;
      await expect(service.authenticate(token)).resolves.not.toBeNull();
      now += 2;
      await expect(service.authenticate(token)).resolves.toBeNull();
      await expect(service.deleteExpiredSessions()).resolves.toBe(1);
    });

    it('logout ends the session immediately', async () => {
      await service.signUp({ email: 'a@b.co', password: PASSWORD }, 'ip');
      const { token } = await service.login({
        email: 'a@b.co',
        password: PASSWORD,
      });
      await service.logout(token);
      await expect(service.authenticate(token)).resolves.toBeNull();
    });

    it('rejects unknown and tampered tokens', async () => {
      await service.signUp({ email: 'a@b.co', password: PASSWORD }, 'ip');
      const { token } = await service.login({
        email: 'a@b.co',
        password: PASSWORD,
      });
      await expect(service.authenticate('nope')).resolves.toBeNull();
      await expect(service.authenticate(`${token}x`)).resolves.toBeNull();
    });
  });
});
