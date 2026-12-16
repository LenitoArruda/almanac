import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildCliArgs, ReviewRunError, runOpenAiReview } from "./runner.js";

const messages = { system: "SYSTEM", user: ["first", "second"] };
const dir = mkdtempSync(join(tmpdir(), "pr-review-runner-"));

/** A stand-in for the `openai` executable: a Node script run with the same argv shape. */
function fake(name: string, source: string): string[] {
  const script = join(dir, name);
  writeFileSync(script, source, "utf8");
  return [process.execPath, script];
}

const base = { model: "gpt-4.1", messages, timeoutMs: 20_000, env: {} };

describe("buildCliArgs", () => {
  it("builds the chat.completions.create call, one -g per message, no -M and no -t", () => {
    expect(
      buildCliArgs({ command: ["openai"], model: "gpt-4.1", messages }),
    ).toEqual([
      "api",
      "chat.completions.create",
      "-m",
      "gpt-4.1",
      "-g",
      "system",
      "SYSTEM",
      "-g",
      "user",
      "first",
      "-g",
      "user",
      "second",
    ]);
  });

  it("puts global options before `api` and keeps the script argument of a wrapper command", () => {
    const args = buildCliArgs({
      command: ["node", "cli.js"],
      globalArgs: ["-b", "http://127.0.0.1:1/v1"],
      model: "m1",
      messages,
    });
    expect(args.slice(0, 4)).toEqual([
      "cli.js",
      "-b",
      "http://127.0.0.1:1/v1",
      "api",
    ]);
  });

  it.each(["--help", "-x", "a b", "m;rm -rf", ""])(
    "rejects the model name %j",
    (model) => {
      expect(() =>
        buildCliArgs({ command: ["openai"], model, messages }),
      ).toThrow(ReviewRunError);
    },
  );

  it("refuses a message that would not fit one argv string", () => {
    expect(() =>
      buildCliArgs({
        command: ["openai"],
        model: "m",
        messages: { system: "s", user: ["x".repeat(131_072)] },
      }),
    ).toThrow("too large");
  });
});

describe("runOpenAiReview (CA10, CA11)", () => {
  it("returns stdout and hands over the arguments intact, large message included", async () => {
    // Windows caps the whole command line at 32k characters; Linux (the runner) allows 128 KiB.
    const big = "é".repeat(process.platform === "win32" ? 8_000 : 50_000);
    const command = fake(
      "echo-args.mjs",
      `process.stdout.write(JSON.stringify(process.argv.slice(2)));`,
    );
    const out = await runOpenAiReview({
      ...base,
      command,
      messages: { system: "S", user: [big, "-- not an option"] },
    });
    const args = JSON.parse(out) as string[];
    expect(args.slice(0, 4)).toEqual([
      "api",
      "chat.completions.create",
      "-m",
      "gpt-4.1",
    ]);
    expect(args).toContain(big);
    expect(args).toContain("-- not an option");
  });

  it("passes the OpenAI key only through the environment and drops the GitHub token", async () => {
    const command = fake(
      "env.mjs",
      `process.stdout.write(JSON.stringify({
        argvLeak: process.argv.join(" ").includes("KEY-VALUE-1234"),
        key: process.env.OPENAI_API_KEY,
        token: process.env.GITHUB_TOKEN ?? null,
      }));`,
    );
    const out = await runOpenAiReview({
      ...base,
      command,
      env: {
        OPENAI_API_KEY: "KEY-VALUE-1234",
        GITHUB_TOKEN: "ghs_notforthechild",
      },
    });
    expect(JSON.parse(out)).toEqual({
      argvLeak: false,
      key: "KEY-VALUE-1234",
      token: null,
    });
  });

  it("fails with the exit code when the CLI fails", async () => {
    const command = fake(
      "fail.mjs",
      `console.error("API down"); process.exit(1);`,
    );
    await expect(runOpenAiReview({ ...base, command })).rejects.toThrow(
      /exited with code 1\. API down/,
    );
  });

  it("fails when the executable does not exist", async () => {
    await expect(
      runOpenAiReview({ ...base, command: [join(dir, "missing-openai")] }),
    ).rejects.toThrow(/Could not start/);
  });

  it("kills the process and fails on timeout", async () => {
    const command = fake("hang.mjs", `setInterval(() => {}, 1000);`);
    await expect(
      runOpenAiReview({ ...base, command, timeoutMs: 400 }),
    ).rejects.toThrow(/timed out/);
  });

  it("refuses an answer above the output limit", async () => {
    const command = fake("loud.mjs", `process.stdout.write("x".repeat(5000));`);
    await expect(
      runOpenAiReview({ ...base, command, maxOutputBytes: 100 }),
    ).rejects.toThrow(/too large/);
  });
});
