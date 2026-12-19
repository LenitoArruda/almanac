import { describe, expect, it } from "vitest";
import {
  DEFAULT_LIMITS,
  DEFAULT_MODEL,
  readLimits,
  readModel,
} from "./config.js";

describe("readLimits", () => {
  it("uses the defaults of the spec table", () => {
    expect(readLimits({})).toEqual(DEFAULT_LIMITS);
    expect(DEFAULT_LIMITS).toMatchObject({
      maxFiles: 10,
      maxLines: 500,
      maxOpenPrs: 3,
      maxContextChars: 60_000,
    });
  });

  it("reads positive integers and ignores anything else", () => {
    const limits = readLimits({
      ISSUE_AGENT_MAX_FILES: "4",
      ISSUE_AGENT_MAX_LINES: "0",
      ISSUE_AGENT_MAX_OPEN_PRS: "-2",
      ISSUE_AGENT_MAX_CONTEXT_CHARS: "lots",
    });
    expect(limits.maxFiles).toBe(4);
    expect(limits.maxLines).toBe(500);
    expect(limits.maxOpenPrs).toBe(3);
    expect(limits.maxContextChars).toBe(60_000);
  });
});

describe("readModel", () => {
  it("defaults and rejects names that are not plain model names", () => {
    expect(readModel({})).toBe(DEFAULT_MODEL);
    expect(readModel({ ISSUE_AGENT_MODEL: "gpt-4.1" })).toBe("gpt-4.1");
    expect(readModel({ ISSUE_AGENT_MODEL: "-m evil" })).toBe(DEFAULT_MODEL);
    expect(readModel({ ISSUE_AGENT_MODEL: "x; rm -rf /" })).toBe(DEFAULT_MODEL);
  });
});
