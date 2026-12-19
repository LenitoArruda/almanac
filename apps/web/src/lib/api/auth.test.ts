import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { API, server, TEST_USER } from "@/test/server";
import { makeAgent } from "@/test/factories";
import { ApiError, setUnauthorizedHandler } from "./client";
import { getSession, login, logout, signup } from "./auth";
import { listAgents, sendWebhookTest } from "./agents";
import { uploadRagFile } from "./rag";

const credentials = {
  email: "ada@example.com",
  password: "correct horse battery",
};

describe("auth API client", () => {
  afterEach(() => setUnauthorizedHandler(null));

  it("reads the session, signs up, logs in and logs out", async () => {
    let signupBody: unknown;
    let loginBody: unknown;
    server.use(
      http.post(`${API}/auth/signup`, async ({ request }) => {
        signupBody = await request.json();
        return HttpResponse.json(TEST_USER, { status: 201 });
      }),
      http.post(`${API}/auth/login`, async ({ request }) => {
        loginBody = await request.json();
        return HttpResponse.json(TEST_USER);
      }),
      http.post(
        `${API}/auth/logout`,
        () => new HttpResponse(null, { status: 204 }),
      ),
    );
    expect(await getSession()).toEqual(TEST_USER);
    expect(await signup(credentials)).toEqual(TEST_USER);
    expect(signupBody).toEqual(credentials);
    expect(await login(credentials)).toEqual(TEST_USER);
    expect(loginBody).toEqual(credentials);
    await expect(logout()).resolves.toBeUndefined();
  });

  it("sends the session cookie on every request, including multipart uploads", async () => {
    server.use(
      http.get(`${API}/agents`, () => HttpResponse.json([makeAgent()])),
      http.post(`${API}/rag/files`, () => HttpResponse.json({ results: [] })),
      http.post(`${API}/auth/login`, () => HttpResponse.json(TEST_USER)),
    );
    // MSW does not expose the credentials mode, so inspect what fetch receives.
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      await listAgents();
      await uploadRagFile(new File(["x"], "a.txt", { type: "text/plain" }));
      await login(credentials);
      expect(fetchSpy).toHaveBeenCalledTimes(3);
      for (const [, init] of fetchSpy.mock.calls) {
        expect(init?.credentials).toBe("include");
      }
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("signals the handler when a regular call answers 401", async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    server.use(
      http.get(`${API}/agents`, () =>
        HttpResponse.json(
          { statusCode: 401, message: "Unauthorized" },
          { status: 401 },
        ),
      ),
    );
    const error = await listAgents().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 401 });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("does not signal the handler for a 401 from auth calls or the public webhook", async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    const unauthorized = () =>
      HttpResponse.json(
        { message: "Invalid email or password." },
        { status: 401 },
      );
    server.use(
      http.get(`${API}/auth/me`, unauthorized),
      http.post(`${API}/auth/login`, unauthorized),
      http.post(`${API}/auth/logout`, unauthorized),
      http.post(`${API}/webhooks/agents/tok`, unauthorized),
    );
    await expect(getSession()).rejects.toMatchObject({ status: 401 });
    await expect(login(credentials)).rejects.toMatchObject({ status: 401 });
    await expect(logout()).rejects.toMatchObject({ status: 401 });
    await expect(sendWebhookTest("tok", {})).rejects.toMatchObject({
      status: 401,
    });
    expect(handler).not.toHaveBeenCalled();
  });

  it("normalizes 400 and 429 signup/login failures", async () => {
    server.use(
      http.post(`${API}/auth/signup`, () =>
        HttpResponse.json(
          {
            message: "Invalid input.",
            errors: [{ path: "password", message: "Too short" }],
          },
          { status: 400 },
        ),
      ),
      http.post(`${API}/auth/login`, () =>
        HttpResponse.json({ message: "Too many attempts." }, { status: 429 }),
      ),
    );
    await expect(signup(credentials)).rejects.toMatchObject({
      status: 400,
      fieldErrors: { password: "Too short" },
    });
    await expect(login(credentials)).rejects.toMatchObject({
      status: 429,
      serverMessage: "Too many attempts.",
    });
  });
});
