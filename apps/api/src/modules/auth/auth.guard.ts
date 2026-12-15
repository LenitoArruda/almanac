import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AUTH_CONFIG, type AuthConfig } from './auth.config.js';
import { AuthService } from './auth.service.js';
import type { AccountPrincipal } from './auth.types.js';
import { parseCookies, SESSION_COOKIE } from './cookies.js';
import { IS_PUBLIC_KEY, SKIP_ORIGIN_CHECK_KEY } from './decorators.js';
import { SecurityLog } from './security-log.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

type AuthedRequest = Request & { account?: AccountPrincipal };

/**
 * Global guard (spec 016, CA6): every route needs a valid session unless it is
 * marked `@Public()`. Browser requests that change state must also come from
 * the configured web origin (CSRF defense on top of SameSite=Lax).
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly authService: AuthService,
    private readonly securityLog: SecurityLog,
    @Inject(AUTH_CONFIG) private readonly config: AuthConfig,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const targets = [context.getHandler(), context.getClass()];
    const request = context.switchToHttp().getRequest<AuthedRequest>();
    const route = {
      method: request.method,
      route:
        (request.route as { path?: string } | undefined)?.path ?? 'unknown',
    };

    const skipOrigin = this.reflector.getAllAndOverride<boolean | undefined>(
      SKIP_ORIGIN_CHECK_KEY,
      targets,
    );
    const origin = request.headers.origin;
    if (
      !skipOrigin &&
      !SAFE_METHODS.has(request.method) &&
      origin &&
      origin.replace(/\/+$/, '') !== this.config.webOrigin
    ) {
      this.securityLog.event('origin_rejected', route);
      throw new ForbiddenException('Origin not allowed');
    }

    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(
      IS_PUBLIC_KEY,
      targets,
    );
    if (isPublic) return true;

    const token = parseCookies(request.headers.cookie)[SESSION_COOKIE];
    const account = token ? await this.authService.authenticate(token) : null;
    if (!account) {
      this.securityLog.event('access_denied', {
        ...route,
        reason: token ? 'invalid_session' : 'no_credential',
      });
      throw new UnauthorizedException();
    }
    request.account = account;
    return true;
  }
}
