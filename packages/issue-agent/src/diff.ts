export interface LineChanges {
  added: number;
  removed: number;
}

function toLines(text: string): string[] {
  if (text === "") return [];
  const normalized = text.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/** Above this product of line counts the exact diff is skipped and the upper bound is used. */
const MAX_DP_CELLS = 16_000_000;

/**
 * Counts the lines added and removed between two texts (line endings ignored). Common leading and
 * trailing lines are trimmed, then a longest-common-subsequence diff runs on what is left. When the
 * middle is too large the count is the upper bound (all old lines removed, all new lines added),
 * which can only make a limit stricter.
 */
export function countLineChanges(
  oldText: string,
  newText: string,
): LineChanges {
  const a = toLines(oldText);
  const b = toLines(newText);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  if (midA.length === 0 || midB.length === 0)
    return { added: midB.length, removed: midA.length };
  if (midA.length * midB.length > MAX_DP_CELLS)
    return { added: midB.length, removed: midA.length };

  // Rolling-row LCS length.
  let previous = new Array<number>(midB.length + 1).fill(0);
  for (let i = 1; i <= midA.length; i++) {
    const current = new Array<number>(midB.length + 1).fill(0);
    for (let j = 1; j <= midB.length; j++) {
      current[j] =
        midA[i - 1] === midB[j - 1]
          ? (previous[j - 1] as number) + 1
          : Math.max(previous[j] as number, current[j - 1] as number);
    }
    previous = current;
  }
  const common = previous[midB.length] as number;
  return { added: midB.length - common, removed: midA.length - common };
}

/** Lines of a whole file (creation counts them as added, deletion as removed). */
export function countLines(text: string): number {
  return toLines(text).length;
}

/** Converts `text` to the line-ending style of `reference` (CRLF stays CRLF). */
export function matchLineEndings(reference: string, text: string): string {
  const referenceUsesCrlf = reference.includes("\r\n");
  const normalized = text.replace(/\r\n/g, "\n");
  return referenceUsesCrlf ? normalized.replace(/\n/g, "\r\n") : normalized;
}
