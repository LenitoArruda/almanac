import {
  BadRequestException,
  Logger,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  UploadedFiles,
  UseFilters,
  UseInterceptors,
  type ArgumentsHost,
  type ExceptionFilter,
  Catch,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import type { AccountPrincipal } from '../auth/auth.types.js';
import { CurrentAccount } from '../auth/decorators.js';
import { z } from 'zod';
import { RAG_LIMITS } from './rag.config.js';
import {
  RagCapacityError,
  RagRejectedError,
  RagUnavailableError,
} from './rag.errors.js';
import {
  RagService,
  type FileResult,
  type RagScope,
  type UploadedFileInput,
} from './rag.service.js';
import type { DocumentRecord } from './vector-store.js';

const textSchema = z.object({
  title: z.string().trim().max(200).optional(),
  text: z
    .string()
    .trim()
    .min(1, 'Text must not be empty.')
    .max(
      RAG_LIMITS.maxTextChars,
      `Text must have at most ${RAG_LIMITS.maxTextChars} characters.`,
    ),
});

/** Maps /rag domain errors to HTTP without leaking internals. */
@Catch(RagUnavailableError, RagCapacityError, RagRejectedError)
export class RagExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('RagExceptionFilter');

  catch(
    error: RagUnavailableError | RagCapacityError | RagRejectedError,
    host: ArgumentsHost,
  ) {
    const status =
      error instanceof RagUnavailableError
        ? 503
        : error instanceof RagCapacityError
          ? 507
          : 400;
    // Never the request content (spec 013, observability and privacy NFRs).
    if (status !== 400) {
      this.logger.warn(
        error instanceof RagUnavailableError
          ? `/rag unavailable (${error.dependency}): ${status}`
          : `/rag capacity reached: ${status}`,
      );
    }
    const body = {
      statusCode: status,
      message: error.message,
      ...(error instanceof RagUnavailableError
        ? { dependency: error.dependency }
        : {}),
    };
    host.switchToHttp().getResponse().status(status).json(body);
  }
}

// Hard transport cap (aborts the whole upload); the 10 MB rule is applied per file.
const UPLOAD_HARD_LIMIT = 50 * 1024 * 1024;

/** The documents of the signed-in account only (spec 016, CA9). */
function scopeOf(account: AccountPrincipal): RagScope {
  return { account: account.id, namespace: account.ragNamespace };
}

@Controller('rag')
@UseFilters(RagExceptionFilter)
export class RagController {
  constructor(private readonly ragService: RagService) {}

  @Post('texts')
  async createText(
    @CurrentAccount() account: AccountPrincipal,
    @Body() body: unknown,
  ): Promise<DocumentRecord> {
    const parsed = textSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid text.',
      );
    }
    return this.ragService.ingestText(
      scopeOf(account),
      parsed.data.title,
      parsed.data.text,
    );
  }

  @Post('files')
  @UseInterceptors(
    FilesInterceptor('files', RAG_LIMITS.maxFilesPerRequest, {
      limits: { fileSize: UPLOAD_HARD_LIMIT },
    }),
  )
  async createFiles(
    @CurrentAccount() account: AccountPrincipal,
    @UploadedFiles() files: UploadedFileInput[] | undefined,
  ): Promise<{ results: FileResult[] }> {
    if (!files || files.length === 0) {
      throw new BadRequestException('Select at least one file.');
    }
    return {
      results: await this.ragService.ingestFiles(scopeOf(account), files),
    };
  }

  @Get('documents')
  list(@CurrentAccount() account: AccountPrincipal): Promise<DocumentRecord[]> {
    return this.ragService.list(scopeOf(account));
  }

  @Delete('documents/:id')
  @HttpCode(204)
  async remove(
    @CurrentAccount() account: AccountPrincipal,
    @Param('id') id: string,
  ): Promise<void> {
    await this.ragService.remove(scopeOf(account), id);
  }
}
