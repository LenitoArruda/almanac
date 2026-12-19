import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AuditService } from './audit.service.js';
import { KnowledgeService } from './knowledge.service.js';
import { MemoryService } from './memory.service.js';
import { WebTools, WebToolError } from './web-tools.js';
import {
  SqlRefusedError,
  WORKSPACE_DB,
  type WorkspaceDb,
} from './workspace-db.js';
import { checkAgentSql } from './workspace-sql.js';
import { PersonalAiError } from './personal-ai.types.js';

export const WEB_TOOLS = Symbol('WEB_TOOLS');

const schemas = {
  sql: z.object({ sql: z.string().min(1) }),
  remember: z.object({
    category: z
      .enum(['preference', 'pattern', 'fact', 'decision'])
      .default('fact'),
    content: z.string().min(1),
  }),
  forget_memory: z.object({ text: z.string().min(1) }),
  save_knowledge: z.object({
    title: z.string().min(1),
    text: z.string().min(1),
  }),
  search_knowledge: z.object({ query: z.string().min(1) }),
  forget_knowledge: z.object({ title: z.string().min(1) }),
  web_search: z.object({ query: z.string().min(1) }),
  web_fetch: z.object({ url: z.string().min(1) }),
} as const;

type ToolName = keyof typeof schemas;
const isToolName = (name: string): name is ToolName => name in schemas;

/** Every tool the model can call. They return text for the model; failures are text too, never throws. */
@Injectable()
export class PersonalAiTools {
  /* eslint-disable no-dupe-args, no-redeclare --
     False positive: each `@Inject(...)` parameter decorator is read as a repeated
     parameter named `Inject`. It is how Nest injects by token. */
  constructor(
    @Inject(WORKSPACE_DB) private readonly db: WorkspaceDb,
    @Inject(WEB_TOOLS) private readonly web: WebTools,
    private readonly memory: MemoryService,
    private readonly knowledge: KnowledgeService,
    private readonly audit: AuditService,
  ) {}
  /* eslint-enable no-dupe-args, no-redeclare */

  async execute(
    accountId: string,
    name: string,
    input: unknown,
    signal?: AbortSignal,
  ): Promise<string> {
    if (!isToolName(name)) return `ERROR: unknown tool "${name}".`;
    const parsed = schemas[name].safeParse(input);
    if (!parsed.success) return `ERROR: invalid input for ${name}.`;
    try {
      return await this.run(accountId, name, parsed.data as never, signal);
    } catch (error) {
      if (error instanceof PersonalAiError) return `ERROR: ${error.message}`;
      if (error instanceof WebToolError || error instanceof SqlRefusedError) {
        return `ERROR: ${error.message}`;
      }
      return `ERROR: ${name} is not available right now.`;
    }
  }

  private async run(
    accountId: string,
    name: ToolName,
    input: Record<string, string>,
    signal?: AbortSignal,
  ): Promise<string> {
    switch (name) {
      case 'sql':
        return this.sql(accountId, input.sql ?? '');
      case 'remember': {
        const saved = await this.memory.remember(accountId, {
          category: input.category as
            'preference' | 'pattern' | 'fact' | 'decision',
          content: input.content ?? '',
          origin: 'agent',
        });
        return saved
          ? `Remembered: ${saved.content}`
          : 'Not remembered: that kind of content is never stored.';
      }
      case 'forget_memory': {
        const count = await this.memory.forgetMatching(
          accountId,
          input.text ?? '',
        );
        return count > 0
          ? `Forgot ${count} memory item(s).`
          : 'No memory matched.';
      }
      case 'save_knowledge': {
        const result = await this.knowledge.save(accountId, {
          title: input.title ?? 'note',
          text: input.text ?? '',
        });
        return `Saved ${result.chunks} chunk(s)${result.indexed ? '' : '; semantic index unavailable, text search only'}.`;
      }
      case 'search_knowledge': {
        const { hits, degraded } = await this.knowledge.search(
          accountId,
          input.query ?? '',
        );
        if (hits.length === 0) return 'No saved knowledge matched.';
        return (
          (degraded
            ? '(semantic search unavailable; text search only)\n'
            : '') +
          hits
            .map((hit, i) => `[${i + 1}] ${hit.title}: ${hit.text}`)
            .join('\n---\n')
        );
      }
      case 'forget_knowledge': {
        const count = await this.knowledge.forget(accountId, input.title ?? '');
        return count > 0
          ? `Removed ${count} chunk(s).`
          : 'No knowledge with that title.';
      }
      case 'web_search': {
        try {
          const results = await this.web.search(input.query ?? '', signal);
          await this.audit.record(
            accountId,
            'web_search',
            'ok',
            `"${input.query}": ${results.length} result(s)`,
          );
          return results.length === 0
            ? 'No results.'
            : results
                .map((r, i) => `[${i + 1}] ${r.title}\n${r.url}\n${r.snippet}`)
                .join('\n\n');
        } catch (error) {
          await this.audit.record(
            accountId,
            'web_search',
            'error',
            `"${input.query}" failed`,
          );
          throw error;
        }
      }
      case 'web_fetch': {
        try {
          const page = await this.web.fetchPage(input.url ?? '', signal);
          await this.audit.record(accountId, 'web_fetch', 'ok', page.url);
          return `Source: ${page.url}${page.truncated ? ' (truncated)' : ''}\n${page.text}`;
        } catch (error) {
          await this.audit.record(
            accountId,
            'web_fetch',
            'error',
            `${input.url} failed`,
          );
          throw error;
        }
      }
    }
  }

  private async sql(accountId: string, statement: string): Promise<string> {
    if (!this.db.available()) {
      return 'ERROR: the database tools are not configured.';
    }
    const verdict = checkAgentSql(statement, accountId);
    if (!verdict.ok) {
      await this.audit.record(
        accountId,
        'sql_read',
        'denied',
        `${verdict.reason} ${statement}`,
      );
      return `DENIED: ${verdict.reason}`;
    }
    const kind = `sql_${verdict.kind}` as 'sql_read' | 'sql_write' | 'sql_ddl';
    try {
      const result = await this.db.run(accountId, verdict.sql, verdict.kind);
      await this.audit.record(accountId, kind, 'ok', verdict.sql);
      const body = JSON.stringify(result.rows);
      return `${result.rowCount} row(s)${result.truncated ? ' (showing the first ones)' : ''}\n${body}`;
    } catch (error) {
      const denied = error instanceof SqlRefusedError && error.denied;
      await this.audit.record(
        accountId,
        kind,
        denied ? 'denied' : 'error',
        verdict.sql,
      );
      if (denied) return `DENIED: ${(error as Error).message}`;
      throw error;
    }
  }
}
