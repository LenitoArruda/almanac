import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { listTools } from '../src/modules/tools/tools.registry.js';
import { REQUIRED_FLOWS } from './flows.js';

// Spec 019, CA1 and the metric "100% of the listed functional flows covered by
// at least one case": the list of flows is fixed in `flows.ts` and the list of
// tools comes from the tool registry itself, so a new tool without a case fails
// here instead of depending on someone remembering.
const DIRECTORY = new URL('./', import.meta.url);

/** The `[flow:x]` and `[tool:y]` tags that start a quoted test title in the flow files. */
function claimedTags(): { flows: Set<string>; tools: Set<string> } {
  const flows = new Set<string>();
  const tools = new Set<string>();
  const files = readdirSync(DIRECTORY).filter(
    (file) =>
      /^flow-[a-z-]+\.eval\.ts$/.test(file) && file !== 'flow-coverage.eval.ts',
  );
  for (const file of files) {
    const source = readFileSync(new URL(file, DIRECTORY), 'utf8');
    for (const title of source.matchAll(
      /(['"`])((?:\[(?:flow|tool):[^\]]+\]\s*)+)/g,
    )) {
      for (const tag of (title[2] ?? '').matchAll(
        /\[(flow|tool):([^\]]+)\]/g,
      )) {
        (tag[1] === 'flow' ? flows : tools).add(tag[2] as string);
      }
    }
  }
  return { flows, tools };
}

describe('coverage of the functional flows', () => {
  const { flows, tools } = claimedTags();

  it.each(REQUIRED_FLOWS)('has a case for the flow %s', (flow) => {
    expect(flows.has(flow)).toBe(true);
  });

  it('has no case for a flow that is not in the required list (a typo would hide a gap)', () => {
    expect(
      [...flows].filter(
        (flow) => !(REQUIRED_FLOWS as readonly string[]).includes(flow),
      ),
    ).toEqual([]);
  });

  it.each(listTools().map((tool) => tool.id))(
    'has a case for the tool %s',
    (tool) => {
      expect(tools.has(tool)).toBe(true);
    },
  );

  it('has no case for a tool that does not exist', () => {
    const known = listTools().map((tool) => tool.id);
    expect([...tools].filter((tool) => !known.includes(tool))).toEqual([]);
  });
});
