import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import type { CookieOptions, Request, Response } from 'express';
import { AUTH_CONFIG, type AuthConfig } from './auth.config.js';
import { AuthService } from './auth.service.js';
import type { AccountPrincipal } from './auth.types.js';
import { parseCookies, SESSION_COOKIE } from './cookies.js';
import { CurrentAccount, Public } from './decorators.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    @Inject(AUTH_CONFIG) private readonly config: AuthConfig,
  ) {}

  private cookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      sameSite: this.config.cookieSameSite,
      secure: this.config.cookieSecure,
      path: '/',
    };
  }

  @Public()
  @Post('signup')
  signup(
    @Body() body: unknown,
    @Req() request: Request,
  ): Promise<{ id: string; email: string }> {
    return this.authService.signUp(body, request.ip ?? 'unknown');
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ id: string; email: string }> {
    const session = await this.authService.login(body);
    response.cookie(SESSION_COOKIE, session.token, {
      ...this.cookieOptions(),
      expires: session.expiresAt,
    });
    return session.account;
  }

  @Post('logout')
  @HttpCode(204)
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const token = parseCookies(request.headers.cookie)[SESSION_COOKIE];
    if (token) await this.authService.logout(token);
    response.clearCookie(SESSION_COOKIE, this.cookieOptions());
  }

  @Get('me')
  me(@CurrentAccount() account: AccountPrincipal): {
    id: string;
    email: string;
  } {
    return { id: account.id, email: account.email };
  }
}
