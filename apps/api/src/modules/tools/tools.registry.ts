import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { runCommand, runCommandInputSchema } from './command.tool.js';
import {
  githubCreateIssue,
  githubCreateIssueInputSchema,
} from './github-issue.tool.js';
import {
  memoryForget,
  memoryKeyInputSchema,
  memoryRecall,
  memorySave,
  memorySaveInputSchema,
  memorySoftSave,
  memorySoftSaveInputSchema,
} from './memory.tool.js';
import { openaiInputSchema, runOpenai } from './openai.tool.js';
import { osShell, osShellInputSchema } from './os-shell.tool.js';
import {
  ragListSources,
  ragListSourcesInputSchema,
  ragSearch,
  ragSearchInputSchema,
} from './rag.tool.js';
import type { ToolContext } from './tool-context.js';
import { getTemperature, getTemperatureInputSchema } from './weather.tool.js';
import { webSearch, webSearchInputSchema } from './web-search.tool.js';

export type ToolSummary = {
  id: string;
  name: string;
  description: string;
  parameters: { name: string; type: string; description: string }[];
};

type ToolDefinition = {
  id: string;
  name: string;
  description: string;
  inputSchema: z.ZodObject<z.ZodRawShape>;
  execute: (input: never, context?: ToolContext) => Promise<unknown>;
};

/** Every tool the platform offers. Agents opt in to a subset by id. */
const TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    id: 'get_temperature',
    name: 'Get temperature',
    description:
      'Returns the current air temperature (°C) for a place, given its latitude and longitude. Data from Open-Meteo.',
    inputSchema: getTemperatureInputSchema,
    execute: ((input: never) =>
      getTemperature(input)) as ToolDefinition['execute'],
  },
  {
    id: 'run_command',
    name: 'Run command',
    description:
      'Runs an allowlisted program on the API server (no shell) and returns its exit code, stdout and stderr. Use only for programs the operator allowed; anything else is refused. Risky: it executes on the host.',
    inputSchema: runCommandInputSchema,
    execute: ((input: never, context?: ToolContext) =>
      runCommand(
        input,
        undefined,
        undefined,
        context?.signal,
      )) as ToolDefinition['execute'],
  },
  {
    id: 'web_search',
    name: 'Web search',
    description:
      'Searches Google and returns up to 10 results (title, URL, snippet). Google may block automated requests; in that case the tool reports an error.',
    inputSchema: webSearchInputSchema,
    execute: ((input: never) => webSearch(input)) as ToolDefinition['execute'],
  },
  {
    id: 'openai',
    name: 'OpenAI',
    description:
      'Delegates a question or task to an OpenAI model (single call, no file or shell access) and returns its answer. Slower and costlier than answering directly.',
    inputSchema: openaiInputSchema,
    execute: ((input: never, context?: ToolContext) =>
      runOpenai(input, undefined, undefined, undefined, {
        tokens: context?.tokens,
        signal: context?.signal,
        maxOutputTokens: context?.maxOutputTokens,
      })) as ToolDefinition['execute'],
  },
  {
    id: 'os.shell',
    name: 'os.shell',
    description:
      'Execute a shell command on the API host and return stdout, stderr, and exit code. Use it for local verification: ls, git status, tests, scripts. Prefer non-interactive commands.',
    inputSchema: osShellInputSchema,
    execute: ((input: never, context?: ToolContext) =>
      osShell(
        input,
        undefined,
        undefined,
        context?.signal,
      )) as ToolDefinition['execute'],
  },
  {
    id: 'memory.save',
    name: 'memory.save',
    description:
      'Persist a long-term hard memory fact for this agent (key/value). Use for preferences, decisions, and facts that should survive across runs. Upserts by key; fails if the agent already has 100 distinct keys.',
    inputSchema: memorySaveInputSchema,
    execute: memorySave as ToolDefinition['execute'],
  },
  {
    id: 'memory.forget',
    name: 'memory.forget',
    description:
      'Delete a long-term hard memory fact by key for this agent. Idempotent if missing.',
    inputSchema: memoryKeyInputSchema,
    execute: memoryForget as ToolDefinition['execute'],
  },
  {
    id: 'memory.recall',
    name: 'memory.recall',
    description:
      'Look up a long-term hard memory by exact key when it may not be in the injected top facts.',
    inputSchema: memoryKeyInputSchema,
    execute: memoryRecall as ToolDefinition['execute'],
  },
  {
    id: 'memory.soft.save',
    name: 'memory.soft.save',
    description:
      'Write a short-term soft memory note for the current run only (key/value). Use as a scratchpad during the run; it does not carry to later runs.',
    inputSchema: memorySoftSaveInputSchema,
    execute: memorySoftSave as ToolDefinition['execute'],
  },
  {
    id: 'rag.search',
    name: 'rag.search',
    description:
      'Semantic search over the RAG corpus. Returns top-k text chunks with score, source id, and title. Use when answering needs private documents.',
    inputSchema: ragSearchInputSchema,
    execute: ragSearch as ToolDefinition['execute'],
  },
  {
    id: 'rag.list_sources',
    name: 'rag.list_sources',
    description:
      'List RAG sources ingested (metadata only: id, title, kind, chunkCount).',
    inputSchema: ragListSourcesInputSchema,
    execute: ragListSources as ToolDefinition['execute'],
  },
  {
    id: 'github.create_issue',
    name: 'github.create_issue',
    description:
      'Creates an issue in the one GitHub repository the operator configured (you cannot choose another) and returns its number, URL and title. It publishes content in a shared place and every new issue may trigger other agents, so use it sparingly: the operator caps the issues per run, and a title that matches an open issue returns that issue (created: false) instead of a new one. Labels that do not exist in the repository are ignored (listed in ignoredLabels in the result), so omit labels when unsure. Never put secrets in the text.',
    inputSchema: githubCreateIssueInputSchema,
    execute: githubCreateIssue as ToolDefinition['execute'],
  },
];

function describeType(schema: z.ZodType): string {
  const type = (schema as { type?: string }).type;
  return type ?? 'unknown';
}

export function listTools(): ToolSummary[] {
  return TOOL_DEFINITIONS.map((tool) => ({
    id: tool.id,
    name: tool.name,
    description: tool.description,
    parameters: Object.entries(tool.inputSchema.shape).map(
      ([name, schema]) => ({
        name,
        type: describeType(schema as z.ZodType),
        description: (schema as z.ZodType).description ?? '',
      }),
    ),
  }));
}

/** Tools that fetch information from outside the RAG corpus (spec 013, RAG-only mode). */
export const EXTERNAL_LOOKUP_TOOL_IDS = [
  'web_search',
  'openai',
  'get_temperature',
] as const;

export const hasRagTools = (ids: string[]) =>
  ids.some((id) => id.startsWith('rag.'));

/**
 * The tools an agent can really use: with any rag.* tool enabled the agent may
 * only look things up in the RAG, so external lookup tools are removed.
 */
export function effectiveToolIds(ids: string[]): string[] {
  if (!hasRagTools(ids)) return ids;
  return ids.filter(
    (id) => !(EXTERNAL_LOOKUP_TOOL_IDS as readonly string[]).includes(id),
  );
}

export function isKnownToolId(id: string): boolean {
  return TOOL_DEFINITIONS.some((tool) => tool.id === id);
}

export type ToolCatalogEntry = {
  id: string;
  description: string;
  parameters: Record<string, unknown>;
};

/** Describes the enabled tools (id, description, JSON schema) for the model. */
export function describeEnabledTools(ids: string[]): ToolCatalogEntry[] {
  return TOOL_DEFINITIONS.filter((tool) => ids.includes(tool.id)).map(
    (tool) => ({
      id: tool.id,
      description: tool.description,
      parameters: z.toJSONSchema(tool.inputSchema) as Record<string, unknown>,
    }),
  );
}

/** Checks that a tool is enabled and the arguments match its schema. */
export function validateToolCall(
  ids: string[],
  id: string,
  args: unknown,
): { ok: true; args: unknown } | { ok: false; reason: string } {
  const definition = TOOL_DEFINITIONS.find((tool) => tool.id === id);
  if (!definition || !ids.includes(id)) {
    return { ok: false, reason: `tool "${id}" is not enabled for this agent` };
  }
  const parsed = definition.inputSchema.safeParse(args);
  if (!parsed.success) {
    return {
      ok: false,
      reason: `invalid arguments for tool "${id}": ${parsed.error.issues
        .map((issue) => `${issue.path.join('.')} ${issue.message}`)
        .join('; ')}`,
    };
  }
  return { ok: true, args: parsed.data };
}

/**
 * Executes an enabled tool outside any model runtime. Throws when the tool is
 * not enabled or the arguments do not match its schema. Tools that need to
 * know the calling agent (memory) read it from `context`.
 */
export async function executeTool(
  ids: string[],
  id: string,
  args: unknown,
  context?: ToolContext,
): Promise<unknown> {
  const check = validateToolCall(ids, id, args);
  if (!check.ok) throw new Error(check.reason);
  const definition = TOOL_DEFINITIONS.find((tool) => tool.id === id);
  if (!definition) throw new Error(`Unknown tool "${id}"`);
  return (
    definition.execute as (
      input: unknown,
      context?: ToolContext,
    ) => Promise<unknown>
  )(check.args, context);
}

/** Builds the Mastra tools for the enabled ids (unknown ids are ignored). */
export function buildMastraTools(ids: string[]) {
  const tools: Record<string, ReturnType<typeof createTool>> = {};
  for (const definition of TOOL_DEFINITIONS) {
    if (!ids.includes(definition.id)) continue;
    tools[definition.id] = createTool({
      id: definition.id,
      description: definition.description,
      inputSchema: definition.inputSchema,
      execute: async (inputData: unknown) =>
        (definition.execute as (input: unknown) => Promise<unknown>)(inputData),
    });
  }
  return tools;
}
