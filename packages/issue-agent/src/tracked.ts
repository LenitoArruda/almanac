import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { isBinaryPath, isForbiddenOrInvalid } from "./paths.js";
import type { TrackedFile } from "./types.js";

const execFileAsync = promisify(execFile);

/** Parses the NUL-separated output of `git ls-files -s -z` (`<mode> <sha> <stage>\t<path>`). */
export function parseLsFiles(output: string): TrackedFile[] {
  const files: TrackedFile[] = [];
  for (const entry of output.split("\0")) {
    const match = /^(\d{6}) [0-9a-f]+ \d\t([\s\S]+)$/.exec(entry);
    if (match)
      files.push({ mode: match[1] as string, path: match[2] as string });
  }
  return files;
}

export async function listTrackedFiles(cwd: string): Promise<TrackedFile[]> {
  const { stdout } = await execFileAsync("git", ["ls-files", "-s", "-z"], {
    cwd,
    maxBuffer: 64 * 1024 * 1024,
  });
  return parseLsFiles(stdout);
}

/** What the model may be shown: regular text files that the agent is allowed to touch. */
export function candidatePaths(tracked: readonly TrackedFile[]): string[] {
  return tracked
    .filter(
      (file) =>
        (file.mode === "100644" || file.mode === "100755") &&
        !isForbiddenOrInvalid(file.path) &&
        !isBinaryPath(file.path),
    )
    .map((file) => file.path)
    .sort();
}
