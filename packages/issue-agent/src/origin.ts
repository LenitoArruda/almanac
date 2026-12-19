import { DEFAULT_ORIGIN_LABEL } from "./constants.js";
import type { IssueInfo, Origin } from "./types.js";

/** Footer written by the `github.create_issue` tool of spec 020. */
const FOOTER =
  /^Created by agent "([^"\n]{1,100})" \(([A-Za-z0-9_-]{1,64})\) with the Almanac github\.create_issue tool\.\s*$/m;

/**
 * Spec 021 CA12: issues created by an agent of the platform carry the origin label and a footer.
 * The origin is informational only (it goes into the comment and the PR); it grants nothing, and
 * the same eligibility rules apply to every issue.
 */
export function detectOrigin(
  issue: Pick<IssueInfo, "body" | "labels">,
  originLabel: string = DEFAULT_ORIGIN_LABEL,
): Origin {
  const footer = FOOTER.exec(issue.body);
  const labeled = issue.labels.some(
    (label) => label.toLowerCase() === originLabel.toLowerCase(),
  );
  if (footer)
    return {
      kind: "agent",
      agentName: footer[1] as string,
      agentId: footer[2] as string,
    };
  if (labeled)
    return { kind: "agent", agentName: "unknown", agentId: "unknown" };
  return { kind: "human" };
}
