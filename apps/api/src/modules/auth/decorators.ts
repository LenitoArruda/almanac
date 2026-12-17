import {
  createParamDecorator,
  SetMetadata,
  type ExecutionContext,
} from '@nestjs/common';
import type { AccountPrincipal } from './auth.types.js';

export const IS_PUBLIC_KEY = 'auth:isPublic';
export const SESSION_ONLY_KEY = 'auth:sessionOnly';
export const API_KEY_ONLY_KEY = 'auth:apiKeyOnly';
export const SKIP_ORIGIN_CHECK_KEY = 'auth:skipOriginCheck';

/** The route needs no session. Only create account, login and the webhook use it. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/** The route is called server to server (no browser Origin to verify). */
export const SkipOriginCheck = () => SetMetadata(SKIP_ORIGIN_CHECK_KEY, true);

/** The authenticated account of the request. */
export const CurrentAccount = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AccountPrincipal => {
    const request = context
      .switchToHttp()
      .getRequest<{ account?: AccountPrincipal }>();
    if (!request.account) {
      // A private route reached without the guard would be a wiring bug.
      throw new Error('No authenticated account on the request');
    }
    return request.account;
  },
);

/** Only a browser session may call it; an API key gets 403 (spec 025, CA10). */
export const SessionOnly = () => SetMetadata(SESSION_ONLY_KEY, true);

/** Only an API key (Bearer) may call it; a session cookie gets 401 (spec 025, CA16). */
export const ApiKeyOnly = () => SetMetadata(API_KEY_ONLY_KEY, true);
