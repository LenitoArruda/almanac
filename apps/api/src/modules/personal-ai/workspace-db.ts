import { Logger } from '@nestjs/common';
import type { Pool } from 'pg';
import { PersonalAiError } from './personal-ai.types.js';
import { schemaOf } from './workspace-sql.js';

export type SqlKind = 'read' | 'write' | 'ddl';

export type SqlResult = {
  rows: Record<string, unknown>[];
  rowCount: number;
  truncated: boolean;
};

/** The database as the agent sees it: only through a restricted role (spec 042, CA4-CA7). */
export interface WorkspaceDb {
  /** False when the restricted role is not configured: the database tools are off. */
  available(): boolean;
  run(accountId: string, sql: string, kind: SqlKind): Promise<SqlResult>;
}

export const WORKSPACE_DB = Symbol('WORKSPACE_DB');

/** A statement the database refused. `denied` = missing privilege. The message is safe for the model. */
export class SqlRefusedError extends Error {
  constructor(
    readonly denied: boolean,
    message: string,
  ) {
    super(message);
    this.name = 'SqlRefusedError';
  }
}

const quote = (identifier: string) => `"${identifier.replace(/"/g, '""')}"`;

export class PgWorkspaceDb implements WorkspaceDb {
  private readonly logger = new Logger(PgWorkspaceDb.name);
  private readonly ready = new Set<string>();

  constructor(
    /** Owner connection: only creates the account's schema and grants it. */
    private readonly admin: Pool,
    /** Connection of the restricted `personal_ai_agent` role; null = off. */
    private readonly agent: Pool | null,
    private readonly limits: { statementTimeoutMs: number; maxRows: number },
  ) {}

  available(): boolean {
    return this.agent !== null;
  }

  private async ensureSchema(accountId: string): Promise<string> {
    const schema = schemaOf(accountId);
    if (this.ready.has(schema)) return schema;
    await this.admin.query(`CREATE SCHEMA IF NOT EXISTS ${quote(schema)}`);
    await this.admin.query(
      `GRANT ALL ON SCHEMA ${quote(schema)} TO personal_ai_agent`,
    );
    await this.admin.query(
      `ALTER DEFAULT PRIVILEGES IN SCHEMA ${quote(schema)} GRANT ALL ON TABLES TO personal_ai_agent`,
    );
    this.ready.add(schema);
    return schema;
  }

  async run(accountId: string, sql: string, kind: SqlKind): Promise<SqlResult> {
    if (!this.agent) {
      throw new PersonalAiError(
        'unavailable',
        'The database tools are not configured.',
      );
    }
    const schema = await this.ensureSchema(accountId);
    const client = await this.agent.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SET LOCAL search_path TO ${quote(schema)}, public`);
      await client.query(
        `SET LOCAL statement_timeout = ${Math.floor(this.limits.statementTimeoutMs)}`,
      );
      if (kind === 'read') await client.query('SET TRANSACTION READ ONLY');
      const result = await client.query(sql);
      await client.query('COMMIT');
      const rows = (result.rows ?? []) as Record<string, unknown>[];
      return {
        rows: rows.slice(0, this.limits.maxRows),
        rowCount: result.rowCount ?? rows.length,
        truncated: rows.length > this.limits.maxRows,
      };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      const code = (error as { code?: string }).code ?? '';
      if (code === '42501') {
        throw new SqlRefusedError(
          true,
          'Permission denied for that table or column.',
        );
      }
      if (code === '57014') {
        throw new SqlRefusedError(
          false,
          'The statement took too long and was cancelled.',
        );
      }
      this.logger.warn(`Agent statement failed (${code || 'unknown'})`);
      // Database messages describe tables and columns, not secrets; they help the model fix its SQL.
      const message =
        error instanceof Error ? error.message.slice(0, 200) : 'failed';
      throw new SqlRefusedError(false, `The statement failed: ${message}`);
    } finally {
      client.release();
    }
  }
}
