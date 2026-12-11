import { describe, expect, it } from "vitest";
import {
  agentFormSchema,
  buildCreatePayload,
  buildUpdatePayload,
  emptyFormValues,
  fieldForApiPath,
  valuesFromAgent,
} from "./agent-form";
import { makeAgent } from "@/test/factories";

const base = { ...emptyFormValues, name: "A", instructions: "Do it" };
const settings = {
  model: "openai/gpt-4o-mini",
  temperature: 1,
  status: "draft",
};

describe("agentFormSchema", () => {
  it("requires name and instructions", () => {
    const result = agentFormSchema.safeParse(emptyFormValues);
    expect(result.success).toBe(false);
    const paths = result.error?.issues.map((i) => i.path[0]);
    expect(paths).toEqual(expect.arrayContaining(["name", "instructions"]));
  });

  it("validates model and temperature", () => {
    const paths = (v: object) =>
      agentFormSchema
        .safeParse({ ...base, ...v })
        .error?.issues.map((i) => i.path[0]);
    expect(paths({ model: " " })).toEqual(["model"]);
    for (const t of ["", "abc", "-0.1", "2.1"])
      expect(paths({ temperature: t })).toEqual(["temperature"]);
    for (const t of ["0", "1", "2", "0.7"])
      expect(paths({ temperature: t })).toBeUndefined();
  });

  it("enforces size limits", () => {
    const result = agentFormSchema.safeParse({
      ...base,
      name: "x".repeat(121),
      description: "x".repeat(2001),
      instructions: "x".repeat(20001),
    });
    expect(result.error?.issues).toHaveLength(3);
  });

  it("requires a 5 or 6 field cron expression only when cron is enabled", () => {
    expect(
      agentFormSchema.safeParse({ ...base, cronExpression: "x" }).success,
    ).toBe(true);
    for (const bad of ["", "* * * *", "* * * * * * *"]) {
      const result = agentFormSchema.safeParse({
        ...base,
        cronEnabled: true,
        cronExpression: bad,
      });
      expect(result.error?.issues[0]?.path).toEqual(["cronExpression"]);
    }
    for (const good of ["* * * * *", "0 */5 * * * *"]) {
      expect(
        agentFormSchema.safeParse({
          ...base,
          cronEnabled: true,
          cronExpression: good,
        }).success,
      ).toBe(true);
    }
  });
});

describe("buildCreatePayload", () => {
  it("omits an empty description and an absent trigger", () => {
    expect(
      buildCreatePayload({ ...base, name: "  A  ", description: "  " }),
    ).toEqual({
      name: "A",
      instructions: "Do it",
      ...settings,
    });
  });

  it("includes enabled trigger blocks only", () => {
    expect(
      buildCreatePayload({
        ...base,
        description: "d",
        webhookEnabled: true,
        cronEnabled: true,
        cronExpression: " 0 9 * * * ",
      }),
    ).toEqual({
      name: "A",
      instructions: "Do it",
      ...settings,
      description: "d",
      trigger: {
        webhook: { enabled: true },
        cron: { enabled: true, expression: "0 9 * * *" },
      },
    });
  });
});

describe("buildUpdatePayload", () => {
  const agent = makeAgent({
    name: "Alpha",
    description: "desc",
    trigger: {
      webhook: { enabled: true, token: "t" },
      cron: { enabled: true, expression: "0 9 * * *" },
    },
  });
  const initial = valuesFromAgent(agent);

  it("returns null when nothing changed (including whitespace-only edits)", () => {
    expect(
      buildUpdatePayload(initial, { ...initial, name: " Alpha " }),
    ).toBeNull();
    const noDescription = valuesFromAgent(makeAgent({ description: null }));
    expect(buildUpdatePayload(noDescription, { ...noDescription })).toBeNull();
  });

  it("sends only the changed top-level field and keeps the trigger untouched", () => {
    expect(
      buildUpdatePayload(initial, { ...initial, description: "new" }),
    ).toEqual({
      description: "new",
    });
  });

  it("sends null when the description is cleared", () => {
    expect(
      buildUpdatePayload(initial, { ...initial, description: "" }),
    ).toEqual({
      description: null,
    });
  });

  it("sends the complete desired trigger when any trigger control changes", () => {
    expect(
      buildUpdatePayload(initial, { ...initial, webhookEnabled: false }),
    ).toEqual({
      trigger: { cron: { enabled: true, expression: "0 9 * * *" } },
    });
    expect(
      buildUpdatePayload(initial, { ...initial, cronExpression: "0 10 * * *" }),
    ).toEqual({
      trigger: {
        webhook: { enabled: true },
        cron: { enabled: true, expression: "0 10 * * *" },
      },
    });
  });

  it("sends model settings and status only when they change", () => {
    expect(
      buildUpdatePayload(initial, { ...initial, model: " gpt-x " }),
    ).toEqual({ model: "gpt-x" });
    expect(
      buildUpdatePayload(initial, { ...initial, temperature: "0.5" }),
    ).toEqual({ temperature: 0.5 });
    expect(
      buildUpdatePayload(initial, { ...initial, temperature: "1.0" }),
    ).toBeNull();
    expect(
      buildUpdatePayload(initial, { ...initial, status: "active" }),
    ).toEqual({ status: "active" });
  });

  it("includes the schedule prompt and detects changes to it", () => {
    expect(
      buildUpdatePayload(initial, {
        ...initial,
        cronPrompt: " What is the weather? ",
      }),
    ).toEqual({
      trigger: {
        webhook: { enabled: true },
        cron: {
          enabled: true,
          expression: "0 9 * * *",
          prompt: "What is the weather?",
        },
      },
    });
    expect(
      buildCreatePayload({
        ...base,
        cronEnabled: true,
        cronExpression: "* * * * *",
        cronPrompt: "Hi",
      }).trigger,
    ).toEqual({
      cron: { enabled: true, expression: "* * * * *", prompt: "Hi" },
    });
  });

  it("sends trigger: null when every trigger is disabled", () => {
    expect(
      buildUpdatePayload(initial, {
        ...initial,
        webhookEnabled: false,
        cronEnabled: false,
      }),
    ).toEqual({ trigger: null });
  });

  it("can add a trigger to an agent that had none", () => {
    const none = valuesFromAgent(makeAgent());
    expect(buildUpdatePayload(none, { ...none, webhookEnabled: true })).toEqual(
      {
        trigger: { webhook: { enabled: true } },
      },
    );
  });
});

describe("fieldForApiPath", () => {
  it("maps API paths to form fields", () => {
    expect(fieldForApiPath("name")).toBe("name");
    expect(fieldForApiPath("trigger.cron.expression")).toBe("cronExpression");
    expect(fieldForApiPath("trigger")).toBe("trigger");
    expect(fieldForApiPath("other")).toBeNull();
  });
});

describe("agent trigger (spec 005)", () => {
  const target = "22222222-2222-4222-8222-222222222222";

  it("requires a target agent only when the trigger is enabled", () => {
    expect(agentFormSchema.safeParse(base).success).toBe(true);
    const result = agentFormSchema.safeParse({
      ...base,
      agentTriggerEnabled: true,
    });
    expect(result.error?.issues[0]?.path).toEqual(["agentTargetId"]);
    expect(
      agentFormSchema.safeParse({
        ...base,
        agentTriggerEnabled: true,
        agentTargetId: target,
      }).success,
    ).toBe(true);
  });

  it("builds the trigger payload and detects changes", () => {
    const withAgent = {
      ...base,
      agentTriggerEnabled: true,
      agentTargetId: target,
    };
    expect(buildCreatePayload(withAgent).trigger).toEqual({
      agent: { enabled: true, agentId: target },
    });
    const other = {
      ...withAgent,
      agentTargetId: "33333333-3333-4333-8333-333333333333",
    };
    expect(buildUpdatePayload(withAgent, other)?.trigger).toEqual({
      agent: { enabled: true, agentId: other.agentTargetId },
    });
    expect(buildUpdatePayload(withAgent, withAgent)).toBeNull();
  });

  it("prefills from the agent and maps API paths", () => {
    const agent = makeAgent({
      trigger: { agent: { enabled: true, agentId: target } },
    });
    expect(valuesFromAgent(agent)).toMatchObject({
      agentTriggerEnabled: true,
      agentTargetId: target,
    });
    expect(fieldForApiPath("trigger.agent.agentId")).toBe("agentTargetId");
  });
});

describe("execution mode (spec 010)", () => {
  it("omits the mode for single shot and sends it for loop", () => {
    expect(buildCreatePayload(base)).not.toHaveProperty("executionMode");
    expect(
      buildCreatePayload({
        ...base,
        executionMode: "loop",
        maxIterations: "3",
      }),
    ).toMatchObject({ executionMode: "loop", maxIterations: 3 });
  });

  it("validates max iterations only in loop mode", () => {
    const check = (
      maxIterations: string,
      executionMode: "loop" | "single_shot",
    ) =>
      agentFormSchema.safeParse({ ...base, executionMode, maxIterations })
        .success;
    expect(check("abc", "single_shot")).toBe(true);
    for (const bad of ["", "0", "11", "2.5", "x"])
      expect(check(bad, "loop")).toBe(false);
    for (const good of ["1", "5", "10"]) expect(check(good, "loop")).toBe(true);
  });

  it("patches only the mode and limit that changed", () => {
    const initial = {
      ...base,
      executionMode: "loop" as const,
      maxIterations: "5",
    };
    expect(
      buildUpdatePayload(initial, { ...initial, maxIterations: "8" }),
    ).toEqual({
      maxIterations: 8,
    });
    expect(
      buildUpdatePayload(initial, { ...initial, executionMode: "single_shot" }),
    ).toEqual({ executionMode: "single_shot" });
    expect(buildUpdatePayload(initial, initial)).toBeNull();
  });
});
