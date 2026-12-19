import { beforeEach, describe, expect, it } from "vitest";
import {
  clearHandoff,
  officeLink,
  peekHandoff,
  readOpenIn3d,
  stashHandoff,
  writeOpenIn3d,
} from "./open-in-3d";

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe("open in 3D preference", () => {
  it("starts off and remembers the choice", () => {
    expect(readOpenIn3d()).toBe(false);
    writeOpenIn3d(true);
    expect(readOpenIn3d()).toBe(true);
    writeOpenIn3d(false);
    expect(readOpenIn3d()).toBe(false);
  });
});

describe("hand-off", () => {
  it("never puts the prompt in the link", () => {
    expect(officeLink("abc")).toBe("/office?agent=abc");
  });

  it("is read for the right agent only and cleared once consumed", () => {
    expect(stashHandoff({ agentId: "a", input: "hi" })).toBe(true);
    expect(peekHandoff("b")).toBeNull();
    expect(peekHandoff("a")).toEqual({ agentId: "a", input: "hi" });
    expect(peekHandoff("a")).not.toBeNull();
    clearHandoff();
    expect(peekHandoff("a")).toBeNull();
  });

  it("ignores corrupt data", () => {
    sessionStorage.setItem("almanac.office.handoff", "{nope");
    expect(peekHandoff("a")).toBeNull();
  });
});
