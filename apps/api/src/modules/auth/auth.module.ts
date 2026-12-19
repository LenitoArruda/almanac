import {
  Global,
  Inject,
  Module,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AccountDirectory } from './account-directory.js';
import { AccountsRepository } from './accounts.repository.js';
import { ApiKeysController } from './api-keys.controller.js';
import { ApiKeysRepository } from './api-keys.repository.js';
import { ApiKeysService } from './api-keys.service.js';
import { API_KEYS_STORE } from './api-keys.types.js';
import { AUTH_CONFIG, readAuthConfig } from './auth.config.js';
import { AuthController } from './auth.controller.js';
import { AuthGuard } from './auth.guard.js';
import { AuthService } from './auth.service.js';
import { ACCOUNTS_STORE } from './auth.types.js';
import { SecurityLog } from './security-log.js';

const CLEANUP_INTERVAL_MS = 10 * 60 * 1000;

@Global()
@Module({
  controllers: [AuthController, ApiKeysController],
  providers: [
    { provide: AUTH_CONFIG, useFactory: () => readAuthConfig() },
    { provide: ACCOUNTS_STORE, useClass: AccountsRepository },
    SecurityLog,
    { provide: API_KEYS_STORE, useClass: ApiKeysRepository },
    AuthService,
    ApiKeysService,
    AccountDirectory,
    // Registered here so that it protects every route of the app (spec 016, CA6).
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
  exports: [
    AuthService,
    AccountDirectory,
    SecurityLog,
    ACCOUNTS_STORE,
    AUTH_CONFIG,
  ],
})
export class AuthModule implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | undefined;

  constructor(@Inject(AuthService) private readonly authService: AuthService) {}

  onModuleInit(): void {
    this.timer = setInterval(() => {
      this.authService.deleteExpiredSessions().catch(() => undefined);
    }, CLEANUP_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }
}
