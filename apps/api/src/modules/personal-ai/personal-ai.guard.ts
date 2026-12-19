import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AccountPrincipal } from '../auth/auth.types.js';
import {
  isAuthorized,
  PERSONAL_AI_CONFIG,
  type PersonalAiConfig,
} from './personal-ai.config.js';

/**
 * Only the accounts listed in the configuration reach the Personal AI (spec 042,
 * decision 1, CA2). Everyone else gets the same 404 as a route that does not exist.
 */
@Injectable()
export class PersonalAiGuard implements CanActivate {
  constructor(
    @Inject(PERSONAL_AI_CONFIG) private readonly config: PersonalAiConfig,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context
      .switchToHttp()
      .getRequest<{ account?: AccountPrincipal }>();
    if (!request.account || !isAuthorized(this.config, request.account)) {
      throw new NotFoundException();
    }
    return true;
  }
}
