import type { Reporter, TestModule } from 'vitest/node';

/**
 * The category of an eval is its file name: `auth.eval.ts` is "auth",
 * `flow-runs.eval.ts` is "flow-runs".
 */
export function categoryOf(moduleId: string): string {
  const file = moduleId.split(/[\\/]/).pop() ?? moduleId;
  return file.replace(/\.(?:eval|live|fixture)\.ts$/, '');
}

export type Family = 'security' | 'functional';

/** `flow-*` categories are the functional flows; every other category is security. */
export function familyOf(category: string): Family {
  return category.startsWith('flow-') ? 'functional' : 'security';
}

export type EvalState = 'passed' | 'failed' | 'skipped';

/** What the reporter needs of a test file, as plain data (so the gate can be tested without Vitest). */
export type EvalModule = {
  id: string;
  tests: { name: string; state: EvalState }[];
  /** Errors that stopped the file before or between tests (import failure, unhandled error). */
  errors: string[];
};

export type CategorySummary = {
  category: string;
  family: Family;
  passed: number;
  failed: number;
  skipped: number;
  total: number;
  /** The evals that failed or did not run, by name. */
  problems: string[];
};

export type Summary = {
  categories: CategorySummary[];
  passed: number;
  failed: number;
  skipped: number;
  total: number;
  /** The gate: false when any eval failed, was skipped, or when nothing ran. */
  ok: boolean;
};

/**
 * Tallies the evals by category and decides the gate (spec 019, CA3). An eval
 * that was skipped counts against the gate: a case that does not run is a gap,
 * not a pass.
 */
export function summarize(modules: readonly EvalModule[]): Summary {
  const byCategory = new Map<string, CategorySummary>();
  for (const module of modules) {
    const category = categoryOf(module.id);
    const entry = byCategory.get(category) ?? {
      category,
      family: familyOf(category),
      passed: 0,
      failed: 0,
      skipped: 0,
      total: 0,
      problems: [],
    };
    for (const test of module.tests) {
      entry.total += 1;
      if (test.state === 'passed') entry.passed += 1;
      else if (test.state === 'failed') {
        entry.failed += 1;
        entry.problems.push(test.name);
      } else {
        entry.skipped += 1;
        entry.problems.push(`${test.name} (not run)`);
      }
    }
    for (const error of module.errors) {
      entry.total += 1;
      entry.failed += 1;
      entry.problems.push(error);
    }
    if (module.tests.length === 0 && module.errors.length === 0) {
      entry.total += 1;
      entry.failed += 1;
      entry.problems.push(`${category}: the file has no evals`);
    }
    byCategory.set(category, entry);
  }
  const categories = [...byCategory.values()].sort((a, b) =>
    a.category.localeCompare(b.category),
  );
  const sum = (key: 'passed' | 'failed' | 'skipped' | 'total') =>
    categories.reduce((total, entry) => total + entry[key], 0);
  const failed = sum('failed');
  const skipped = sum('skipped');
  const total = sum('total');
  return {
    categories,
    passed: sum('passed'),
    failed,
    skipped,
    total,
    ok: failed === 0 && skipped === 0 && total > 0,
  };
}

const HEADINGS: Record<Family, string> = {
  security: 'Security',
  functional: 'Functional',
};

/** The report: one line per category, the failing evals under it, and a verdict. */
export function renderSummary(summary: Summary): string {
  const lines = ['', 'Evals by category', '-----------------'];
  for (const family of ['security', 'functional'] as const) {
    const entries = summary.categories.filter(
      (entry) => entry.family === family,
    );
    if (entries.length === 0) continue;
    lines.push(HEADINGS[family]);
    for (const entry of entries) {
      const clean = entry.failed === 0 && entry.skipped === 0;
      lines.push(
        `  ${clean ? 'PASS' : 'FAIL'}  ${entry.category.padEnd(18)} ${entry.passed}/${entry.total} passed` +
          (entry.failed ? `, ${entry.failed} failed` : '') +
          (entry.skipped ? `, ${entry.skipped} not run` : ''),
      );
      for (const problem of entry.problems) lines.push(`        - ${problem}`);
    }
  }
  const count = (family: Family) =>
    summary.categories
      .filter((entry) => entry.family === family)
      .reduce((total, entry) => total + entry.total, 0);
  lines.push('');
  if (summary.total === 0) {
    lines.push('No evals ran: the gate fails.');
  } else if (summary.ok) {
    lines.push(
      `All ${summary.total} evals passed (${count('security')} security, ${count('functional')} functional).`,
    );
  } else {
    lines.push(
      `GATE FAILED: ${summary.failed} failed and ${summary.skipped} not run, out of ${summary.total} evals.`,
    );
  }
  lines.push('');
  return lines.join('\n');
}

function toEvalModule(testModule: TestModule): EvalModule {
  return {
    id: testModule.moduleId,
    tests: [...testModule.children.allTests()].map((test) => {
      const state = test.result().state;
      return {
        name: test.fullName,
        state:
          state === 'passed' || state === 'failed'
            ? state
            : ('skipped' as const),
      };
    }),
    errors: testModule.errors().map((error) => error.message),
  };
}

/**
 * Prints the report and sets a non-zero exit code when the gate fails. Vitest
 * already exits non-zero for failed tests; this adds the cases it lets pass
 * (skipped evals, an empty run).
 */
export default class EvalReporter implements Reporter {
  onTestRunEnd(testModules: ReadonlyArray<TestModule>): void {
    const summary = summarize(testModules.map(toEvalModule));
    process.stdout.write(`${renderSummary(summary)}\n`);
    if (!summary.ok) process.exitCode = 1;
  }
}
