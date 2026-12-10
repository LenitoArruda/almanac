import { describe, expect, it } from 'vitest';
import {
  buildMastraTools,
  isKnownToolId,
  listTools,
} from './tools.registry.js';

describe('tools registry', () => {
  it('lists every tool with its parameters', () => {
    const tools = listTools();
    expect(tools.map((t) => t.id)).toEqual([
      'get_temperature',
      'run_command',
      'web_search',
      'openai',
    ]);
    expect(tools[0]?.parameters.map((p) => [p.name, p.type])).toEqual([
      ['latitude', 'number'],
      ['longitude', 'number'],
    ]);
    expect(tools[0]?.parameters.every((p) => p.description.length > 0)).toBe(
      true,
    );
  });

  it('knows valid ids and builds only the enabled tools', () => {
    expect(isKnownToolId('get_temperature')).toBe(true);
    expect(isKnownToolId('nope')).toBe(false);
    expect(Object.keys(buildMastraTools([]))).toEqual([]);
    expect(Object.keys(buildMastraTools(['get_temperature', 'nope']))).toEqual([
      'get_temperature',
    ]);
  });
});
