import { screen, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import type { AgentRun } from "@/lib/api/types";
import { makeAgent } from "@/test/factories";
import { renderApp } from "@/test/render";
import { API, server } from "@/test/server";

function makeRun(overrides: Partial<AgentRun> = {}): AgentRun {
  return {
    id: "22222222-2222-4222-8222-222222222222",
    agentId: "a",
    source: "manual",
    status: "succeeded",
    input: "list users",
    output: "SELECT * FROM users;",
    error: null,
    durationMs: 1250,
    originAgentId: null,
    originAgentName: null,
    createdAt: "2026-12-09T10:00:00.000Z",
    objective: null,
    state: null,
    iterations: null,
    transitions: [],
    ...overrides,
  };
}

function serve(
  runs: AgentRun[] | "error",
  agent = makeAgent({ status: "active" }),
) {
  server.use(
    http.get(`${API}/agents`, () => HttpResponse.json([agent])),
    http.get(`${API}/agents/${agent.id}`, () => HttpResponse.json(agent)),
    http.get(`${API}/agents/${agent.id}/runs`, () =>
      runs === "error" ? HttpResponse.error() : HttpResponse.json(runs),
    ),
  );
  return agent;
}

describe("run history", () => {
  it("renders input and output as Markdown with bold headings and code boxes", async () => {
    const agent = serve([
      makeRun({
        input: "# Task\nUse `ls` please",
        output: "## Result\n\n```sql\nSELECT 1;\n```",
      }),
    ]);
    renderApp(`/agents/${agent.id}`);
    const heading = await screen.findByRole("heading", { name: "Result" });
    expect(heading.className).toMatch(/font-bold/);
    const block = document.querySelector("pre code");
    expect(block?.textContent).toContain("SELECT 1;");
    expect(
      await screen.findByRole("heading", { name: "Task" }),
    ).toBeInTheDocument();
    expect(screen.getByText("ls").tagName).toBe("CODE");
  });

  it("shows the originating agent for chained runs", async () => {
    const agent = serve([
      makeRun({
        id: "9",
        source: "agent",
        originAgentId: "33333333-3333-4333-8333-333333333333",
        originAgentName: "Researcher",
      }),
    ]);
    renderApp(`/agents/${agent.id}`);
    expect(await screen.findByText(/Agent · Researcher/)).toBeInTheDocument();
  });

  it("shows an empty state", async () => {
    const agent = serve([]);
    renderApp(`/agents/${agent.id}`);
    expect(await screen.findByText(/No runs yet/)).toBeInTheDocument();
  });

  it("lists succeeded and failed runs with source, duration and details", async () => {
    const agent = serve([
      makeRun({
        id: "1",
        source: "cron",
        input: "Qual a temperatura de SP?",
        output: "25°C",
      }),
      makeRun({
        id: "2",
        source: "webhook",
        status: "failed",
        output: null,
        error: "Invalid key sk-***",
        durationMs: 90,
      }),
    ]);
    renderApp(`/agents/${agent.id}`);
    const history = (
      await screen.findByRole("heading", { name: "Run history" })
    ).closest("section") as HTMLElement;
    const items = await within(history).findAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(
      within(items[0] as HTMLElement).getByText("Schedule"),
    ).toBeInTheDocument();
    expect(
      within(items[0] as HTMLElement).getByText("1.3 s"),
    ).toBeInTheDocument();
    expect(
      within(items[1] as HTMLElement).getByText("Failed"),
    ).toBeInTheDocument();
    expect(
      within(items[1] as HTMLElement).getByText("90 ms"),
    ).toBeInTheDocument();

    // Rows are expanded by default: input and output/error are visible without clicking.
    expect(
      within(items[0] as HTMLElement).getByText("Qual a temperatura de SP?"),
    ).toBeVisible();
    expect(within(items[0] as HTMLElement).getByText("25°C")).toBeVisible();
    expect(
      within(items[1] as HTMLElement).getByText("Invalid key sk-***"),
    ).toBeVisible();
    expect(
      within(items[1] as HTMLElement).getByText("ERROR"),
    ).toBeInTheDocument();
    expect(screen.getByText("Showing 2 most recent runs.")).toBeInTheDocument();
  });

  it("shows loop state, iterations and the transition timeline", async () => {
    const agent = serve([
      makeRun({
        state: "achieved",
        iterations: 2,
        transitions: [
          {
            from: null,
            to: "perceiving",
            reason: "run started",
            at: "2026-12-09T10:00:00.000Z",
            iteration: 1,
          },
          {
            from: "reasoning",
            to: "acting",
            reason: "model chose a tool",
            at: "2026-12-09T10:00:01.000Z",
            iteration: 1,
            action: { tool: "get_temperature", args: { latitude: 1 } },
          },
          {
            from: "acting",
            to: "observing",
            reason: "action completed",
            at: "2026-12-09T10:00:02.000Z",
            iteration: 1,
            observation: '{"temperature":25}',
          },
        ],
      }),
    ]);
    const { user } = renderApp(`/agents/${agent.id}`);
    expect(await screen.findByText("State: Achieved")).toBeInTheDocument();
    expect(screen.getByText("2 iterations")).toBeInTheDocument();
    await user.click(screen.getByText(/Timeline · 3 transitions/));
    expect(
      screen.getByText('Action: get_temperature({"latitude":1})'),
    ).toBeVisible();
    expect(screen.getByText('Observation: {"temperature":25}')).toBeVisible();
  });

  it("shows a running run as in progress and keeps old runs working", async () => {
    const agent = serve([
      makeRun({
        id: "1",
        status: "running",
        output: null,
        state: "reasoning",
        iterations: 1,
      }),
      makeRun({ id: "2" }),
    ]);
    renderApp(`/agents/${agent.id}`);
    expect(await screen.findByText("Running")).toBeInTheDocument();
    expect(screen.getByText("State: Reasoning")).toBeInTheDocument();
    expect(screen.getByText("In progress…")).toBeInTheDocument();
    expect(screen.getByText("Succeeded")).toBeInTheDocument();
    expect(screen.queryAllByText(/Timeline/)).toHaveLength(0);
  });

  it("shows an error state and refreshes after a manual run", async () => {
    const agent = serve("error");
    renderApp(`/agents/${agent.id}`);
    expect(
      await screen.findByText(/Run history could not be loaded/),
    ).toBeInTheDocument();
  });

  it("refetches the history after running the agent", async () => {
    const agent = makeAgent({ status: "active" });
    let runs: AgentRun[] = [];
    server.use(
      http.get(`${API}/agents`, () => HttpResponse.json([agent])),
      http.get(`${API}/agents/${agent.id}`, () => HttpResponse.json(agent)),
      http.get(`${API}/agents/${agent.id}/runs`, () => HttpResponse.json(runs)),
      http.post(`${API}/agents/${agent.id}/run`, () => {
        runs = [makeRun({ input: "ping", output: "pong" })];
        return HttpResponse.json({ output: "pong" });
      }),
    );
    const { user } = renderApp(`/agents/${agent.id}`);
    await screen.findByText(/No runs yet/);
    await user.type(screen.getByLabelText("Ask the agent something"), "ping");
    await user.click(screen.getByRole("button", { name: "Run agent" }));
    const history = screen
      .getByRole("heading", { name: "Run history" })
      .closest("section") as HTMLElement;
    expect(await within(history).findByText("Manual")).toBeInTheDocument();
    expect(screen.queryByText(/No runs yet/)).not.toBeInTheDocument();
  });
});
