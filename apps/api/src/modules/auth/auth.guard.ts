import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { ApiKeysService } from './api-keys.service.js';
import { AUTH_CONFIG, type AuthConfig } from './auth.config.js';
import { AuthService } from './auth.service.js';
import type { AccountPrincipal } from './auth.types.js';
import { parseCookies, SESSION_COOKIE } from './cookies.js';
import {
  API_KEY_ONLY_KEY,
  IS_PUBLIC_KEY,
  SESSION_ONLY_KEY,
  SKIP_ORIGIN_CHECK_KEY,
} from './decorators.js';
import { SecurityLog } from './security-log.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const BEARER = /^Bearer[ \t]+(\S+)$/i;

type AuthedRequest = Request & { account?: AccountPrincipal };

/**
 * Global guard (spec 016, CA6): every route needs a valid credential unless it
 * is marked `@Public()`. The credential is a session cookie or, since spec 025,
 * an API key in `Authorization: Bearer`. When the header is present it is the
 * only credential considered (a bad key never falls back to the cookie). Browser
 * requests that change state must also come from the configured web origin
 * (CSRF defense on top of SameSite=Lax); a Bearer request is not a browser
 * session, so it has no origin to verify.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly authService: AuthService,
    private readonly apiKeys: ApiKeysService,
    private readonly securityLog: SecurityLog,
    @Inject(AUTH_CONFIG) private readonly config: AuthConfig,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const targets = [context.getHandler(), context.getClass()];
    const http = context.switchToHttp();
    const request = http.getRequest<AuthedRequest>();
    const response = http.getResponse<Response>();
    const route = {
      method: request.method,
      route:
        (request.route as { path?: string } | undefined)?.path ?? 'unknown',
    };
    const flag = (key: string) =>
      this.reflector.getAllAndOverride<boolean | undefined>(key, targets);

    const isPublic = flag(IS_PUBLIC_KEY);
    const apiKeyOnly = flag(API_KEY_ONLY_KEY);
    const authorization = request.headers.authorization;
    // Public routes ignore the header (spec 025, CA14b).
    const bearer = !isPublic && authorization !== undefined;

    const origin = request.headers.origin;
    if (
      !bearer &&
      !flag(SKIP_ORIGIN_CHECK_KEY) &&
      !SAFE_METHODS.has(request.method) &&
      origin &&
      origin.replace(/\/+$/, '') !== this.config.webOrigin
    ) {
      this.securityLog.event('origin_rejected', route);
      throw new ForbiddenException('Origin not allowed');
    }

    if (isPublic) return true;

    let account: AccountPrincipal | null;
    let reason: string;
    if (bearer) {
      const key = BEARER.exec(authorization)?.[1] ?? '';
      account = await this.apiKeys.authenticate(
        key,
        request.ip ?? 'unknown',
        route,
      );
      // Logged by the API keys service, with the precise reason.
      reason = 'invalid_api_key';
    } else {
      const token = parseCookies(request.headers.cookie)[SESSION_COOKIE];
      const session = token ? await this.authService.authenticate(token) : null;
      account = session ? { ...session, authMethod: 'session' } : null;
      reason = token ? 'invalid_session' : 'no_credential';
      if (!account && apiKeyOnly) reason = 'api_key_required';
    }

    if (!account || (apiKeyOnly && account.authMethod !== 'api_key')) {
      if (!bearer || apiKeyOnly) {
        this.securityLog.event('access_denied', { ...route, reason });
      }
      if (bearer || apiKeyOnly)
        response.setHeader('WWW-Authenticate', 'Bearer');
      throw new UnauthorizedException(bearer ? 'Invalid API key.' : undefined);
    }

    if (flag(SESSION_ONLY_KEY) && account.authMethod === 'api_key') {
      this.securityLog.event('api_key_manage_denied', {
        ...route,
        accountId: account.id,
      });
      throw new ForbiddenException(
        'API keys cannot manage API keys. Sign in to the console.',
      );
    }

    request.account = account;
    return true;
  }
}
