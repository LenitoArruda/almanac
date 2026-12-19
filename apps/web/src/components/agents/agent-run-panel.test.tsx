import { screen } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { makeAgent } from "@/test/factories";
import { renderApp } from "@/test/render";
import { API, server } from "@/test/server";

function serve(agent = makeAgent()) {
  server.use(
    http.get(`${API}/agents`, () => HttpResponse.json([agent])),
    http.get(`${API}/agents/${agent.id}`, () => HttpResponse.json(agent)),
  );
  return agent;
}

describe("run panel", () => {
  it("shows model settings, status and system prompt on the detail", async () => {
    const agent = serve(
      makeAgent({
        name: "SQL",
        model: "openai/gpt-4.1-mini",
        temperature: 0.4,
        status: "active",
      }),
    );
    renderApp(`/agents/${agent.id}`);
    expect(
      await screen.findByRole("heading", { level: 1, name: "SQL" }),
    ).toBeInTheDocument();
    expect(screen.getByText("openai/gpt-4.1-mini")).toBeInTheDocument();
    expect(screen.getByText("0.4")).toBeInTheDocument();
    expect(screen.getAllByText("Active").length).toBeGreaterThan(0);
    expect(
      screen.getByRole("heading", { name: "System prompt" }),
    ).toBeInTheDocument();
  });

  it("disables running for draft agents and explains why", async () => {
    const agent = serve(makeAgent({ status: "draft" }));
    renderApp(`/agents/${agent.id}`);
    expect(
      await screen.findByRole("button", { name: "Run agent" }),
    ).toBeDisabled();
    expect(screen.getByText("Only active agents can run.")).toBeInTheDocument();
    expect(screen.getByLabelText("Ask the agent something")).toBeDisabled();
  });

  it("runs an active agent and shows the output", async () => {
    const agent = serve(makeAgent({ status: "active" }));
    let body: unknown;
    server.use(
      http.post(`${API}/agents/${agent.id}/run`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ output: "SELECT * FROM users;" });
      }),
    );
    const { user } = renderApp(`/agents/${agent.id}`);
    await user.type(
      await screen.findByLabelText("Ask the agent something"),
      "list users",
    );
    await user.click(screen.getByRole("button", { name: "Run agent" }));
    expect(await screen.findByText("SELECT * FROM users;")).toBeInTheDocument();
    expect(body).toEqual({
      input: "list users",
      conversationId: expect.any(String),
    });
    // The prompt box is cleared as soon as the prompt is sent; the answer asked
    // nothing, so it stays the main box (no reply box).
    expect(screen.getByLabelText("Ask the agent something")).toHaveValue("");
    expect(screen.queryByLabelText("Reply to the agent")).toBeNull();
  });

  it("shows the reply box only when the agent asks something and keeps one conversation id", async () => {
    const agent = serve(makeAgent({ status: "active" }));
    const bodies: {
      input: string;
      history?: unknown;
      conversationId: string;
    }[] = [];
    server.use(
      http.post(`${API}/agents/${agent.id}/run`, async ({ request }) => {
        const body = (await request.json()) as (typeof bodies)[number];
        bodies.push(body);
        return HttpResponse.json({
          output:
            body.input === "second"
              ? "All done."
              : `Tell me more about ${body.input}?`,
        });
      }),
    );
    const { user } = renderApp(`/agents/${agent.id}`);
    await user.type(
      await screen.findByLabelText("Ask the agent something"),
      "first",
    );
    await user.click(screen.getByRole("button", { name: "Run agent" }));
    expect(
      await screen.findByText("Tell me more about first?"),
    ).toBeInTheDocument();

    // The agent asked a question: a reply box appears.
    await user.type(screen.getByLabelText("Reply to the agent"), "second");
    await user.click(screen.getByRole("button", { name: "Send reply" }));
    expect(await screen.findByText("All done.")).toBeInTheDocument();

    expect(bodies[1]).toEqual({
      input: "second",
      conversationId: bodies[0]?.conversationId,
      history: [
        { role: "user", content: "first" },
        { role: "assistant", content: "Tell me more about first?" },
      ],
    });
    // Both exchanges stay visible, and nothing was asked this time.
    expect(screen.getByText("Tell me more about first?")).toBeInTheDocument();
    expect(screen.queryByLabelText("Reply to the agent")).toBeNull();

    // A new prompt now starts a fresh conversation (no history, new id).
    await user.type(screen.getByLabelText("Ask the agent something"), "third");
    await user.click(screen.getByRole("button", { name: "Run agent" }));
    expect(
      await screen.findByText("Tell me more about third?"),
    ).toBeInTheDocument();
    expect(bodies[2]?.history).toBeUndefined();
    expect(bodies[2]?.conversationId).not.toBe(bodies[0]?.conversationId);
    expect(screen.queryByText("All done.")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "New conversation" }));
    expect(
      screen.queryByText("Tell me more about third?"),
    ).not.toBeInTheDocument();
  });

  it("lets the user continue after an answer without a question", async () => {
    const agent = serve(makeAgent({ status: "active" }));
    server.use(
      http.post(`${API}/agents/${agent.id}/run`, () =>
        HttpResponse.json({ output: "Done." }),
      ),
    );
    const { user } = renderApp(`/agents/${agent.id}`);
    await user.type(
      await screen.findByLabelText("Ask the agent something"),
      "go",
    );
    await user.click(screen.getByRole("button", { name: "Run agent" }));
    await user.click(
      await screen.findByRole("button", { name: "Continue this conversation" }),
    );
    expect(screen.getByLabelText("Reply to the agent")).toBeInTheDocument();
  });

  it("clears the Run output when switching to another agent", async () => {
    const first = makeAgent({ name: "First", status: "active" });
    const second = makeAgent({ name: "Second", status: "active" });
    server.use(
      http.get(`${API}/agents`, () => HttpResponse.json([first, second])),
      http.get(`${API}/agents/${first.id}`, () => HttpResponse.json(first)),
      http.get(`${API}/agents/${second.id}`, () => HttpResponse.json(second)),
      http.get(`${API}/agents/${first.id}/runs`, () => HttpResponse.json([])),
      http.get(`${API}/agents/${second.id}/runs`, () => HttpResponse.json([])),
      http.post(`${API}/agents/${first.id}/run`, () =>
        HttpResponse.json({ output: "only for first" }),
      ),
    );
    // Visit "Second" first so its detail is cached: switching back is instant
    // (no loading state), which is when state used to leak between agents.
    const { user } = renderApp(`/agents/${second.id}`);
    await screen.findByRole("heading", { level: 1, name: "Second" });
    await user.click(await screen.findByRole("link", { name: "First" }));
    await screen.findByRole("heading", { level: 1, name: "First" });
    await user.type(
      await screen.findByLabelText("Ask the agent something"),
      "go",
    );
    await user.click(screen.getByRole("button", { name: "Run agent" }));
    expect(await screen.findByText("only for first")).toBeInTheDocument();

    await user.click(await screen.findByRole("link", { name: "Second" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Second" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("only for first")).not.toBeInTheDocument();
  });

  it("requires a prompt and reports API failures without internals", async () => {
    const agent = serve(makeAgent({ status: "active" }));
    server.use(
      http.post(`${API}/agents/${agent.id}/run`, () =>
        HttpResponse.json(
          { message: "sk-secret provider exploded" },
          { status: 502 },
        ),
      ),
    );
    const { user } = renderApp(`/agents/${agent.id}`);
    await user.click(await screen.findByRole("button", { name: "Run agent" }));
    expect(
      await screen.findByText("Enter something to ask the agent."),
    ).toBeInTheDocument();
    await user.type(screen.getByLabelText("Ask the agent something"), "go");
    await user.click(screen.getByRole("button", { name: "Run agent" }));
    const message = await screen.findByText(/The agent run failed/);
    expect(message.textContent).not.toContain("sk-secret");
  });

  it.each([
    [429, {}, /Too many runs right now/],
    [
      400,
      { errors: [{ path: "input", message: "input is too long" }] },
      /The message is too long/,
    ],
    [
      400,
      { errors: [{ path: "history", message: "too long together" }] },
      /The conversation is too long/,
    ],
  ])(
    "explains a %i from the run limits without internals",
    async (status, extra, expected) => {
      const agent = serve(makeAgent({ status: "active" }));
      server.use(
        http.post(`${API}/agents/${agent.id}/run`, () =>
          HttpResponse.json(
            { message: "sk-secret internal detail", ...extra },
            { status },
          ),
        ),
      );
      const { user } = renderApp(`/agents/${agent.id}`);
      await user.type(
        await screen.findByLabelText("Ask the agent something"),
        "go",
      );
      await user.click(screen.getByRole("button", { name: "Run agent" }));
      const message = await screen.findByText(expected);
      expect(message.textContent).not.toContain("sk-secret");
    },
  );

  it("shows the generic message of a run a guardrail blocked (422), in the panel", async () => {
    const agent = serve(makeAgent({ status: "active" }));
    server.use(
      http.post(`${API}/agents/${agent.id}/run`, () =>
        HttpResponse.json(
          {
            message: "Your request was blocked by the platform guardrails.",
            stage: "input",
          },
          { status: 422 },
        ),
      ),
    );
    const { user } = renderApp(`/agents/${agent.id}`);
    await user.type(
      await screen.findByLabelText("Ask the agent something"),
      "go",
    );
    await user.click(screen.getByRole("button", { name: "Run agent" }));
    expect(
      await screen.findByText(
        "Your request was blocked by the platform guardrails.",
        {},
        { timeout: 5000 },
      ),
    ).toBeInTheDocument();
  });

  it("formats the output as Markdown with highlighted code", async () => {
    const agent = serve(makeAgent({ status: "active" }));
    server.use(
      http.post(`${API}/agents/${agent.id}/run`, () =>
        HttpResponse.json({
          output: ["## Result", "", "```sql", "SELECT 1;", "```"].join("\n"),
        }),
      ),
    );
    const { user } = renderApp(`/agents/${agent.id}`);
    await user.type(
      await screen.findByLabelText("Ask the agent something"),
      "q",
    );
    await user.click(screen.getByRole("button", { name: "Run agent" }));
    expect(
      await screen.findByRole("heading", { name: "Result" }),
    ).toBeInTheDocument();
    expect(
      document.querySelector("pre code.hljs.language-sql .hljs-keyword"),
    ).toBeInTheDocument();
  });

  it("asks for approval of the plan, and runs only after Approve (CA17)", async () => {
    const agent = serve(
      makeAgent({ status: "active", requiresApproval: true }),
    );
    let approved = false;
    server.use(
      http.post(`${API}/agents/${agent.id}/run`, () =>
        HttpResponse.json(
          { runId: "run-9", status: "awaiting_approval", plan: "1. Answer." },
          { status: 202 },
        ),
      ),
      http.post(`${API}/agents/${agent.id}/runs/run-9/approve`, () => {
        approved = true;
        return HttpResponse.json({ output: "The answer." });
      }),
    );
    const { user } = renderApp(`/agents/${agent.id}`);
    await user.type(
      await screen.findByLabelText("Ask the agent something"),
      "hello",
    );
    await user.click(screen.getByRole("button", { name: "Run agent" }));

    expect(await screen.findByText("Answer.")).toBeInTheDocument();
    expect(approved).toBe(false);
    expect(screen.getByText(/Nothing has been executed/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Approve" }));

    expect(await screen.findByText("The answer.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("tells that nothing was executed after Reject (CA17)", async () => {
    const agent = serve(
      makeAgent({ status: "active", requiresApproval: true }),
    );
    server.use(
      http.post(`${API}/agents/${agent.id}/run`, () =>
        HttpResponse.json(
          { runId: "run-9", status: "awaiting_approval", plan: "1. Answer." },
          { status: 202 },
        ),
      ),
      http.post(`${API}/agents/${agent.id}/runs/run-9/reject`, () =>
        HttpResponse.json({ status: "rejected" }),
      ),
    );
    const { user } = renderApp(`/agents/${agent.id}`);
    await user.type(
      await screen.findByLabelText("Ask the agent something"),
      "hello",
    );
    await user.click(screen.getByRole("button", { name: "Run agent" }));
    await user.click(await screen.findByRole("button", { name: "Reject" }));
    await user.click(screen.getByRole("button", { name: "Confirm reject" }));

    expect(
      await screen.findByText("Plan rejected. Nothing was executed."),
    ).toBeInTheDocument();
  });

  it("shows whether approval is required on the detail (CA16)", async () => {
    const agent = serve(
      makeAgent({ status: "active", requiresApproval: true }),
    );
    renderApp(`/agents/${agent.id}`);
    expect(await screen.findByText("Required")).toBeInTheDocument();
  });
});
