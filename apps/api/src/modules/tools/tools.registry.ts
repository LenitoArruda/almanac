import { createTool } from '@mastra/core/tools';
import type { z } from 'zod';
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
