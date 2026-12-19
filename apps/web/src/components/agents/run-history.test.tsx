import { screen, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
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
    conversationId: null,
    createdAt: "2026-12-09T10:00:00.000Z",
    objective: null,
    state: null,
    iterations: null,
    transitions: [],
    plan: null,
    approvalDecision: null,
    decidedAt: null,
    rejectionReason: null,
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
  it("shows a conversation as one entry with objective, clarifications and final answer", async () => {
    const conversationId = "55555555-5555-4555-8555-555555555555";
    const agent = serve([
      makeRun({
        id: "3",
        input: "alone",
        output: "solo",
        createdAt: "2026-12-09T12:00:00.000Z",
      }),
      makeRun({
        id: "2",
        conversationId,
        input: "stability",
        output: "Decided: remote work.",
        createdAt: "2026-12-09T11:00:00.000Z",
      }),
      makeRun({
        id: "1",
        conversationId,
        input: "I need a career decision",
        output: "What do you value most?",
        createdAt: "2026-12-09T10:00:00.000Z",
      }),
    ]);
    renderApp(`/agents/${agent.id}`);
    const conversation = await screen.findByRole("listitem", {
      name: "Conversation",
    });
    expect(within(conversation).getByText("2 messages")).toBeInTheDocument();
    expect(within(conversation).getByText("OBJECTIVE")).toBeInTheDocument();
    expect(
      within(conversation).getAllByText("I need a career decision").length,
    ).toBeGreaterThan(0);
    expect(
      within(conversation).getByText("CLARIFICATIONS"),
    ).toBeInTheDocument();
    expect(
      within(conversation).getAllByText("What do you value most?").length,
    ).toBeGreaterThan(0);
    expect(
      within(conversation).getAllByText("stability").length,
    ).toBeGreaterThan(0);
    expect(within(conversation).getByText("FINAL ANSWER")).toBeInTheDocument();
    // The standalone run stays its own entry.
    expect(
      screen.getAllByRole("listitem", { name: "Conversation" }),
    ).toHaveLength(1);
    expect(screen.getByText("solo")).toBeInTheDocument();
  });

  it("marks a conversation waiting for the user's reply with a pending answer", async () => {
    const conversationId = "55555555-5555-4555-8555-555555555555";
    const agent = serve([
      makeRun({
        id: "2",
        conversationId,
        input: "stability",
        output: "And which sector?",
        createdAt: "2026-12-09T11:00:00.000Z",
      }),
      makeRun({
        id: "1",
        conversationId,
        input: "career",
        output: "What do you value?",
        createdAt: "2026-12-09T10:00:00.000Z",
      }),
    ]);
    renderApp(`/agents/${agent.id}`);
    const conversation = await screen.findByRole("listitem", {
      name: "Conversation",
    });
    expect(
      within(conversation).getByText("Waiting for reply"),
    ).toBeInTheDocument();
    expect(within(conversation).getByText("(pending)")).toBeInTheDocument();
    expect(within(conversation).queryByText("FINAL ANSWER")).toBeNull();
  });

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
            cache: "postgres",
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
    // Only the step served by the cache carries the marker (spec 014, CA14).
    expect(screen.getAllByText("Cache · storage")).toHaveLength(1);
    expect(screen.queryByText("Cache · memory")).not.toBeInTheDocument();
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

  it("shows a run waiting for approval with the plan and decides it from the history (CA18)", async () => {
    const agent = makeAgent({ status: "active" });
    serve(
      [
        makeRun({
          agentId: agent.id,
          id: "7",
          source: "webhook",
          status: "awaiting_approval",
          state: "awaiting_approval",
          output: null,
          plan: "1. Call **get_temperature**.",
        }),
      ],
      agent,
    );
    let approved = false;
    server.use(
      http.post(`${API}/agents/${agent.id}/runs/7/approve`, () => {
        approved = true;
        return HttpResponse.json({ output: "done" });
      }),
    );
    const { user } = renderApp(`/agents/${agent.id}`);

    expect(await screen.findAllByText("Awaiting approval")).not.toHaveLength(0);
    expect(screen.getByText("get_temperature")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Approve" }));
    await vi.waitFor(() => expect(approved).toBe(true));
  });

  it("rejects from the history with a reason (CA7, CA18)", async () => {
    const agent = makeAgent({ status: "active" });
    serve(
      [
        makeRun({
          agentId: agent.id,
          id: "8",
          status: "awaiting_approval",
          state: "awaiting_approval",
          output: null,
          plan: "1. Run a command.",
        }),
      ],
      agent,
    );
    let body: unknown;
    server.use(
      http.post(
        `${API}/agents/${agent.id}/runs/8/reject`,
        async ({ request }) => {
          body = await request.json();
          return HttpResponse.json({ status: "rejected" });
        },
      ),
    );
    const { user } = renderApp(`/agents/${agent.id}`);

    await user.click(await screen.findByRole("button", { name: "Reject" }));
    await user.type(screen.getByLabelText("Reason (optional)"), "too risky");
    await user.click(screen.getByRole("button", { name: "Confirm reject" }));
    await vi.waitFor(() => expect(body).toEqual({ reason: "too risky" }));
  });

  it("shows a rejected run with its reason and no buttons", async () => {
    const agent = makeAgent({ status: "active" });
    serve(
      [
        makeRun({
          agentId: agent.id,
          id: "9",
          status: "rejected",
          state: "rejected",
          output: null,
          plan: "1. Run a command.",
          approvalDecision: "rejected",
          rejectionReason: "too risky",
        }),
      ],
      agent,
    );
    renderApp(`/agents/${agent.id}`);

    expect(await screen.findAllByText("Rejected")).not.toHaveLength(0);
    expect(screen.getByText(/Reason: too risky/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });
});

describe("run history limits (spec 017)", () => {
  it("shows the tokens of a run and flags an estimate", async () => {
    const agent = serve([
      makeRun({
        id: "1",
        inputTokens: 1200,
        outputTokens: 34,
        tokensEstimated: false,
      }),
      makeRun({
        id: "2",
        inputTokens: 90,
        outputTokens: 10,
        tokensEstimated: true,
        createdAt: "2026-12-09T09:00:00.000Z",
      }),
    ]);
    renderApp(`/agents/${agent.id}`);
    const exact = await screen.findByText(
      "1,234 tokens",
      {},
      { timeout: 5000 },
    );
    expect(exact).toHaveAttribute("title", "Input 1,200 · Output 34");
    const estimate = screen.getByText("100 tokens (est.)");
    expect(estimate.getAttribute("title")).toContain("Estimated");
  });

  it("lists runs from before the limits with no token fields at all", async () => {
    const agent = serve([
      makeRun({ id: "old" }),
      makeRun({
        id: "older",
        input: "older run",
        inputTokens: null,
        outputTokens: null,
        tokensEstimated: null,
        outputTruncated: null,
        createdAt: "2026-12-08T10:00:00.000Z",
      }),
    ]);
    renderApp(`/agents/${agent.id}`);
    expect(
      await screen.findByText("list users", {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(screen.getByText("older run")).toBeInTheDocument();
    expect(screen.queryByText(/tokens/)).not.toBeInTheDocument();
    expect(screen.queryByText("Output truncated")).not.toBeInTheDocument();
  });

  it("explains a run that stopped by token budget or time limit", async () => {
    const agent = serve([
      makeRun({
        id: "1",
        status: "failed",
        state: "exhausted",
        output: null,
        error: "token budget reached",
      }),
      makeRun({
        id: "2",
        status: "failed",
        state: "exhausted",
        output: null,
        error: "time limit reached",
        createdAt: "2026-12-09T09:00:00.000Z",
      }),
    ]);
    renderApp(`/agents/${agent.id}`);
    expect(
      await screen.findByText(
        /reached its token budget/,
        {},
        { timeout: 5000 },
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/reached its maximum execution time/),
    ).toBeInTheDocument();
  });

  it("flags a run whose output was cut by the token limit", async () => {
    const agent = serve([makeRun({ id: "1", outputTruncated: true })]);
    renderApp(`/agents/${agent.id}`);
    expect(
      await screen.findByText("Output truncated", {}, { timeout: 5000 }),
    ).toBeInTheDocument();
  });

  it("marks a run blocked at the input with the Blocked tag, stage and category, and no content", async () => {
    const agent = serve([
      makeRun({
        id: "1",
        status: "blocked",
        state: "blocked",
        input: "[withheld by the guardrails]",
        output: null,
        blockedStage: "input",
        blockedCategory: "prompt_injection",
      }),
    ]);
    renderApp(`/agents/${agent.id}`);
    const entry = await screen.findByText("Blocked", {}, { timeout: 5000 });
    expect(entry).toBeInTheDocument();
    expect(
      screen.getByText(/Input guardrail · Prompt injection/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Nothing was sent to the model/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/\[withheld by the guardrails\]/)).toBeNull();
    expect(
      screen.getByText(/Withheld: the content was blocked/),
    ).toBeInTheDocument();
    expect(screen.queryByText("Succeeded")).toBeNull();
    expect(screen.queryByText("(empty response)")).toBeNull();
  });

  it("shows an output block with the original input and a response that was not delivered", async () => {
    const agent = serve([
      makeRun({
        id: "1",
        status: "blocked",
        state: "blocked",
        input: "how much does it cost?",
        output: null,
        blockedStage: "output",
        blockedCategory: "agent_rule",
      }),
    ]);
    renderApp(`/agents/${agent.id}`);
    expect(
      await screen.findByText(
        /Output guardrail · Agent rule/,
        {},
        { timeout: 5000 },
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("how much does it cost?")).toBeInTheDocument();
    expect(
      screen.getByText(/The response was not delivered/),
    ).toBeInTheDocument();
  });

  it("shows a blocked message of a conversation as the Blocked state of the conversation", async () => {
    const conversationId = "55555555-5555-4555-8555-555555555555";
    const agent = serve([
      makeRun({
        id: "2",
        conversationId,
        status: "blocked",
        state: "blocked",
        input: "[withheld by the guardrails]",
        output: null,
        blockedStage: "input",
        blockedCategory: "credentials",
        createdAt: "2026-12-09T11:00:00.000Z",
      }),
      makeRun({
        id: "1",
        conversationId,
        input: "hello",
        output: "Hi!",
        createdAt: "2026-12-09T10:00:00.000Z",
      }),
    ]);
    renderApp(`/agents/${agent.id}`);
    const conversation = await screen.findByRole(
      "listitem",
      { name: "Conversation" },
      { timeout: 5000 },
    );
    expect(within(conversation).getAllByText("Blocked").length).toBeGreaterThan(
      0,
    );
    expect(
      within(conversation).getAllByText(/Input guardrail · Credentials/).length,
    ).toBeGreaterThan(0);
  });
});
