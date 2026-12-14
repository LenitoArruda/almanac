import { z } from 'zod';
import type { ToolContext } from './tool-context.js';

const keyField = z
  .string()
  .describe(
    'Memory key, exact and case-sensitive (max 100 characters), e.g. "preferred_language".',
  );

export const memorySaveInputSchema = z.object({
  key: keyField,
  value: z
    .string()
    .describe('Text to remember for this key (max 2000 characters).'),
});

export const memoryKeyInputSchema = z.object({ key: keyField });

export const memorySoftSaveInputSchema = z.object({
  key: keyField,
  value: z
    .string()
    .describe('Note text for the current run only (max 1000 characters).'),
});

function requireContext(context: ToolContext | undefined): ToolContext {
  if (!context) {
    throw new Error('Memory tools can only run inside an agent run.');
  }
  return context;
}

type SaveInput = z.infer<typeof memorySaveInputSchema>;
type KeyInput = z.infer<typeof memoryKeyInputSchema>;

/** `memory.save`: persists a long-term fact for the run's agent (upsert by key). */
export async function memorySave(input: SaveInput, context?: ToolContext) {
  const { memory } = requireContext(context);
  const result = await memory.save(input.key, input.value);
  return { saved: true, key: result.key, replaced: result.replaced };
}

/** `memory.forget`: deletes a long-term fact; a missing key is not an error. */
export async function memoryForget(input: KeyInput, context?: ToolContext) {
  const { memory } = requireContext(context);
  const result = await memory.forget(input.key);
  return { forgotten: true, key: result.key, existed: result.deleted };
}

/** `memory.recall`: reads a long-term fact by exact key. */
export async function memoryRecall(input: KeyInput, context?: ToolContext) {
  const { memory } = requireContext(context);
  return memory.recall(input.key);
}

/** `memory.soft.save`: writes a scratchpad note that lasts only for this run. */
export async function memorySoftSave(input: SaveInput, context?: ToolContext) {
  const { memory } = requireContext(context);
  const result = memory.saveNote(input.key, input.value);
  return {
    saved: true,
    scope: 'run',
    key: result.key,
    replaced: result.replaced,
  };
}
