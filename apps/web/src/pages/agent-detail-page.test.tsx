import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { makeAgent } from "@/test/factories";
import { renderApp } from "@/test/render";
import { API, server } from "@/test/server";

const TOKEN = "tok-abcdef-123456";
const agent = makeAgent({
  name: "Detailed",
  trigger: {
    webhook: { enabled: true, token: TOKEN },
    cron: {
      enabled: true,
      expression: "0 9 * * 1-5",
      prompt: "Qual a temperatura de SP?",
    },
  },
});

function serve(a = agent) {
  server.use(
    http.get(`${API}/agents`, () => HttpResponse.json([a])),
    http.get(`${API}/agents/${a.id}`, () => HttpResponse.json(a)),
  );
}

describe("agent detail", () => {
  it("shows the execution mode and the loop limit", async () => {
    const looper = makeAgent({
      name: "Looper",
      executionMode: "loop",
      maxIterations: 8,
    });
    serve(looper);
    server.use(
      http.get(`${API}/agents/${looper.id}/runs`, () => HttpResponse.json([])),
    );
    renderApp(`/agents/${looper.id}`);
    expect(await screen.findByText("Loop · max 8")).toBeInTheDocument();
  });

  it("shows the Agent trigger target by name and links to it", async () => {
    const next = makeAgent({ name: "Next agent", status: "active" });
    const chained = makeAgent({
      name: "Chained",
      trigger: { agent: { enabled: true, agentId: next.id } },
    });
    server.use(
      http.get(`${API}/agents`, () => HttpResponse.json([chained, next])),
      http.get(`${API}/agents/${chained.id}`, () => HttpResponse.json(chained)),
      http.get(`${API}/agents/${chained.id}/runs`, () => HttpResponse.json([])),
    );
    renderApp(`/agents/${chained.id}`);
    const sentence = (
      await screen.findByText(/after each successful run/)
    ).closest("p") as HTMLElement;
    const link = await within(sentence).findByRole("link", {
      name: "Next agent",
    });
    expect(link).toHaveAttribute("href", `/agents/${next.id}`);
  });

  it("shows every persisted field and the cron with a UTC note", async () => {
    serve();
    renderApp(`/agents/${agent.id}`);
    expect(
      await screen.findByRole("heading", { level: 1, name: "Detailed" }),
    ).toBeInTheDocument();
    expect(screen.getByText(agent.id)).toBeInTheDocument();
    expect(screen.getByText(/Created Dec 1|Dec 1, 2026/)).toBeInTheDocument();
    expect(screen.getByText(/Dec 2, 2026, 11:30 AM UTC/)).toBeInTheDocument();
    const instructions = screen.getByText(/Do the thing\./);
    expect(instructions.tagName).toBe("PRE");
    expect(instructions.textContent).toContain("\n");
    expect(screen.getByText("0 9 * * 1-5")).toBeInTheDocument();
    expect(screen.getByText(/in UTC/)).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Schedule prompt" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Qual a temperatura de SP?")).toBeInTheDocument();
  });

  it("masks the webhook URL, reveals it on demand and copies the full URL", async () => {
    serve();
    const { user } = renderApp(`/agents/${agent.id}`);
    const url = await screen.findByLabelText("Webhook URL");
    expect(url.textContent).not.toContain(TOKEN);
    expect(document.body.textContent).not.toContain(TOKEN);

    await user.click(screen.getByRole("button", { name: "Copy URL" }));
    expect(await navigator.clipboard.readText()).toBe(
      `http://api.test/webhooks/agents/${TOKEN}`,
    );
    expect(
      await screen.findByRole("button", { name: "Copied" }),
    ).toBeInTheDocument();
    expect(url.textContent).not.toContain(TOKEN);

    await user.click(screen.getByRole("button", { name: "Reveal URL" }));
    expect(url.textContent).toBe(`http://api.test/webhooks/agents/${TOKEN}`);
    await user.click(screen.getByRole("button", { name: "Hide URL" }));
    expect(url.textContent).not.toContain(TOKEN);
  });

  it("shows disabled states and no test panel without triggers", async () => {
    const plain = makeAgent({ name: "Plain" });
    serve(plain);
    renderApp(`/agents/${plain.id}`);
    expect(await screen.findByText(/Webhook is disabled/)).toBeInTheDocument();
    expect(screen.getByText("Schedule is disabled.")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Test webhook" }),
    ).not.toBeInTheDocument();
  });

  it("shows not found for an unknown or malformed id", async () => {
    server.use(
      http.get(`${API}/agents`, () => HttpResponse.json([])),
      http.get(`${API}/agents/00000000-0000-4000-8000-00000000dead`, () =>
        HttpResponse.json({ message: "Agent not found" }, { status: 404 }),
      ),
    );
    const first = renderApp("/agents/00000000-0000-4000-8000-00000000dead");
    expect(await screen.findByText("Agent not found")).toBeInTheDocument();
    first.unmount();
    renderApp("/agents/not-a-uuid");
    expect(await screen.findByText("Agent not found")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Back to agents" }),
    ).toHaveAttribute("href", "/agents");
  });

  it("shows an error with retry when loading fails", async () => {
    server.use(
      http.get(`${API}/agents`, () => HttpResponse.json([])),
      http.get(`${API}/agents/${agent.id}`, () => HttpResponse.error()),
    );
    renderApp(`/agents/${agent.id}`);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Agent could not be loaded");
    expect(
      within(alert).getByRole("button", { name: "Try again" }),
    ).toBeInTheDocument();
  });

  describe("test webhook", () => {
    it("accepts a valid payload (202) and explains it is asynchronous", async () => {
      serve();
      let body: unknown;
      server.use(
        http.post(`${API}/webhooks/agents/${TOKEN}`, async ({ request }) => {
          body = await request.json();
          return HttpResponse.json(
            { accepted: true, agentId: agent.id },
            { status: 202 },
          );
        }),
      );
      const { user } = renderApp(`/agents/${agent.id}`);
      await screen.findByLabelText("Test payload (JSON)");
      await user.click(screen.getByRole("button", { name: "Test webhook" }));
      expect(
        await screen.findByText(/Test webhook accepted \(202\)/),
      ).toHaveTextContent(/asynchronously.*no result/);
      expect(body).toEqual({ event: "test" });
    });

    it("blocks invalid JSON without calling the API", async () => {
      serve();
      const { user } = renderApp(`/agents/${agent.id}`);
      const box = await screen.findByLabelText("Test payload (JSON)");
      await user.clear(box);
      await user.type(box, "not json");
      await user.click(screen.getByRole("button", { name: "Test webhook" }));
      expect(
        await screen.findByText("Payload is not valid JSON."),
      ).toBeInTheDocument();
    });

    it("explains a 404 as an inactive webhook", async () => {
      serve();
      server.use(
        http.post(`${API}/webhooks/agents/${TOKEN}`, () =>
          HttpResponse.json({ message: "Webhook not found" }, { status: 404 }),
        ),
      );
      const { user } = renderApp(`/agents/${agent.id}`);
      await screen.findByLabelText("Test payload (JSON)");
      await user.click(screen.getByRole("button", { name: "Test webhook" }));
      expect(await screen.findByText(/no longer active/)).toBeInTheDocument();
    });

    it("explains 413 and 429 from the run limits in plain words", async () => {
      serve();
      let status = 413;
      server.use(
        http.post(`${API}/webhooks/agents/${TOKEN}`, () =>
          HttpResponse.json({ message: "internal detail" }, { status }),
        ),
      );
      const { user } = renderApp(`/agents/${agent.id}`);
      await screen.findByLabelText("Test payload (JSON)");
      await user.click(screen.getByRole("button", { name: "Test webhook" }));
      expect(
        await screen.findByText(/The payload is too large/),
      ).toBeInTheDocument();
      status = 429;
      await user.click(screen.getByRole("button", { name: "Test webhook" }));
      expect(
        await screen.findByText(/Too many runs right now/),
      ).toBeInTheDocument();
      expect(screen.queryByText(/internal detail/)).not.toBeInTheDocument();
    });

    it("reports network failures without leaking the token, console output or storage", async () => {
      serve();
      server.use(
        http.post(`${API}/webhooks/agents/${TOKEN}`, () =>
          HttpResponse.error(),
        ),
      );
      const spies = (["log", "info", "warn", "error", "debug"] as const).map(
        (m) => vi.spyOn(console, m).mockImplementation(() => undefined),
      );
      const { user } = renderApp(`/agents/${agent.id}`);
      await screen.findByLabelText("Test payload (JSON)");
      await user.click(screen.getByRole("button", { name: "Reveal URL" }));
      await user.click(screen.getByRole("button", { name: "Copy URL" }));
      await user.click(screen.getByRole("button", { name: "Test webhook" }));
      expect(
        await screen.findByText(/Could not reach the API/),
      ).toBeInTheDocument();

      for (const spy of spies) {
        expect(JSON.stringify(spy.mock.calls)).not.toContain(TOKEN);
      }
      const stored =
        JSON.stringify({ ...localStorage }) +
        JSON.stringify({ ...sessionStorage });
      expect(stored).not.toContain(TOKEN);
      expect(stored).not.toContain("Do the thing");
      expect(document.cookie).toBe("");
      spies.forEach((spy) => spy.mockRestore());
    });
  });

  describe("delete", () => {
    it("cancel leaves everything untouched; confirm deletes and returns to the list", async () => {
      serve();
      let deleted = false;
      server.use(
        http.delete(`${API}/agents/${agent.id}`, () => {
          deleted = true;
          return new HttpResponse(null, { status: 204 });
        }),
      );
      const { user, router } = renderApp(`/agents/${agent.id}`);
      await user.click(
        await screen.findByRole("button", { name: "Delete agent" }),
      );
      const dialog = await screen.findByRole("dialog");
      expect(dialog).toHaveTextContent("Delete “Detailed”?");
      expect(dialog).toHaveTextContent(/cannot be undone/);
      await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
      await waitFor(() =>
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
      );
      expect(deleted).toBe(false);
      expect(router.state.location.pathname).toBe(`/agents/${agent.id}`);

      await user.click(screen.getByRole("button", { name: "Delete agent" }));
      await user.click(
        within(await screen.findByRole("dialog")).getByRole("button", {
          name: "Delete agent",
        }),
      );
      await waitFor(() =>
        expect(router.state.location.pathname).toBe("/agents"),
      );
      expect(deleted).toBe(true);
      expect(await screen.findByText("Agent deleted")).toBeInTheDocument();
    });

    it("treats 404 as already deleted", async () => {
      serve();
      server.use(
        http.delete(`${API}/agents/${agent.id}`, () =>
          HttpResponse.json({ message: "Agent not found" }, { status: 404 }),
        ),
      );
      const { user, router } = renderApp(`/agents/${agent.id}`);
      await user.click(
        await screen.findByRole("button", { name: "Delete agent" }),
      );
      await user.click(
        within(await screen.findByRole("dialog")).getByRole("button", {
          name: "Delete agent",
        }),
      );
      await waitFor(() =>
        expect(router.state.location.pathname).toBe("/agents"),
      );
      expect(
        await screen.findByText("This agent was already deleted"),
      ).toBeInTheDocument();
    });
  });
});
