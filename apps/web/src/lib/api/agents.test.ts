import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { server, API } from "@/test/server";
import { makeAgent } from "@/test/factories";
import { ApiError } from "./client";
import {
  createAgent,
  deleteAgent,
  getAgent,
  listAgents,
  sendWebhookTest,
  updateAgent,
} from "./agents";
import { ConfigError, getApiUrl } from "@/lib/env";

describe("agents API client", () => {
  it("lists and gets agents (200)", async () => {
    const agent = makeAgent();
    server.use(
      http.get(`${API}/agents`, () => HttpResponse.json([agent])),
      http.get(`${API}/agents/${agent.id}`, () => HttpResponse.json(agent)),
    );
    expect(await listAgents()).toEqual([agent]);
    expect(await getAgent(agent.id)).toEqual(agent);
  });

  it("creates (201) and sends the JSON body", async () => {
    const agent = makeAgent();
    let received: unknown;
    server.use(
      http.post(`${API}/agents`, async ({ request }) => {
        received = await request.json();
        return HttpResponse.json(agent, { status: 201 });
      }),
    );
    expect(await createAgent({ name: "A", instructions: "I" })).toEqual(agent);
    expect(received).toEqual({ name: "A", instructions: "I" });
  });

  it("updates with PATCH and deletes with 204", async () => {
    const agent = makeAgent();
    let body: unknown;
    server.use(
      http.patch(`${API}/agents/${agent.id}`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(agent);
      }),
      http.delete(
        `${API}/agents/${agent.id}`,
        () => new HttpResponse(null, { status: 204 }),
      ),
    );
    await updateAgent(agent.id, { trigger: null });
    expect(body).toEqual({ trigger: null });
    await expect(deleteAgent(agent.id)).resolves.toBeUndefined();
  });

  it("normalizes 400 validation errors into field errors", async () => {
    server.use(
      http.post(`${API}/agents`, () =>
        HttpResponse.json(
          {
            message: "Invalid agent payload",
            errors: [{ path: "trigger.cron.expression", message: "bad cron" }],
          },
          { status: 400 },
        ),
      ),
    );
    const error = await createAgent({ name: "A", instructions: "I" }).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(400);
    expect((error as ApiError).fieldErrors).toEqual({
      "trigger.cron.expression": "bad cron",
    });
  });

  it("normalizes 404 and 409", async () => {
    server.use(
      http.get(`${API}/agents/x`, () =>
        HttpResponse.json({ message: "Agent not found" }, { status: 404 }),
      ),
      http.post(`${API}/agents`, () =>
        HttpResponse.json(
          { message: "Agent name already exists" },
          { status: 409 },
        ),
      ),
    );
    await expect(getAgent("x")).rejects.toMatchObject({ status: 404 });
    await expect(
      createAgent({ name: "A", instructions: "I" }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it("turns a network failure into a friendly error without the URL", async () => {
    server.use(http.get(`${API}/agents`, () => HttpResponse.error()));
    const error = (await listAgents().catch((e: unknown) => e)) as ApiError;
    expect(error.kind).toBe("network");
    expect(error.message).not.toContain("api.test");
  });

  it("webhook test returns 202 ack and never leaks the token in errors", async () => {
    const token = "secret-token-123";
    server.use(
      http.post(`${API}/webhooks/agents/${token}`, () =>
        HttpResponse.json({ accepted: true, agentId: "a" }, { status: 202 }),
      ),
      http.post(`${API}/webhooks/agents/gone-token`, () =>
        HttpResponse.json({ message: "Webhook not found" }, { status: 404 }),
      ),
    );
    expect(await sendWebhookTest(token, { a: 1 })).toEqual({
      accepted: true,
      agentId: "a",
    });
    const error = (await sendWebhookTest("gone-token", {}).catch(
      (e: unknown) => e,
    )) as ApiError;
    expect(error.status).toBe(404);
    expect(error.message).not.toContain("gone-token");
  });
});

describe("getApiUrl", () => {
  it("uses VITE_API_URL without trailing slash", () => {
    vi.stubEnv("VITE_API_URL", "http://x.test/");
    expect(getApiUrl()).toBe("http://x.test");
    vi.unstubAllEnvs();
  });

  it("fails explicitly when VITE_API_URL is missing", () => {
    vi.stubEnv("VITE_API_URL", "");
    expect(() => getApiUrl()).toThrow(ConfigError);
    vi.unstubAllEnvs();
  });
});
