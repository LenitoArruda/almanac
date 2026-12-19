/**
 * Guard of the SQL the Personal AI sends to the database (spec 042, CA5-CA7).
 * It is the second layer: the first is the database role itself, which cannot
 * read credentials or write platform tables whatever the text says. This guard
 * keeps the statement to one command, in the allowed verbs, with DDL only in
 * the account's own schema, and refuses constructs that could reach around the
 * role (settings, files, other accounts' schemas, dynamic SQL).
 */

export type SqlVerdict =
  | { ok: true; sql: string; kind: 'read' | 'write' | 'ddl' }
  | { ok: false; reason: string };

const READ_VERBS = ['select', 'with'];
const WRITE_VERBS = ['insert', 'update', 'delete'];
const DDL_PATTERNS = [
  /^create\s+(unique\s+)?index\b/,
  /^create\s+table\b/,
  /^alter\s+table\b/,
  /^drop\s+table\b/,
  /^drop\s+index\b/,
  /^truncate\b/,
];

const FORBIDDEN_WORDS = [
  'set',
  'reset',
  'copy',
  'do',
  'call',
  'execute',
  'prepare',
  'listen',
  'notify',
  'vacuum',
  'grant',
  'revoke',
  'lock',
  'declare',
  'fetch',
  'security',
  'owner',
  'temp',
  'temporary',
  'unlogged',
  'extension',
  'function',
  'procedure',
  'trigger',
  'role',
  'user',
  'schema',
  'database',
  'tablespace',
];

const FORBIDDEN_FUNCTIONS =
  /\b(set_config|current_setting|pg_[a-z_]+|lo_[a-z_]+|dblink[a-z_]*|[a-z_]*_to_xml[a-z_]*|xpath[a-z_]*|query_to_[a-z]+)\s*\(/;

/** Replaces string literals by `''` and rejects comments and dollar quoting. */
function mask(sql: string): { code: string } | { error: string } {
  let code = '';
  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i] as string;
    const next = sql[i + 1];
    if (ch === '-' && next === '-')
      return { error: 'Comments are not allowed.' };
    if (ch === '/' && next === '*')
      return { error: 'Comments are not allowed.' };
    if (ch === '$') {
      if (
        /[$A-Za-z_0-9]/.test(next ?? '') &&
        /^\$[A-Za-z_]*\$/.test(sql.slice(i))
      ) {
        return { error: 'Dollar quoting is not allowed.' };
      }
      code += ch;
      continue;
    }
    if (ch === "'") {
      let j = i + 1;
      for (; j < sql.length; j += 1) {
        if (sql[j] === "'") {
          if (sql[j + 1] === "'") {
            j += 1;
            continue;
          }
          break;
        }
        if (sql[j] === '\\') {
          return { error: 'Backslash escapes are not allowed.' };
        }
      }
      if (j >= sql.length) return { error: 'Unterminated string.' };
      code += "''";
      i = j;
      continue;
    }
    if (ch === '"') {
      const j = sql.indexOf('"', i + 1);
      if (j < 0) return { error: 'Unterminated identifier.' };
      code += sql.slice(i, j + 1);
      i = j;
      continue;
    }
    code += ch;
  }
  return { code };
}

/** Name of the schema of an account: `pai_` + its uuid without dashes. */
export function schemaOf(accountId: string): string {
  return `pai_${accountId.replace(/-/g, '').toLowerCase()}`;
}

export function checkAgentSql(rawSql: string, accountId: string): SqlVerdict {
  const own = schemaOf(accountId);
  const trimmed = rawSql
    .trim()
    .replace(/;+\s*$/, '')
    .trim();
  if (trimmed === '') return { ok: false, reason: 'Empty statement.' };
  if (trimmed.length > 10_000)
    return { ok: false, reason: 'Statement too long.' };

  const masked = mask(trimmed);
  if ('error' in masked) return { ok: false, reason: masked.error };
  const code = masked.code.toLowerCase().replace(/\s+/g, ' ').trim();

  if (code.includes(';')) {
    return { ok: false, reason: 'Only one statement is allowed.' };
  }
  // The text of literals is masked, so scan the original too for other accounts' schemas.
  for (const match of trimmed.toLowerCase().matchAll(/pai_[0-9a-f]{32}/g)) {
    if (match[0] !== own) {
      return {
        ok: false,
        reason: "Another account's workspace is off limits.",
      };
    }
  }
  // `U&"\0070ai_..."` spells a schema name with escapes the text scan cannot see.
  if (/\bu&/.test(code)) {
    return { ok: false, reason: 'Unicode escapes are not allowed.' };
  }
  if (FORBIDDEN_FUNCTIONS.test(code)) {
    return { ok: false, reason: 'That function is not allowed.' };
  }
  const verb = code.split(' ')[0] ?? '';
  // `SET` belongs to UPDATE and to ON CONFLICT DO UPDATE; `DO` only to ON CONFLICT.
  let scan = code.replace(/"[^"]*"/g, '""');
  if (verb === 'update') scan = scan.replace(/\bset\b/, ' ');
  scan = scan.replace(/\bon conflict\b(.*?)\bdo (update set|nothing)\b/g, ' ');
  const words = scan.split(/[^a-z_]+/);
  const bad = FORBIDDEN_WORDS.find((word) => words.includes(word));
  if (bad) return { ok: false, reason: `"${bad}" is not allowed.` };

  if (READ_VERBS.includes(verb)) {
    // A CTE may hide a write ("with x as (delete ...) select"); data-modifying
    // verbs are refused anywhere in a read.
    if (words.some((w) => WRITE_VERBS.includes(w))) {
      return { ok: false, reason: 'A query must only read.' };
    }
    if (/\binto\b/.test(code)) {
      return { ok: false, reason: 'SELECT INTO is not allowed.' };
    }
    if (/\bfor (update|share|no key update)\b/.test(code)) {
      return { ok: false, reason: 'Row locks are not allowed.' };
    }
    return { ok: true, sql: trimmed, kind: 'read' };
  }
  if (WRITE_VERBS.includes(verb)) {
    return { ok: true, sql: trimmed, kind: 'write' };
  }
  if (DDL_PATTERNS.some((pattern) => pattern.test(code))) {
    // The first table named by the DDL must be unqualified or in the own schema.
    const target =
      /^(?:create (?:unique )?(?:index|table)|alter table|drop (?:table|index)|truncate(?: table)?)(?: if (?:not )?exists)?(?: (?:only|concurrently))?(?: ("?[a-z0-9_]+"?))?(?:\.("?[a-z0-9_]+"?))?/.exec(
        code,
      );
    const schema = target?.[2] ? target[1] : undefined;
    if (schema && schema.replace(/"/g, '') !== own) {
      return { ok: false, reason: 'Only your own workspace can be changed.' };
    }
    // `create index name on schema.table`: check the `on` target as well.
    const on = /\bon (?:only )?("?[a-z0-9_]+"?)\.("?[a-z0-9_]+"?)/.exec(code);
    if (on && (on[1] ?? '').replace(/"/g, '') !== own) {
      return { ok: false, reason: 'Only your own workspace can be changed.' };
    }
    // Foreign keys must not point at platform tables.
    if (/\breferences\b/.test(code)) {
      return {
        ok: false,
        reason: 'References to other tables are not allowed.',
      };
    }
    return { ok: true, sql: trimmed, kind: 'ddl' };
  }
  return { ok: false, reason: 'That kind of statement is not allowed.' };
}
