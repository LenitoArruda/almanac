import {
  BadRequestException,
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  API_KEYS_STORE,
  type ApiKeyRecord,
  type ApiKeysStore,
} from './api-keys.types.js';
import { AUTH_CONFIG, type AuthConfig } from './auth.config.js';
import { AUTH_CLOCK } from './auth.service.js';
import type { AccountPrincipal } from './auth.types.js';
import { SecurityLog } from './security-log.js';
import { RateLimiter, type Clock } from './throttle.js';

/** Fixed prefix: lets secret scanners and people recognize a leaked key. */
export const API_KEY_PREFIX = 'alm_';
/** 32 random bytes (256 bits) in base64url. */
const KEY_BODY = /^[A-Za-z0-9_-]{43}$/;
const MINUTE = 60_000;
export const NAME_MAX_LENGTH = 80;

export const createApiKeySchema = z
  .object({
    name: z.string().trim().min(1).max(NAME_MAX_LENGTH),
    expiresAt: z.iso.datetime({ offset: true }).optional(),
  })
  .strict();

export type ApiKeyStatus = 'active' | 'revoked' | 'expired';

export type ApiKeyView = {
  id: string;
  name: string;
  hint: string;
  status: ApiKeyStatus;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
};

const INVALID_MESSAGE = 'Invalid API key.';

export function hashApiKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}

function hintOf(key: string): string {
  return `${API_KEY_PREFIX}...${key.slice(-4)}`;
}

@Injectable()
export class ApiKeysService {
  private readonly failures: RateLimiter;
  private readonly now: Clock;

  /* eslint-disable no-dupe-args, no-redeclare --
     False positive: each `@Inject(...)` parameter decorator is read as a repeated
     parameter named `Inject`. It is how Nest injects by token. */
  constructor(
    @Inject(API_KEYS_STORE) private readonly store: ApiKeysStore,
    @Inject(AUTH_CONFIG) private readonly config: AuthConfig,
    private readonly securityLog: SecurityLog,
    @Optional() @Inject(AUTH_CLOCK) clock?: Clock,
  ) {
    /* eslint-enable no-dupe-args, no-redeclare */
    this.now = clock ?? Date.now;
    this.failures = new RateLimiter(
      config.apiKeyFailuresPerMinute,
      MINUTE,
      this.now,
    );
  }

  /** Creates a key. The full key is in the result exactly once (CA1, CA3). */
  async create(
    accountId: string,
    payload: unknown,
  ): Promise<ApiKeyView & { key: string }> {
    const parsed = createApiKeySchema.safeParse(payload);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Invalid API key payload',
        errors: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
    }
    const now = new Date(this.now());
    const expiresAt = parsed.data.expiresAt
      ? new Date(parsed.data.expiresAt)
      : null;
    if (expiresAt && expiresAt.getTime() <= now.getTime()) {
      throw new BadRequestException({
        message: 'Invalid API key payload',
        errors: [{ path: 'expiresAt', message: 'Must be in the future' }],
      });
    }
    const key = API_KEY_PREFIX + randomBytes(32).toString('base64url');
    const result = await this.store.create({
      id: randomUUID(),
      accountId,
      name: parsed.data.name,
      nameNormalized: parsed.data.name.toLowerCase(),
      keyHash: hashApiKey(key),
      hint: hintOf(key),
      expiresAt,
      maxActive: this.config.apiKeysMaxActive,
      now,
    });
    if (result.status === 'name_taken') {
      throw new ConflictException(
        'You already have an active API key with this name.',
      );
    }
    if (result.status === 'limit_reached') {
      throw new BadRequestException({
        message: `You can have at most ${this.config.apiKeysMaxActive} active API keys. Revoke one first.`,
        errors: [{ path: 'name', message: 'API key limit reached' }],
      });
    }
    return { ...this.toView(result.record), key };
  }

  async list(accountId: string): Promise<ApiKeyView[]> {
    const records = await this.store.listByAccount(accountId);
    return records.map((record) => this.toView(record));
  }

  /** Idempotent (CA7); a key of another account is "not found" (CA5). */
  async revoke(accountId: string, id: string): Promise<void> {
    const found =
      z.uuid().safeParse(id).success &&
      (await this.store.revoke(accountId, id, new Date(this.now())));
    if (!found) throw new NotFoundException('API key not found.');
  }

  /**
   * The account of a Bearer credential, or null when it is malformed, unknown,
   * revoked or expired (all indistinguishable to the caller, CA12). Throws 429
   * once the origin exceeded the allowed number of invalid attempts (CA13).
   */
  async authenticate(
    key: string,
    origin: string,
    route: { method: string; route: string },
  ): Promise<AccountPrincipal | null> {
    if (this.failures.isExhausted(origin)) {
      this.securityLog.event('api_key_rate_limited', route);
      throw new HttpException(
        { statusCode: 429, message: 'Too many attempts. Try again later.' },
        429,
      );
    }
    const found =
      KEY_BODY.test(key.slice(API_KEY_PREFIX.length)) &&
      key.startsWith(API_KEY_PREFIX)
        ? await this.store.findByHash(hashApiKey(key))
        : null;
    const nowMs = this.now();
    const reason = !found
      ? 'unknown_key'
      : found.revokedAt
        ? 'revoked_key'
        : found.expiresAt && found.expiresAt.getTime() <= nowMs
          ? 'expired_key'
          : null;
    if (!found || reason) {
      this.failures.tryConsume(origin);
      this.securityLog.event('api_key_denied', {
        ...route,
        reason: reason ?? 'unknown_key',
        ...(found ? { accountId: found.accountId, keyHint: found.hint } : {}),
      });
      return null;
    }
    // Last use is kept with 1 minute precision (CA15), so a busy client does not write on every call.
    if (!found.lastUsedAt || nowMs - found.lastUsedAt.getTime() >= MINUTE) {
      await this.store.touch(found.id, new Date(nowMs)).catch(() => undefined);
    }
    return {
      ...found.account,
      authMethod: 'api_key',
      apiKeyId: found.id,
    };
  }

  private toView(record: ApiKeyRecord): ApiKeyView {
    const nowMs = this.now();
    const status: ApiKeyStatus = record.revokedAt
      ? 'revoked'
      : record.expiresAt && record.expiresAt.getTime() <= nowMs
        ? 'expired'
        : 'active';
    return {
      id: record.id,
      name: record.name,
      hint: record.hint,
      status,
      createdAt: record.createdAt.toISOString(),
      lastUsedAt: record.lastUsedAt?.toISOString() ?? null,
      expiresAt: record.expiresAt?.toISOString() ?? null,
      revokedAt: record.revokedAt?.toISOString() ?? null,
    };
  }
}
