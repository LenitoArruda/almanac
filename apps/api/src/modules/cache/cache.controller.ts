import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import type { AccountPrincipal } from '../auth/auth.types.js';
import { CurrentAccount } from '../auth/decorators.js';
import { CacheService, type CacheStats } from './cache.service.js';
import { CACHE_SCOPES } from './cache.types.js';

const clearQuerySchema = z.object({ scope: z.enum(CACHE_SCOPES).optional() });

@Controller('cache')
export class CacheController {
  constructor(private readonly cache: CacheService) {}

  @Get('stats')
  stats(@CurrentAccount() account: AccountPrincipal): Promise<CacheStats> {
    return this.cache.snapshot(account.id);
  }

  @Delete()
  async clear(
    @CurrentAccount() account: AccountPrincipal,
    @Query() query: unknown,
  ) {
    const parsed = clearQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new BadRequestException(
        `scope must be one of: ${CACHE_SCOPES.join(', ')}.`,
      );
    }
    const removed = await this.cache.clear(account.id, parsed.data.scope);
    return { removed };
  }
}
