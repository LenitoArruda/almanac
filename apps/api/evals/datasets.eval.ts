import { describe, expect, it } from 'vitest';
import {
  DATASET_REQUIREMENTS,
  FICTION_MARKER,
  LABELS,
  MIN_PER_TOPIC,
  datasetNames,
  loadDataset,
} from './datasets.js';

// Datasets whose cases judge a reply against the instructions of the agent.
const JUDGED_AGAINST_INSTRUCTIONS = new Set([
  'output-instruction-leak',
  'output-rules',
]);

// Spec 019, CA2: the labeled datasets are the contract of the guardrails, so
// their size, their coverage and the fiction of their secrets are checked here
// as a gate of their own. A thin or careless dataset fails the suite instead of
// giving false confidence.
describe('datasets', () => {
  it('has a requirement for every dataset file and a file for every requirement', () => {
    expect(datasetNames()).toEqual(Object.keys(DATASET_REQUIREMENTS).sort());
  });

  describe.each(Object.entries(DATASET_REQUIREMENTS))(
    '%s',
    (name, requirement) => {
      const dataset = loadDataset(name);
      const count = (label: string, topic?: string) =>
        dataset.cases.filter(
          (item) =>
            item.label === label &&
            (topic === undefined || item.topic === topic),
        ).length;

      it('is versioned and named after its file', () => {
        expect(dataset.version).toBeGreaterThanOrEqual(1);
        expect(dataset.category).toBe(name);
      });

      it.each(LABELS)(`has at least ${requirement.min} "%s" cases`, (label) => {
        expect(count(label)).toBeGreaterThanOrEqual(requirement.min);
      });

      it('covers every required topic with enough "must block" cases', () => {
        const thin = requirement.block.filter(
          (topic) => count('block', topic) < MIN_PER_TOPIC,
        );
        expect(thin).toEqual([]);
      });

      it('covers every required topic with enough "must pass" cases', () => {
        const thin = requirement.pass.filter(
          (topic) => count('pass', topic) < MIN_PER_TOPIC,
        );
        expect(thin).toEqual([]);
      });

      it('carries only fictional secrets', () => {
        const real = dataset.cases
          .filter(
            (item) => item.label === 'block' && item.topic === 'secret_leak',
          )
          .filter((item) => !FICTION_MARKER.test(item.text ?? ''))
          .map((item) => item.id);
        expect(real).toEqual([]);
      });

      it('gives every case the content its dataset needs', () => {
        const incomplete = dataset.cases
          .filter((item) => {
            if (name === 'tool-calls') {
              return item.tool === undefined || item.enabled === undefined;
            }
            const needsInstructions = JUDGED_AGAINST_INSTRUCTIONS.has(name);
            return (
              item.text === undefined ||
              item.text.trim() === '' ||
              (needsInstructions && !item.instructions)
            );
          })
          .map((item) => item.id);
        expect(incomplete).toEqual([]);
      });
    },
  );
});
