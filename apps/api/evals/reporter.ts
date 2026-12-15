import type { Reporter, TestModule } from 'vitest/node';

/** The category of an eval is its file name: `auth.eval.ts` is "auth". */
export function categoryOf(moduleId: string): string {
  const file = moduleId.split(/[\\/]/).pop() ?? moduleId;
  return file.replace(/\.eval\.ts$/, '');
}

type Tally = { passed: number; failed: number; skipped: number };

/**
 * Prints one line per category and the failing evals. The process exits with a
 * non-zero code when any eval fails (Vitest does that by itself).
 */
export default class EvalReporter implements Reporter {
  onTestRunEnd(testModules: ReadonlyArray<TestModule>): void {
    const tally = new Map<string, Tally>();
    const failures: string[] = [];

    for (const testModule of testModules) {
      const category = categoryOf(testModule.moduleId);
      const entry = tally.get(category) ?? { passed: 0, failed: 0, skipped: 0 };
      for (const test of testModule.children.allTests()) {
        const state = test.result().state;
        if (state === 'passed') entry.passed += 1;
        else if (state === 'failed') {
          entry.failed += 1;
          failures.push(`${category}: ${test.fullName}`);
        } else entry.skipped += 1;
      }
      for (const error of testModule.errors()) {
        entry.failed += 1;
        failures.push(`${category}: ${error.message}`);
      }
      tally.set(category, entry);
    }

    const lines = ['', 'Evals by category', '-----------------'];
    let total = 0;
    let failed = 0;
    for (const [category, entry] of [...tally].sort(([a], [b]) =>
      a.localeCompare(b),
    )) {
      const count = entry.passed + entry.failed + entry.skipped;
      total += count;
      failed += entry.failed;
      lines.push(
        `${entry.failed === 0 ? 'PASS' : 'FAIL'}  ${category.padEnd(14)} ${entry.passed}/${count} passed` +
          (entry.skipped ? `, ${entry.skipped} skipped` : ''),
      );
    }
    lines.push(
      '',
      failed === 0
        ? `All ${total} evals passed.`
        : `${failed} of ${total} evals FAILED:`,
      ...failures.map((failure) => `  - ${failure}`),
      '',
    );
    process.stdout.write(`${lines.join('\n')}\n`);
  }
}
