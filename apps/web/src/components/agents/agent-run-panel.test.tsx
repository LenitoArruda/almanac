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
    // The prompt box is cleared as soon as the prompt is sent.
    expect(screen.getByLabelText("Ask the agent something")).toHaveValue("");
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
