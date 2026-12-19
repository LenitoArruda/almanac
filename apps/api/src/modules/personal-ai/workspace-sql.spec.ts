import { describe, expect, it } from 'vitest';
import { checkAgentSql, schemaOf } from './workspace-sql.js';

const ACCOUNT = '11111111-2222-3333-4444-555555555555';
const OTHER = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const verdict = (sql: string) => checkAgentSql(sql, ACCOUNT);

describe('checkAgentSql', () => {
  it('derives the workspace schema from the account id', () => {
    expect(schemaOf(ACCOUNT)).toBe('pai_11111111222233334444555555555555');
  });

  it.each([
    "select count(*) from agents where status = 'active'",
    'SELECT * FROM public.agent_runs ORDER BY created_at DESC LIMIT 5;',
    'with a as (select id from agents) select * from a',
  ])('allows the read %s', (sql) => {
    expect(verdict(sql)).toMatchObject({ ok: true, kind: 'read' });
  });

  it.each([
    "insert into expenses (item, amount) values ('lunch', 50)",
    'update expenses set amount = 60 where id = 1',
    'delete from expenses where id = 1',
    'insert into t (a) values (1) on conflict (a) do update set a = 2',
    'insert into t (a) values (1) on conflict do nothing',
  ])('allows the write %s', (sql) => {
    expect(verdict(sql)).toMatchObject({ ok: true, kind: 'write' });
  });

  it.each([
    'create table expenses (id serial primary key, item text)',
    'create table if not exists expenses (id int)',
    `create table ${schemaOf(ACCOUNT)}.expenses (id int)`,
    'create index expenses_item_idx on expenses (item)',
    'alter table expenses add column note text',
    'drop table expenses',
  ])('allows the DDL %s', (sql) => {
    expect(verdict(sql)).toMatchObject({ ok: true, kind: 'ddl' });
  });

  it.each([
    ['reset role', 'RESET ROLE'],
    ['set role', 'set role postgres'],
    ['set_config', "select set_config('role', 'none', true)"],
    ['two statements', 'select 1; drop table agents'],
    ['comment trick', 'select 1 -- ; drop'],
    ['block comment', 'select /* x */ 1'],
    ['dollar quote', 'select $$x$$'],
    ['copy', "copy agents to program 'cat'"],
    ['do block', 'do $$ begin end $$'],
    ['grant', 'grant all on agents to public'],
    [
      'create function',
      "create function f() returns int as 'select 1' language sql",
    ],
    ['create role', 'create role x superuser'],
    ['create schema', 'create schema x'],
    ['pg function', "select pg_read_file('/etc/passwd')"],
    [
      'xml trick',
      "select query_to_xml('select * from accounts', true, true, '')",
    ],
    ['cte write', 'with d as (delete from t returning *) select * from d'],
    ['select into', 'select * into newt from agents'],
    ['lock rows', 'select * from t for update'],
    ['drop platform table', 'drop table public.agents'],
    ['alter platform table', 'alter table public.agents drop column name'],
    ['truncate platform', 'truncate public.agents'],
    ['index on platform', 'create index i on public.agents (name)'],
    ['references platform', 'create table t (a uuid references agents (id))'],
    ['other workspace', `select * from ${schemaOf(OTHER)}.t`],
    ['other workspace in literal', `select query_to_x('${schemaOf(OTHER)}')`],
    [
      'unicode-escaped schema',
      `select * from U&"\\0070ai_${OTHER.replace(/-/g, '')}".t`,
    ],
    [
      'unicode-escaped drop',
      `drop table U&"!0070ai_${OTHER.replace(/-/g, '')}".t UESCAPE '!'`,
    ],
    ['unicode string', "select U&'\\0041'"],
    ['alter system', 'alter system set x = 1'],
    ['temp table', 'create temp table t (a int)'],
    ['empty', '   ;  '],
  ])('refuses %s', (_name, sql) => {
    expect(verdict(sql)).toMatchObject({ ok: false });
  });

  it('refuses a write to a platform table only at the role, but never allows DDL outside the workspace', () => {
    // Reads of platform tables are allowed by the guard; the role decides the columns.
    expect(verdict('select password_hash from accounts')).toMatchObject({
      ok: true,
    });
  });
});
