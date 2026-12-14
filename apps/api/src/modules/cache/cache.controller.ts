import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { CacheService, type CacheStats } from './cache.service.js';
import { CACHE_SCOPES } from './cache.types.js';

const clearQuerySchema = z.object({ scope: z.enum(CACHE_SCOPES).optional() });

@Controller('cache')
export class CacheController {
  constructor(private readonly cache: CacheService) {}

  @Get('stats')
  stats(): Promise<CacheStats> {
    return this.cache.snapshot();
  }

  @Delete()
  async clear(@Query() query: unknown) {
    const parsed = clearQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new BadRequestException(
        `scope must be one of: ${CACHE_SCOPES.join(', ')}.`,
      );
    }
    const removed = await this.cache.clear(parsed.data.scope);
    return { removed };
  }
}
