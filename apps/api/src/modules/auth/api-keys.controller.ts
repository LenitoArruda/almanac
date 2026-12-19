import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
} from '@nestjs/common';
import { ApiKeysService, type ApiKeyView } from './api-keys.service.js';
import type { AccountPrincipal } from './auth.types.js';
import { CurrentAccount, SessionOnly } from './decorators.js';

/** Managing keys needs a browser session: a key cannot create or revoke keys (spec 025, CA10). */
@SessionOnly()
@Controller('api-keys')
export class ApiKeysController {
  constructor(private readonly apiKeys: ApiKeysService) {}

  @Post()
  create(
    @CurrentAccount() account: AccountPrincipal,
    @Body() body: unknown,
  ): Promise<ApiKeyView & { key: string }> {
    return this.apiKeys.create(account.id, body);
  }

  @Get()
  list(@CurrentAccount() account: AccountPrincipal): Promise<ApiKeyView[]> {
    return this.apiKeys.list(account.id);
  }

  @Delete(':id')
  @HttpCode(204)
  async revoke(
    @CurrentAccount() account: AccountPrincipal,
    @Param('id') id: string,
  ): Promise<void> {
    await this.apiKeys.revoke(account.id, id);
  }
}
