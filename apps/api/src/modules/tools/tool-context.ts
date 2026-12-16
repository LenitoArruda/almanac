import type { TokenMeterPort } from '../agents/run-meter.js';
import type { IssueQuota } from './github-issue.tool.js';

/** Memory operations available to the tools of one run (spec 012). */
export type RunMemory = {
  /** Long-term: upserts a fact for the run's agent. */
  save(key: string, value: string): Promise<{ key: string; replaced: boolean }>;
  /** Long-term: deletes a fact; a missing key is not an error. */
  forget(key: string): Promise<{ key: string; deleted: boolean }>;
  /** Long-term: looks a fact up by exact key. */
  recall(
    key: string,
  ): Promise<
    { key: string; found: true; value: string } | { key: string; found: false }
  >;
  /** Short-term: writes a scratchpad note that lives only in this run. */
  saveNote(key: string, value: string): { key: string; replaced: boolean };
};

/** RAG operations available to the tools of one run (spec 013). */
export type RunRag = {
  search(
    query: string,
    topK?: number,
  ): Promise<
    { score: number; sourceId: string; title: string; text: string }[]
  >;
  listSources(): Promise<
    { id: string; title: string; kind: 'text' | 'file'; chunkCount: number }[]
  >;
};

/** What the platform hands to tools that need to know who is calling. */
export type ToolContext = {
  agentId: string;
  /** Display name of the agent, written in the footer of the issues it creates (spec 020). */
  agentName?: string;
  /** Issues this run created so far: the per-run limit of `github.create_issue` (spec 020, CA6). One object per run. */
  issueQuota?: IssueQuota;
  memory: RunMemory;
  /** Present when the RAG module is wired in. */
  rag?: RunRag;
  /** Token budget of the run: tools that call a model check and record it (spec 017, CA3). */
  tokens?: TokenMeterPort;
  /** Aborted when the run reaches its time limit; tools must stop what they are doing (spec 017, CA6). */
  signal?: AbortSignal;
  /** Output tokens allowed in one generation, also for tools that call a model. */
  maxOutputTokens?: number;
};
