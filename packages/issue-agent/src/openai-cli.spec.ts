import { describe, expect, it } from "vitest";
import {
  ModelCallError,
  buildCliArgs,
  callModel,
  cliEnvironment,
  type RunProcess,
} from "./openai-cli.js";
import { fakeGithubToken, fakeOpenAiKey } from "./test-helpers.js";

describe("buildCliArgs", () => {
  it("uses -g ROLE CONTENT pairs and never -M or -t", () => {
    const args = buildCliArgs("gpt-4o-mini", "SYSTEM", "USER");
    expect(args).toEqual([
      "api",
      "chat.completions.create",
      "-m",
      "gpt-4o-mini",
      "-g",
      "system",
      "SYSTEM",
      "-g",
      "user",
      "USER",
    ]);
    expect(args).not.toContain("-M");
    expect(args).not.toContain("-t");
  });

  it("passes the issue text as one element, untouched", () => {
    const hostile = '"; rm -rf / #\n$(whoami) `id`';
    expect(buildCliArgs("m", "s", hostile)[9]).toBe(hostile);
  });
});

describe("cliEnvironment", () => {
  it("passes the key and the basics, never a GitHub token", () => {
    const env = cliEnvironment({
      OPENAI_API_KEY: fakeOpenAiKey(),
      GITHUB_TOKEN: fakeGithubToken(),
      AGENT_TOKEN: "x",
      PATH: "/usr/bin",
    });
    expect(Object.keys(env).sort()).toEqual([
      "OPENAI_API_KEY",
      "PATH",
      "PYTHONIOENCODING",
    ]);
  });
});

describe("callModel", () => {
  const base = {
    model: "m",
    system: "s",
    user: "u",
    env: { OPENAI_API_KEY: "k".repeat(12) },
  };

  it("returns the text printed by the CLI", async () => {
    const run: RunProcess = async (command, args) => {
      expect(command).toBe("openai");
      expect(args.slice(0, 2)).toEqual(["api", "chat.completions.create"]);
      return { exitCode: 0, stdout: '{"ok":true}\n', timedOut: false };
    };
    expect(await callModel({ ...base, run })).toBe('{"ok":true}\n');
  });

  it.each([
    ["timeout", { exitCode: null, stdout: "", timedOut: true }],
    [
      "model_call_failed",
      { exitCode: 1, stdout: "Traceback (secret detail)", timedOut: false },
    ],
    ["model_call_failed", { exitCode: 0, stdout: "  \n", timedOut: false }],
  ])(
    "fails with the code %s and no CLI output in the message",
    async (code, result) => {
      const run: RunProcess = async () => result;
      const error = await callModel({ ...base, run }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ModelCallError);
      expect((error as ModelCallError).code).toBe(code);
      expect((error as ModelCallError).message).not.toContain("Traceback");
    },
  );

  it("maps a missing binary to a model call failure", async () => {
    const run: RunProcess = async () => {
      throw new Error("spawn openai ENOENT");
    };
    const error = await callModel({ ...base, run }).catch((e: unknown) => e);
    expect((error as ModelCallError).code).toBe("model_call_failed");
  });
});
