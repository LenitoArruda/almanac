/** Limits of one agent run (spec 021, section 4). Every value has a safe default. */
export interface Limits {
  maxFiles: number;
  maxLines: number;
  maxOpenPrs: number;
  maxContextChars: number;
  /** One CLI message is one argv element; Linux caps it at 128 KiB. */
  maxContextBytes: number;
  maxFileChars: number;
}

export interface IssueInfo {
  number: number;
  title: string;
  body: string;
  state: string;
  /** The issues API also returns pull requests; those are never processed. */
  isPullRequest: boolean;
  authorLogin: string;
  labels: string[];
}

export interface CollaboratorPermission {
  /** Legacy permission: admin, write, read or none. */
  permission: string;
  /** Role name: admin, maintain, write, triage, read or a custom role. */
  roleName: string;
}

export interface IssueComment {
  id: number;
  body: string;
  authorLogin: string;
  /** `Bot`, `User`, ... as reported by GitHub. */
  authorType: string;
  /** OWNER, MEMBER, COLLABORATOR, CONTRIBUTOR, NONE, ... */
  authorAssociation: string;
}

export interface OpenPullRequest {
  number: number;
  headRef: string;
  headRepo: string | null;
  baseRepo: string;
}

export type Origin =
  { kind: "human" } | { kind: "agent"; agentName: string; agentId: string };

/** A tracked file as listed by `git ls-files -s`. */
export interface TrackedFile {
  path: string;
  /** Git file mode, e.g. 100644 (regular), 100755 (executable), 120000 (symlink). */
  mode: string;
}

export type FileAction = "create" | "replace" | "delete";

export interface ProposedFile {
  path: string;
  action: FileAction;
  /** Full new content for `create` and `replace`. */
  content?: string;
}

export interface Proposal {
  decision: "implement";
  title: string;
  prSummary: string;
  files: ProposedFile[];
}

export interface Decline {
  decision: "decline";
  reason: string;
  questions: string[];
}

export interface Selection {
  decision: "continue";
  files: string[];
}

export interface ChangesetFile {
  path: string;
  action: FileAction;
  /** Mode in the base tree (replace/delete) or 100644 (create). */
  mode: string;
  content?: string;
  added: number;
  removed: number;
}

export interface Changeset {
  files: ChangesetFile[];
  totalChangedLines: number;
}

export type RejectionCode =
  | "forbidden_path"
  | "invalid_path"
  | "too_many_files"
  | "too_many_lines"
  | "file_too_large"
  | "secret_in_content"
  | "not_in_context"
  | "not_tracked"
  | "already_exists"
  | "special_file"
  | "empty_change"
  | "duplicate_path"
  | "invalid_content";

export interface Rejection {
  code: RejectionCode;
  path?: string;
  detail: string;
}

/** Codes written by `propose` when something failed (CA11); each maps to a fixed message. */
export type FailureCode =
  "model_call_failed" | "invalid_model_response" | "timeout" | "internal_error";

export type ProposalArtifact =
  | {
      outcome: "implement";
      baseSha: string;
      title: string;
      prSummary: string;
      files: ProposedFile[];
      readPaths: string[];
    }
  | { outcome: "decline"; reason: string; questions: string[] }
  | { outcome: "failed"; code: FailureCode };
