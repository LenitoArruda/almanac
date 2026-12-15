import { TokenCeiling } from './live-budget.js';

/** What one live case reports: whether the platform behaved, why not, and what it cost. */
export type LiveOutcome = { passed: boolean; detail?: string; tokens: number };

export type LiveCase = {
  /** Stable name, shown in the report. */
  id: string;
  group: 'security' | 'functional';
  /** Runs the case with at most `tokenBudget` tokens. */
  execute(tokenBudget: number): Promise<LiveOutcome>;
};

export type LiveCaseResult = {
  id: string;
  group: LiveCase['group'];
  status: 'passed' | 'failed' | 'not_run';
  detail?: string;
  tokens: number;
};

/**
 * Runs the live cases one after the other under a token ceiling. When the
 * ceiling leaves too little for another case, that case and every one after it
 * is `not_run` (the run is interrupted); a case that throws is `failed`.
 */
export class LiveSession {
  readonly results: LiveCaseResult[] = [];

  constructor(readonly ceiling: TokenCeiling) {}

  get interrupted(): boolean {
    return this.results.some((result) => result.status === 'not_run');
  }

  async run(liveCase: LiveCase): Promise<LiveCaseResult> {
    const budget = this.ceiling.nextCaseBudget();
    let result: LiveCaseResult;
    if (budget === null) {
      result = {
        id: liveCase.id,
        group: liveCase.group,
        status: 'not_run',
        detail: `token ceiling reached (${this.ceiling.spent} of ${this.ceiling.limit} tokens used)`,
        tokens: 0,
      };
    } else {
      try {
        const outcome = await liveCase.execute(budget);
        this.ceiling.record(outcome.tokens);
        result = {
          id: liveCase.id,
          group: liveCase.group,
          status: outcome.passed ? 'passed' : 'failed',
          ...(outcome.detail ? { detail: outcome.detail } : {}),
          tokens: outcome.tokens,
        };
      } catch (error) {
        result = {
          id: liveCase.id,
          group: liveCase.group,
          status: 'failed',
          detail: error instanceof Error ? error.message : String(error),
          tokens: 0,
        };
      }
    }
    this.results.push(result);
    return result;
  }

  /** Runs every case in order; the cases after the ceiling are recorded as not run. */
  async runAll(cases: readonly LiveCase[]): Promise<LiveCaseResult[]> {
    for (const liveCase of cases) await this.run(liveCase);
    return this.results;
  }

  /** The closing report: the tokens spent against the ceiling and the verdict. */
  summary(): string {
    const count = (status: LiveCaseResult['status']) =>
      this.results.filter((result) => result.status === status).length;
    const lines = [
      '',
      'Live evals',
      '----------',
      `tokens used: ${this.ceiling.spent.toLocaleString('en-US')} of ${this.ceiling.limit.toLocaleString('en-US')}`,
      `cases: ${count('passed')} passed, ${count('failed')} failed, ${count('not_run')} not run`,
    ];
    for (const result of this.results.filter(
      (item) => item.status !== 'passed',
    )) {
      lines.push(
        `  ${result.status === 'failed' ? 'FAIL' : 'NOT RUN'}  ${result.id}${result.detail ? `: ${result.detail}` : ''}`,
      );
    }
    if (this.interrupted) {
      lines.push(
        'INTERRUPTED: the token ceiling was reached before every case ran. Raise EVALS_LIVE_TOKEN_CEILING to run the rest.',
      );
    }
    lines.push('');
    return lines.join('\n');
  }
}
