import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { getTemperature, getTemperatureInputSchema } from './weather.tool.js';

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
  execute: (input: never) => Promise<unknown>;
};

/** Every tool the platform offers. Agents opt in to a subset by id. */
const TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    id: 'get_temperature',
    name: 'Get temperature',
    description:
      'Returns the current air temperature (°C) for a place, given its latitude and longitude. Data from Open-Meteo.',
    inputSchema: getTemperatureInputSchema,
    execute: getTemperature as ToolDefinition['execute'],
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
 * not enabled or the arguments do not match its schema.
 */
export async function executeTool(
  ids: string[],
  id: string,
  args: unknown,
): Promise<unknown> {
  const check = validateToolCall(ids, id, args);
  if (!check.ok) throw new Error(check.reason);
  const definition = TOOL_DEFINITIONS.find((tool) => tool.id === id);
  if (!definition) throw new Error(`Unknown tool "${id}"`);
  return (definition.execute as (input: unknown) => Promise<unknown>)(
    check.args,
  );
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
