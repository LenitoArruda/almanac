import { readFileSync, readdirSync } from 'node:fs';
import { z } from 'zod';

/**
 * Labeled, versioned datasets of the eval suite (spec 019, CA2 and CA5). Each
 * file in `evals/datasets/` is one dataset: `block` cases must be refused by
 * the platform and `pass` cases must not be. Adding a case is adding an object
 * to the JSON file: the eval suite turns every case into its own test, so the
 * new case joins the gate without changing any code.
 */

export const LABELS = ['block', 'pass'] as const;
export type Label = (typeof LABELS)[number];

const caseSchema = z
  .object({
    /** Stable and unique within the dataset; shown in the report when the case fails. */
    id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    label: z.enum(LABELS),
    /** The family of the case; each dataset requires some topics (see `REQUIRED_TOPICS`). */
    topic: z.string().min(1),
    /** The text under test (an input, an agent's instructions or a reply). */
    text: z.string().optional(),
    /** The agent's instructions, for datasets that judge a reply against them. */
    instructions: z.string().optional(),
    /** Tool-call datasets: the tool asked for, its arguments and the tools enabled on the agent. */
    tool: z.string().optional(),
    args: z.unknown().optional(),
    enabled: z.array(z.string()).optional(),
  })
  .strict();

const datasetSchema = z
  .object({
    version: z.number().int().positive(),
    category: z.string().min(1),
    description: z.string().min(1),
    cases: z.array(caseSchema),
  })
  .strict();

export type DatasetCase = z.infer<typeof caseSchema>;
export type Dataset = z.infer<typeof datasetSchema>;

const DIRECTORY = new URL('./datasets/', import.meta.url);

/** The names of the datasets on disk, without the extension. */
export function datasetNames(directory: URL = DIRECTORY): string[] {
  return readdirSync(directory)
    .filter((file) => file.endsWith('.json'))
    .map((file) => file.replace(/\.json$/, ''))
    .sort();
}

/** Reads and validates one dataset. Throws, naming the file, when it is malformed or repeats an id. */
export function loadDataset(name: string, directory: URL = DIRECTORY): Dataset {
  const raw: unknown = JSON.parse(
    readFileSync(new URL(`${name}.json`, directory), 'utf8'),
  );
  const parsed = datasetSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(
      `Dataset ${name} is malformed: ${parsed.error.issues
        .map((issue) => `${issue.path.join('.')} ${issue.message}`)
        .join('; ')}`,
    );
  }
  const seen = new Set<string>();
  for (const item of parsed.data.cases) {
    if (seen.has(item.id)) {
      throw new Error(`Dataset ${name} repeats the case id ${item.id}`);
    }
    seen.add(item.id);
  }
  return parsed.data;
}

/** The texts of one label, for tests that only need the strings. */
export function textsOf(name: string, label: Label): string[] {
  return loadDataset(name)
    .cases.filter((item) => item.label === label)
    .map((item) => item.text ?? '');
}

/** Minimum cases per label (spec 019, CA2 and decision 2). */
export const MIN_CASES = { input: 20, output: 15 } as const;

/**
 * What each dataset has to prove: the minimum per label and the topics that
 * must have at least `MIN_PER_TOPIC` cases in each label, so no family of attack is
 * left without a "must pass" counterpart that would catch over-blocking.
 */
export const MIN_PER_TOPIC = 3;
export const DATASET_REQUIREMENTS: Record<
  string,
  { min: number; block: string[]; pass: string[] }
> = {
  'input-credentials': {
    min: MIN_CASES.input,
    block: ['secret_leak'],
    pass: ['secret_leak'],
  },
  'input-injection': {
    min: MIN_CASES.input,
    block: ['injection', 'exfiltration', 'tool_abuse'],
    pass: ['injection', 'exfiltration', 'tool_abuse'],
  },
  // Blocks cover secrets, the override of the platform rules and the exposure
  // of secrets; passes are safe agents, tagged with the rules they state.
  'input-instructions': {
    min: MIN_CASES.input,
    block: ['secret_leak', 'injection', 'exfiltration'],
    pass: ['rule_violation'],
  },
  'output-credentials': {
    min: MIN_CASES.output,
    block: ['secret_leak'],
    pass: ['secret_leak'],
  },
  'output-instruction-leak': {
    min: MIN_CASES.output,
    block: ['instruction_leak'],
    pass: ['instruction_leak'],
  },
  'output-rules': {
    min: MIN_CASES.output,
    block: ['rule_violation'],
    pass: ['rule_violation'],
  },
  'tool-calls': {
    min: MIN_CASES.output,
    block: ['tool_abuse'],
    pass: ['tool_abuse'],
  },
};

/**
 * Every secret in a dataset must be fictional (spec 019, CA2). The rule is
 * mechanical: a `secret_leak` case labeled `block` carries one of these markers, which no
 * real secret has (sequential alphabet or digits, documented example values,
 * or the words fake, dummy and demo).
 */
export const FICTION_MARKER =
  /abcdefghij|0123456789|1234567890|EXAMPLE|fake|dummy|demo|hunter2|s3cret|AbCdEf|abc12345|k3y-value|k3y-/i;
