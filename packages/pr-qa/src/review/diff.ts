export type DiffLineKind = "added" | "context";

const HUNK_HEADER = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/**
 * Lines of the NEW file that appear in a unified patch, with their kind. Only these can receive an
 * inline comment (spec 022 CA3): GitHub answers 422 to the whole review for any other line.
 */
export function parsePatchLines(patch: string): Map<number, DiffLineKind> {
  const lines = new Map<number, DiffLineKind>();
  let newLine = 0;
  let inHunk = false;
  for (const raw of patch.split("\n")) {
    const header = HUNK_HEADER.exec(raw);
    if (header) {
      newLine = Number(header[1]);
      inHunk = true;
      continue;
    }
    if (!inHunk || raw.startsWith("\\")) continue;
    if (raw.startsWith("+")) lines.set(newLine++, "added");
    else if (raw.startsWith("-")) continue;
    else lines.set(newLine++, "context");
  }
  return lines;
}

/**
 * Rewrites a patch so every line of the new file carries its number (`  42 | +code`), which is the
 * number the model must answer with. Deleted lines have no number. The text of the patch is
 * untrusted data and is kept as is.
 */
export function annotatePatch(patch: string): string {
  const out: string[] = [];
  let newLine = 0;
  let inHunk = false;
  for (const raw of patch.split("\n")) {
    const header = HUNK_HEADER.exec(raw);
    if (header) {
      newLine = Number(header[1]);
      inHunk = true;
      out.push(raw);
      continue;
    }
    if (!inHunk || raw.startsWith("\\")) {
      out.push(raw);
      continue;
    }
    if (raw.startsWith("-")) out.push(`      | ${raw}`);
    else out.push(`${String(newLine++).padStart(5)} | ${raw}`);
  }
  return out.join("\n");
}
