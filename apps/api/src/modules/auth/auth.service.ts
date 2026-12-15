import {
  BadRequestException,
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AUTH_CONFIG, type AuthConfig } from './auth.config.js';
import {
  ACCOUNTS_STORE,
  type AccountPrincipal,
  type AccountsStore,
} from './auth.types.js';
import {
  hashPassword,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  verifyAgainstDummy,
  verifyPassword,
} from './password.js';
import { SecurityLog } from './security-log.js';
import { LoginThrottle, RateLimiter, type Clock } from './throttle.js';

export const AUTH_CLOCK = Symbol('AUTH_CLOCK');

const email = z.string().trim().toLowerCase().pipe(z.email().max(254));

export const signupSchema = z
  .object({
    email,
    password: z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH),
  })
  .strict();

// Looser than signup on purpose: a wrong or oversized password must read as
// invalid credentials (401), not as a validation error that hints at the policy.
export const loginSchema = z
  .object({
    email: z.string().trim().toLowerCase().max(254),
    password: z.string().min(1).max(256),
  })
  .strict();

const GENERIC_TOO_MANY = 'Too many attempts. Try again later.';

function validationError(
  message: string,
  error: z.ZodError,
): BadRequestException {
  return new BadRequestException({
    message,
    errors: error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    })),
  });
}

export type Session = {
  account: { id: string; email: string };
  token: string;
  expiresAt: Date;
};

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

@Injectable()
export class AuthService {
  private readonly loginThrottle: LoginThrottle;
  private readonly signupLimiter: RateLimiter;
  private readonly now: Clock;

  /* eslint-disable no-dupe-args, no-redeclare --
     False positive: the base rules read each `@Inject(...)` parameter decorator
     as a repeated parameter named `Inject`. It is how Nest injects by token. */
  constructor(
    @Inject(ACCOUNTS_STORE) private readonly store: AccountsStore,
    @Inject(AUTH_CONFIG) private readonly config: AuthConfig,
    private readonly securityLog: SecurityLog,
    @Optional() @Inject(AUTH_CLOCK) clock?: Clock,
  ) {
    /* eslint-enable no-dupe-args, no-redeclare */
    this.now = clock ?? Date.now;
    this.loginThrottle = new LoginThrottle(
      config.loginMaxFailures,
      config.loginWindowMs,
      config.loginLockMs,
      this.now,
    );
    this.signupLimiter = new RateLimiter(
      config.signupMaxPerWindow,
      config.signupWindowMs,
      this.now,
    );
  }

  async signUp(
    payload: unknown,
    origin: string,
  ): Promise<{ id: string; email: string }> {
    if (!this.signupLimiter.tryConsume(origin)) {
      this.securityLog.event('signup_rate_limited');
      throw new HttpException(
        { statusCode: 429, message: GENERIC_TOO_MANY },
        429,
      );
    }
    const parsed = signupSchema.safeParse(payload);
    if (!parsed.success) {
      throw validationError('Invalid account payload', parsed.error);
    }
    const created = await this.store.createAccount({
      id: randomUUID(),
      email: parsed.data.email,
      passwordHash: await hashPassword(parsed.data.password),
    });
    if (!created) {
      throw new ConflictException('Could not create the account.');
    }
    return { id: created.id, email: created.email };
  }

  async login(payload: unknown): Promise<Session> {
    const parsed = loginSchema.safeParse(payload);
    if (!parsed.success) {
      throw validationError('Invalid login payload', parsed.error);
    }
    const { email: address, password } = parsed.data;

    if (this.loginThrottle.isLocked(address)) {
      this.securityLog.event('login_locked');
      throw new HttpException(
        { statusCode: 429, message: GENERIC_TOO_MANY },
        429,
      );
    }

    const account = await this.store.findByEmail(address);
    let valid = false;
    if (account) {
      valid = await verifyPassword(password, account.passwordHash);
    } else {
      await verifyAgainstDummy(password);
    }
    if (!account || !valid) {
      this.loginThrottle.recordFailure(address);
      this.securityLog.event('login_failed', {
        ...(account ? { accountId: account.id } : {}),
      });
      throw new UnauthorizedException('Invalid email or password.');
    }

    this.loginThrottle.recordSuccess(address);
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(this.now() + this.config.sessionTtlMs);
    await this.store.createSession({
      tokenHash: hashToken(token),
      accountId: account.id,
      expiresAt,
    });
    return {
      account: { id: account.id, email: account.email },
      token,
      expiresAt,
    };
  }

  async logout(token: string): Promise<void> {
    await this.store.deleteSession(hashToken(token));
  }

  /** The account of a session token, or null when it is unknown, ended or expired. */
  async authenticate(token: string): Promise<AccountPrincipal | null> {
    const session = await this.store.findSession(hashToken(token));
    return session ? session.account : null;
  }

  deleteExpiredSessions(): Promise<number> {
    return this.store.deleteExpiredSessions();
  }
}
