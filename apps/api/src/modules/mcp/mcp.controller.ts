import {
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Request, Response } from 'express';
import { Public } from '../auth/decorators.js';
import { McpService } from './mcp.service.js';

/**
 * MCP server of the platform (spec 024): stateless Streamable HTTP. It needs no
 * client authentication in this version (user decision); the guard still refuses
 * browser requests from another Origin, and the server is off unless configured.
 */
@Controller('mcp')
export class McpController {
  constructor(private readonly mcp: McpService) {}

  @Public()
  @Post()
  async handle(@Req() req: Request, @Res() res: Response): Promise<void> {
    if (!this.mcp.enabled) throw new NotFoundException();
    const server = this.mcp.createServer();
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

  @Public()
  @Get()
  @HttpCode(405)
  notStreamable(@Res() res: Response): void {
    res.status(405).set('Allow', 'POST').json({ message: 'Use POST' });
  }

  @Public()
  @Delete()
  noSession(@Res() res: Response): void {
    res.status(405).set('Allow', 'POST').json({ message: 'Use POST' });
  }
}
