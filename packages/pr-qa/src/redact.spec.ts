import { describe, expect, it } from "vitest";
import {
  REDACTED,
  collectSecretValues,
  containsSecretShape,
  fenceBlock,
  neutralizeLog,
  neutralizeUntrusted,
  redactSecrets,
  truncateHead,
  truncateTail,
} from "./redact.js";
import {
  fakeAnthropicKey,
  fakeGithubToken,
  fakeStripeKey,
} from "./test-helpers.js";

describe("redactSecrets", () => {
  it("masks credential-shaped strings", () => {
    const text = `a ${fakeAnthropicKey()} b ${fakeGithubToken()} c ${fakeStripeKey()}`;
    const out = redactSecrets(text);
    expect(out).toBe(`a ${REDACTED} b ${REDACTED} c ${REDACTED}`);
  });

  it("masks the exact value of a known secret even without a known shape", () => {
    const value = "plain-secret-value-123";
    expect(redactSecrets(`token=${value};again ${value}`, [value])).toBe(
      `token=${REDACTED};again ${REDACTED}`,
    );
  });

  it("ignores short known values so common words are not erased", () => {
    expect(redactSecrets("a short abc value", ["abc"])).toBe(
      "a short abc value",
    );
  });

  it("masks a private key block", () => {
    const block = [
      "-----BEGIN",
      "PRIVATE KEY-----",
      "AAAA",
      "-----END",
      "PRIVATE KEY-----",
    ].join(" ");
    expect(redactSecrets(`x ${block} y`)).not.toContain("AAAA");
  });

  it("collects secret values by variable name", () => {
    const values = collectSecretValues({
      ANTHROPIC_API_KEY: "value-of-the-key",
      GITHUB_TOKEN: "value-of-token",
      PATH: "/usr/bin:/bin",
      SHORT_TOKEN: "abc",
    });
    expect(values).toEqual(["value-of-the-key", "value-of-token"]);
  });

  it("detects secret shapes repeatedly (no regex state leak)", () => {
    const text = fakeGithubToken();
    expect(containsSecretShape(text)).toBe(true);
    expect(containsSecretShape(text)).toBe(true);
    expect(containsSecretShape("nothing here")).toBe(false);
  });
});

describe("truncation and neutralization", () => {
  it("keeps the tail and the head", () => {
    expect(truncateTail("0123456789", 4)).toContain("6789");
    expect(truncateTail("0123456789", 4)).toContain("6 characters omitted");
    expect(truncateHead("0123456789", 4).startsWith("0123")).toBe(true);
    expect(truncateTail("abc", 10)).toBe("abc");
  });

  it("breaks mentions and HTML in inline text", () => {
    const out = neutralizeUntrusted("ping @someone <!-- almanac-pr-qa --> <b>");
    expect(out).not.toContain("@someone");
    expect(out).not.toContain("<!--");
    expect(out).not.toContain("<b>");
  });

  it("breaks an HTML comment inside a log", () => {
    expect(neutralizeLog("x <!-- marker -->")).not.toContain("<!--");
  });

  it("uses a fence longer than any backtick run", () => {
    const block = fenceBlock("a ```` b");
    expect(block.startsWith("`````text")).toBe(true);
    expect(block.endsWith("`````")).toBe(true);
  });
});
