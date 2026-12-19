import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Request, Response } from 'express';
import type { AccountPrincipal } from '../auth/auth.types.js';
import { ApiKeyOnly, CurrentAccount } from '../auth/decorators.js';
import { McpService } from './mcp.service.js';

/**
 * MCP server of the platform (spec 024): stateless Streamable HTTP. Since spec
 * 025 it only answers to an API key sent as `Authorization: Bearer`, and acts
 * for the account of that key.
 */
@ApiKeyOnly()
@Controller('mcp')
export class McpController {
  constructor(private readonly mcp: McpService) {}

  @Post()
  async handle(
    @CurrentAccount() account: AccountPrincipal,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const server = this.mcp.createServer(account.id);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  }

  @Get()
  @HttpCode(405)
  notStreamable(@Res() res: Response): void {
    res.status(405).set('Allow', 'POST').json({ message: 'Use POST' });
  }

  @Delete()
  noSession(@Res() res: Response): void {
    res.status(405).set('Allow', 'POST').json({ message: 'Use POST' });
  }
}
