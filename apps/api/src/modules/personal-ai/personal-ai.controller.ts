import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { z } from 'zod';
import type { AccountPrincipal } from '../auth/auth.types.js';
import { CurrentAccount, SessionOnly } from '../auth/decorators.js';
import { AuditService } from './audit.service.js';
import { MemoryService } from './memory.service.js';
import {
  isAuthorized,
  PERSONAL_AI_CONFIG,
  readPersonalAiConfig,
  type PersonalAiConfig,
} from './personal-ai.config.js';
import { PersonalAiGuard } from './personal-ai.guard.js';
import { PersonalAiService } from './personal-ai.service.js';
import { PersonalAiError, type ConversationTurn } from './personal-ai.types.js';

const STATUS: Record<PersonalAiError['code'], number> = {
  invalid_request: 400,
  audio_invalid: 400,
  audio_too_large: 413,
  no_speech: 422,
  blocked: 422,
  rate_limited: 429,
  unavailable: 503,
  run_failed: 500,
};

function toHttp(error: unknown): never {
  if (error instanceof PersonalAiError) {
    const statusCode = STATUS[error.code];
    throw new HttpException(
      { statusCode, code: error.code, message: error.message },
      statusCode,
    );
  }
  throw error;
}

const memoryBody = z.object({ content: z.string() });
const historySchema = z
  .array(z.object({ role: z.enum(['user', 'assistant']), content: z.string() }))
  .max(100);

type UploadedAudio = { buffer: Buffer; mimetype: string };

/**
 * The Personal AI (spec 042): browser session only, and only for the accounts
 * on the configured list. `status` is open to any session so the screen can
 * say "not available" instead of failing.
 */
@SessionOnly()
@Controller('personal-ai')
export class PersonalAiController {
  constructor(
    private readonly service: PersonalAiService,
    private readonly memories: MemoryService,
    private readonly audit: AuditService,
    @Inject(PERSONAL_AI_CONFIG) private readonly config: PersonalAiConfig,
  ) {}

  @Get('status')
  status(@CurrentAccount() account: AccountPrincipal): { available: boolean } {
    return { available: isAuthorized(this.config, account) };
  }

  @UseGuards(PersonalAiGuard)
  @Post('messages')
  async send(
    @CurrentAccount() account: AccountPrincipal,
    @Body() body: unknown,
    @Res() res: Response,
  ): Promise<void> {
    let payload;
    try {
      payload = this.service.validate(body);
    } catch (error) {
      toHttp(error);
    }

    res.status(200).set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();

    // The client leaving (Stop) aborts the turn in progress (CA21).
    const abort = new AbortController();
    res.on('close', () => abort.abort());

    try {
      for await (const event of this.service.stream(
        account.id,
        payload,
        abort.signal,
      )) {
        if (abort.signal.aborted) break;
        res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      }
    } finally {
      res.end();
    }
  }

  @UseGuards(PersonalAiGuard)
  @Post('voice')
  @UseInterceptors(
    FileInterceptor('audio', {
      // The exact limit is enforced by the service with a clear error.
      limits: { fileSize: readPersonalAiConfig().maxAudioBytes * 2 },
    }),
  )
  @HttpCode(200)
  async voice(
    @CurrentAccount() account: AccountPrincipal,
    @UploadedFile() file: UploadedAudio | undefined,
    @Body() body: Record<string, unknown>,
  ) {
    if (!file) {
      toHttp(new PersonalAiError('audio_invalid', 'No audio was sent.'));
    }
    let history: ConversationTurn[] = [];
    if (typeof body.history === 'string') {
      try {
        const parsed = historySchema.safeParse(JSON.parse(body.history));
        if (!parsed.success) throw new Error('bad history');
        history = parsed.data;
      } catch {
        toHttp(
          new PersonalAiError(
            'invalid_request',
            'Invalid conversation history.',
          ),
        );
      }
    }
    const seconds = Number(body.durationSeconds);
    try {
      return await this.service.respondToVoice(account.id, {
        audio: file.buffer,
        mime: file.mimetype,
        history,
        ...(Number.isFinite(seconds) && seconds > 0
          ? { durationSeconds: seconds }
          : {}),
      });
    } catch (error) {
      toHttp(error);
    }
  }

  @UseGuards(PersonalAiGuard)
  @Get('memories')
  async listMemories(@CurrentAccount() account: AccountPrincipal) {
    return { memories: await this.memories.list(account.id) };
  }

  @UseGuards(PersonalAiGuard)
  @Patch('memories/:id')
  async editMemory(
    @CurrentAccount() account: AccountPrincipal,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const parsed = memoryBody.safeParse(body);
    if (!parsed.success) {
      toHttp(new PersonalAiError('invalid_request', 'Invalid memory.'));
    }
    try {
      const updated = await this.memories.edit(
        account.id,
        id,
        parsed.data.content,
      );
      if (!updated) throw new NotFoundException();
      return updated;
    } catch (error) {
      toHttp(error);
    }
  }

  @UseGuards(PersonalAiGuard)
  @Delete('memories/:id')
  @HttpCode(204)
  async deleteMemory(
    @CurrentAccount() account: AccountPrincipal,
    @Param('id') id: string,
  ): Promise<void> {
    if (!(await this.memories.forget(account.id, id)))
      throw new NotFoundException();
  }

  @UseGuards(PersonalAiGuard)
  @Get('audit')
  async auditLog(@CurrentAccount() account: AccountPrincipal) {
    return { entries: await this.audit.list(account.id) };
  }
}
