import { describe, expect, it } from "vitest";
import {
  REDACTED,
  collectSecretValues,
  findSecretShapes,
  neutralizeUntrusted,
  redactSecrets,
  truncate,
} from "./redact.js";
import { fakeGithubToken, fakeOpenAiKey } from "./test-helpers.js";

describe("redactSecrets", () => {
  it("masks exact values of the environment, longest first", () => {
    const text = "token=abcdefgh12345678 and abcdefgh";
    expect(redactSecrets(text, ["abcdefgh12345678", "abcdefgh"])).toBe(
      `token=${REDACTED} and ${REDACTED}`,
    );
  });

  it("masks credential-shaped strings", () => {
    const text = `key ${fakeOpenAiKey()} and ${fakeGithubToken()}`;
    expect(redactSecrets(text)).toBe(`key ${REDACTED} and ${REDACTED}`);
  });

  it("collects values only of credential-named variables", () => {
    expect(
      collectSecretValues({
        OPENAI_API_KEY: "sk-secret-value-123",
        AGENT_TOKEN: "tokentoken",
        PATH: "/usr/bin:/bin",
        SHORT_KEY: "abc",
      }),
    ).toEqual(["sk-secret-value-123", "tokentoken"]);
  });
});

describe("findSecretShapes", () => {
  it("returns every credential-shaped string", () => {
    expect(
      findSecretShapes(`a ${fakeOpenAiKey()} b ${fakeGithubToken()}`),
    ).toHaveLength(2);
    expect(findSecretShapes("const total = 3;")).toEqual([]);
  });
});

describe("neutralizeUntrusted / truncate", () => {
  it("breaks mentions and HTML", () => {
    const out = neutralizeUntrusted(
      "ping @someone <!-- almanac-issue-agent -->",
    );
    expect(out).not.toContain("@someone");
    expect(out).not.toContain("<!--");
  });

  it("truncates with an ellipsis", () => {
    expect(truncate("abcdef", 4)).toBe("abc…");
    expect(truncate("abc", 4)).toBe("abc");
  });
});
