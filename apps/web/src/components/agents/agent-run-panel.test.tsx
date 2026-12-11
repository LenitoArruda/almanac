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
    expect(body).toEqual({ input: "list users" });
    // The prompt box is cleared as soon as the prompt is sent and becomes a reply box.
    expect(screen.getByLabelText("Reply to the agent")).toHaveValue("");
  });

  it("continues the conversation by sending earlier turns, and can start over", async () => {
    const agent = serve(makeAgent({ status: "active" }));
    const bodies: unknown[] = [];
    server.use(
      http.post(`${API}/agents/${agent.id}/run`, async ({ request }) => {
        const body = (await request.json()) as { input: string };
        bodies.push(body);
        return HttpResponse.json({ output: `answer to ${body.input}` });
      }),
    );
    const { user } = renderApp(`/agents/${agent.id}`);
    await user.type(
      await screen.findByLabelText("Ask the agent something"),
      "first",
    );
    await user.click(screen.getByRole("button", { name: "Run agent" }));
    expect(await screen.findByText("answer to first")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Reply to the agent"), "second");
    await user.click(screen.getByRole("button", { name: "Send reply" }));
    expect(await screen.findByText("answer to second")).toBeInTheDocument();

    expect(bodies).toEqual([
      { input: "first" },
      {
        input: "second",
        history: [
          { role: "user", content: "first" },
          { role: "assistant", content: "answer to first" },
        ],
      },
    ]);
    // Both exchanges stay visible in the thread.
    expect(screen.getByText("answer to first")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "New conversation" }));
    expect(screen.queryByText("answer to first")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Ask the agent something")).toHaveValue("");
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
});
