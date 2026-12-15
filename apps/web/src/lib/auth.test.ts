import { describe, expect, it } from "vitest";
import { landingPath, loginSchema, readAuthState, signupSchema } from "./auth";

describe("credential schemas", () => {
  it("requires a valid email and a 12 to 128 character password to sign up", () => {
    const ok = { email: " ada@example.com ", password: "a".repeat(12) };
    expect(signupSchema.parse(ok).email).toBe("ada@example.com");
    expect(signupSchema.safeParse({ ...ok, email: "nope" }).success).toBe(
      false,
    );
    expect(
      signupSchema.safeParse({ ...ok, password: "a".repeat(11) }).success,
    ).toBe(false);
    expect(
      signupSchema.safeParse({ ...ok, password: "a".repeat(128) }).success,
    ).toBe(true);
    expect(
      signupSchema.safeParse({ ...ok, password: "a".repeat(129) }).success,
    ).toBe(false);
  });

  it("does not apply the password policy when signing in", () => {
    expect(
      loginSchema.safeParse({ email: "ada@example.com", password: "short" })
        .success,
    ).toBe(true);
    expect(
      loginSchema.safeParse({ email: "ada@example.com", password: "" }).success,
    ).toBe(false);
  });
});

describe("router state", () => {
  it("keeps only safe in-app targets", () => {
    expect(
      readAuthState({
        from: { pathname: "/agents/1", search: "?a=1", hash: "" },
      }).from,
    ).toEqual({ pathname: "/agents/1", search: "?a=1", hash: "" });
    expect(
      readAuthState({ from: { pathname: "//evil.test" } }).from,
    ).toBeUndefined();
    expect(
      readAuthState({ from: { pathname: "https://evil.test" } }).from,
    ).toBeUndefined();
    expect(
      readAuthState({ from: { pathname: "/login" } }).from,
    ).toBeUndefined();
    expect(readAuthState(null)).toEqual({});
    expect(readAuthState("x")).toEqual({});
  });

  it("falls back to /agents", () => {
    expect(landingPath(undefined)).toBe("/agents");
    expect(landingPath({ pathname: "/rag", search: "?q=1", hash: "#a" })).toBe(
      "/rag?q=1#a",
    );
  });
});
