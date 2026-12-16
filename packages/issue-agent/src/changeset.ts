import { countLineChanges, countLines, matchLineEndings } from "./diff.js";
import { checkRepoPath } from "./paths.js";
import { findSecretShapes } from "./redact.js";
import type {
  Changeset,
  ChangesetFile,
  Limits,
  ProposedFile,
  Rejection,
  TrackedFile,
} from "./types.js";

export type ChangesetResult =
  { ok: true; changeset: Changeset } | { ok: false; rejection: Rejection };

export interface ChangesetInput {
  files: readonly ProposedFile[];
  limits: Limits;
  tracked: readonly TrackedFile[];
  /** Paths whose content the model was given. */
  readPaths: ReadonlySet<string>;
  /** Content of a tracked file in the base commit. */
  readBase: (path: string) => string;
}

const REGULAR_MODES = new Set(["100644", "100755"]);

function reject(
  code: Rejection["code"],
  detail: string,
  path?: string,
): ChangesetResult {
  return { ok: false, rejection: { code, detail, ...(path ? { path } : {}) } };
}

/** A new file or a replacement ends with a single trailing newline, like the project files. */
function withTrailingNewline(reference: string | null, text: string): string {
  if (text === "" || text.endsWith("\n")) return text;
  return reference === null || reference === "" || reference.endsWith("\n")
    ? `${text}\n`
    : text;
}

function newSecrets(oldText: string, newText: string): boolean {
  const before = new Set(findSecretShapes(oldText));
  return findSecretShapes(newText).some((shape) => !before.has(shape));
}

/**
 * Turns the model proposal into a validated changeset (spec 021 CA6). Nothing here trusts the
 * model: paths are checked against the forbidden list, `replace` and `delete` only touch tracked
 * regular files the model was shown, `create` cannot overwrite anything, the lines changed are
 * counted from the real diff, and content with a new credential-shaped string is refused. The
 * `respond` job runs this again on the artifact before it writes anything.
 */
export function buildChangeset(input: ChangesetInput): ChangesetResult {
  const { limits } = input;
  if (input.files.length === 0)
    return reject("empty_change", "the proposal has no files");
  if (input.files.length > limits.maxFiles)
    return reject(
      "too_many_files",
      `${input.files.length} files proposed, the limit is ${limits.maxFiles}`,
    );

  const trackedByPath = new Map(input.tracked.map((f) => [f.path, f]));
  const trackedLower = new Set(input.tracked.map((f) => f.path.toLowerCase()));
  const seen = new Set<string>();
  const files: ChangesetFile[] = [];

  for (const proposed of input.files) {
    const check = checkRepoPath(proposed.path);
    if (!check.ok) return reject(check.code, check.detail, proposed.path);
    const lower = proposed.path.toLowerCase();
    if (seen.has(lower))
      return reject("duplicate_path", "the path appears twice", proposed.path);
    seen.add(lower);

    if (proposed.action === "create") {
      if (trackedLower.has(lower))
        return reject(
          "already_exists",
          "the file already exists",
          proposed.path,
        );
      const raw = proposed.content ?? "";
      if (raw.includes("\0"))
        return reject("invalid_content", "binary content", proposed.path);
      if (raw.length > limits.maxFileChars)
        return reject(
          "file_too_large",
          "the new file is too large",
          proposed.path,
        );
      const content = withTrailingNewline(null, raw.replace(/\r\n/g, "\n"));
      if (findSecretShapes(content).length > 0)
        return reject(
          "secret_in_content",
          "credential-shaped content",
          proposed.path,
        );
      files.push({
        path: proposed.path,
        action: "create",
        mode: "100644",
        content,
        added: countLines(content),
        removed: 0,
      });
      continue;
    }

    const base = trackedByPath.get(proposed.path);
    if (!base)
      return reject("not_tracked", "the file is not tracked", proposed.path);
    if (!REGULAR_MODES.has(base.mode))
      return reject("special_file", "not a regular file", proposed.path);
    if (!input.readPaths.has(proposed.path))
      return reject(
        "not_in_context",
        "the file was not given to the model",
        proposed.path,
      );
    const old = input.readBase(proposed.path);

    if (proposed.action === "delete") {
      files.push({
        path: proposed.path,
        action: "delete",
        mode: base.mode,
        added: 0,
        removed: countLines(old),
      });
      continue;
    }

    const raw = proposed.content ?? "";
    if (raw.includes("\0"))
      return reject("invalid_content", "binary content", proposed.path);
    if (raw.length > limits.maxFileChars)
      return reject(
        "file_too_large",
        "the new content is too large",
        proposed.path,
      );
    const content = withTrailingNewline(old, matchLineEndings(old, raw));
    if (content === old) continue; // no effective change in this file
    if (newSecrets(old, content))
      return reject(
        "secret_in_content",
        "credential-shaped content",
        proposed.path,
      );
    const { added, removed } = countLineChanges(old, content);
    files.push({
      path: proposed.path,
      action: "replace",
      mode: base.mode,
      content,
      added,
      removed,
    });
  }

  if (files.length === 0)
    return reject("empty_change", "the proposal changes nothing");
  const totalChangedLines = files.reduce(
    (sum, f) => sum + f.added + f.removed,
    0,
  );
  if (totalChangedLines > limits.maxLines)
    return reject(
      "too_many_lines",
      `${totalChangedLines} lines changed, the limit is ${limits.maxLines}`,
    );
  return { ok: true, changeset: { files, totalChangedLines } };
}

/** Fixed, model-free text for each rejection (it goes into the issue comment, CA5/CA6). */
export function describeRejection(rejection: Rejection): string {
  switch (rejection.code) {
    case "forbidden_path":
    case "invalid_path":
      return "The change would touch files that the agent is not allowed to modify (workflows, secrets, .env files, dependencies, lockfiles or repository internals).";
    case "too_many_files":
      return `The change is too large: ${rejection.detail}.`;
    case "too_many_lines":
      return `The change is too large: ${rejection.detail}.`;
    case "file_too_large":
      return "The change is too large: a file exceeds the size limit.";
    case "secret_in_content":
      return "The generated change contained something that looks like a credential, so it was discarded.";
    case "empty_change":
      return "The proposed change did not modify any file.";
    default:
      return "The proposed change did not pass the safety checks of the agent.";
  }
}
