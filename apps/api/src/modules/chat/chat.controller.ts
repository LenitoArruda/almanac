import { Body, Controller, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { AccountPrincipal } from '../auth/auth.types.js';
import { CurrentAccount, SessionOnly } from '../auth/decorators.js';
import { ChatService } from './chat.service.js';

/**
 * `POST /chat` (spec 040): browser session only (the console uses it; an API
 * key gets 403). The answer is a Server-Sent Events stream of `ChatEvent`s.
 */
@SessionOnly()
@Controller('chat')
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Post()
  async send(
    @CurrentAccount() account: AccountPrincipal,
    @Body() body: unknown,
    @Res() res: Response,
  ): Promise<void> {
    // Throws 400 as plain JSON, before the stream opens.
    const payload = this.chat.validate(body);

    res.status(200).set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();

    let closed = false;
    res.on('close', () => {
      closed = true;
    });

    try {
      for await (const event of this.chat.stream(
        account.id,
        payload,
        () => closed,
      )) {
        if (closed) break;
        res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      }
    } catch {
      if (!closed) {
        res.write(
          `event: error\ndata: ${JSON.stringify({ type: 'error', code: 'run_failed', message: 'The agent run failed. Try again.' })}\n\n`,
        );
      }
    } finally {
      res.end();
    }
  }
}
