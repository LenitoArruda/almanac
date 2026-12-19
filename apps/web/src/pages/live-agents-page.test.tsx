import { act, screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  LiveAgentSnapshot,
  LiveRunView,
  LiveSnapshot,
} from "@/lib/api/telemetry";
import { FakeWebSocket } from "@/test/fake-websocket";
import { renderApp } from "@/test/render";
import { API, server } from "@/test/server";

const main = () => within(screen.getByRole("main"));

const run = (id: string, over: Partial<LiveRunView> = {}): LiveRunView => ({
  runId: id,
  source: "manual",
  originAgentId: null,
  state: "reasoning",
  reason: "deciding the next step",
  action: null,
  observation: null,
  iteration: 1,
  approval: null,
  blocked: null,
  startedAt: "2026-12-17T10:00:00.000Z",
  updatedAt: "2026-12-17T10:00:00.000Z",
  ...over,
});
const agent = (
  id: string,
  name: string,
  over: Partial<LiveAgentSnapshot> = {},
): LiveAgentSnapshot => ({
  id,
  name,
  status: "active",
  seq: 100,
  activeRuns: [],
  activeRunCount: 0,
  lastRun: null,
  ...over,
});
const snapshot = (agents: LiveAgentSnapshot[]): LiveSnapshot => ({
  serverTime: "2026-12-17T10:00:00.000Z",
  accountSeq: 5,
  agents,
});

let current: LiveSnapshot;
let snapshotCalls = 0;

beforeEach(() => {
  FakeWebSocket.install();
  snapshotCalls = 0;
  current = snapshot([]);
  server.use(
    http.get(`${API}/agents`, () => HttpResponse.json([])),
    http.get(`${API}/telemetry/agents`, () => {
      snapshotCalls += 1;
      return HttpResponse.json(current);
    }),
  );
});
afterEach(() => FakeWebSocket.uninstall());

/** Opens the page's socket; the fake acknowledges its subscriptions like the API does. */
async function connect() {
  await waitFor(() =>
    expect(FakeWebSocket.instances.length).toBeGreaterThan(0),
  );
  const socket = FakeWebSocket.last();
  socket.autoAck = true;
  act(() => socket.open());
  await waitFor(() =>
    expect(socket.messages[0]).toMatchObject({
      event: "subscribe",
      data: { channel: "account" },
    }),
  );
  return socket;
}

const telemetry = (
  socket: FakeWebSocket,
  channel: "agent" | "account",
  data: Record<string, unknown>,
) => act(() => socket.receive({ event: "telemetry", channel, data }));

const state = (
  agentId: string,
  runId: string,
  to: string,
  seq: number,
  over: Record<string, unknown> = {},
) => ({
  type: "run.state",
  agentId,
  runId,
  seq,
  at: "2026-12-17T10:00:30.000Z",
  source: "manual",
  originAgentId: null,
  startedAt: "2026-12-17T10:00:00.000Z",
  state: to,
  previousState: null,
  reason: `now ${to}`,
  action: null,
  observation: null,
  iteration: 1,
  approval: null,
  blocked: null,
  ...over,
});

describe("Live agents page (spec 026)", () => {
  it("is in the menu and opens the page", async () => {
    const { user, router } = renderApp("/agents");
    await user.click(screen.getByRole("link", { name: "Live agents" }));
    expect(router.state.location.pathname).toBe("/live");
    expect(
      await main().findByRole("heading", { name: "Live agents" }),
    ).toBeVisible();
  });

  it("shows loading, then every agent with its name, status and current state (CA1, CA2)", async () => {
    current = snapshot([
      agent("00000000-0000-4000-8000-000000000001", "Alpha", {
        activeRuns: [
          run("r1", { state: "awaiting_approval", reason: "plan ready" }),
        ],
        activeRunCount: 1,
      }),
      agent("00000000-0000-4000-8000-000000000002", "Beta", {
        status: "inactive",
      }),
    ]);
    renderApp("/live");
    expect(
      main().getByRole("status", { name: "Loading agents" }),
    ).toBeInTheDocument();
    await connect();
    const list = await main().findByRole("list", { name: "Agents" });
    const [alpha, beta] = within(list).getAllByRole("listitem");
    expect(alpha).toHaveTextContent("Alpha");
    expect(alpha).toHaveTextContent("Active");
    expect(alpha).toHaveTextContent("Awaiting approval");
    expect(alpha).toHaveTextContent("plan ready");
    expect(beta).toHaveTextContent("Beta");
    expect(beta).toHaveTextContent("Inactive");
    expect(beta).toHaveTextContent("Idle");
    expect(
      main().getByRole("status", { name: "Connection" }),
    ).toHaveTextContent("Connected");
  });

  it("shows an empty state with the way to create an agent (CA2)", async () => {
    renderApp("/live");
    await connect();
    expect(await main().findByText("No agents yet")).toBeVisible();
    expect(main().getByRole("link", { name: /new agent/i })).toHaveAttribute(
      "href",
      "/agents/new",
    );
  });

  it("shows an error with Try again and never partial data (CA2)", async () => {
    server.use(
      http.get(`${API}/telemetry/agents`, () =>
        HttpResponse.json({ message: "boom" }, { status: 500 }),
      ),
    );
    const { user } = renderApp("/live");
    await connect();
    expect(
      await main().findByText("Live agents could not be loaded"),
    ).toBeVisible();
    expect(main().queryByRole("list", { name: "Agents" })).toBeNull();

    current = snapshot([
      agent("00000000-0000-4000-8000-000000000001", "Alpha"),
    ]);
    server.use(
      http.get(`${API}/telemetry/agents`, () => HttpResponse.json(current)),
    );
    await user.click(main().getByRole("button", { name: "Try again" }));
    await waitFor(() =>
      expect(FakeWebSocket.instances.length).toBeGreaterThan(1),
    );
    await connect();
    expect(await main().findByText("Alpha")).toBeVisible();
  });

  it("updates a row as events arrive, from any origin, without reloading (CA3, CA4, CA5)", async () => {
    const id = "00000000-0000-4000-8000-000000000001";
    current = snapshot([agent(id, "Alpha")]);
    renderApp("/live");
    const socket = await connect();
    await main().findByText("Alpha");
    const row = () => main().getAllByRole("listitem")[0] as HTMLElement;
    expect(row()).toHaveTextContent("Idle");

    telemetry(socket, "agent", {
      type: "run.started",
      agentId: id,
      runId: "r1",
      seq: 201,
      at: "2026-12-17T10:00:10.000Z",
      source: "webhook",
      originAgentId: null,
      startedAt: "2026-12-17T10:00:10.000Z",
    });
    telemetry(
      socket,
      "agent",
      state(id, "r1", "planning", 202, { source: "webhook" }),
    );
    telemetry(
      socket,
      "agent",
      state(id, "r1", "awaiting_approval", 203, {
        source: "webhook",
        approval: "pending",
      }),
    );
    expect(row()).toHaveTextContent("Awaiting approval");
    expect(row()).toHaveTextContent("Started by webhook");

    telemetry(
      socket,
      "agent",
      state(id, "r1", "perceiving", 204, { approval: "approved" }),
    );
    telemetry(
      socket,
      "agent",
      state(id, "r1", "acting", 205, {
        action: 'rag.search {"query":"refunds"}',
      }),
    );
    expect(row()).toHaveTextContent("Acting");
    expect(row()).toHaveTextContent('rag.search {"query":"refunds"}');

    telemetry(socket, "agent", state(id, "r1", "achieved", 206));
    // An older, repeated event does not reopen the run (CA9).
    telemetry(socket, "agent", state(id, "r1", "acting", 205));
    expect(row()).toHaveTextContent("Achieved");
  });

  it("shows a block with its stage and category and nothing else (CA6)", async () => {
    const id = "00000000-0000-4000-8000-000000000001";
    current = snapshot([agent(id, "Alpha")]);
    renderApp("/live");
    const socket = await connect();
    await main().findByText("Alpha");
    telemetry(
      socket,
      "agent",
      state(id, "r1", "blocked", 301, {
        blocked: { stage: "output", category: "credentials" },
      }),
    );
    const item = main().getAllByRole("listitem")[0] as HTMLElement;
    expect(item).toHaveTextContent("Blocked");
    expect(item).toHaveTextContent("blocked at output (credentials)");
  });

  it("reflects agents created, renamed and removed on the account channel (CA8)", async () => {
    const id = "00000000-0000-4000-8000-000000000001";
    current = snapshot([agent(id, "Alpha")]);
    renderApp("/live");
    const socket = await connect();
    await main().findByText("Alpha");

    const newId = "00000000-0000-4000-8000-000000000009";
    telemetry(socket, "account", {
      type: "agent.created",
      agentId: newId,
      seq: 10,
      at: "2026-12-17T10:01:00.000Z",
      name: "Zeta",
      status: "inactive",
    });
    expect(await main().findByText("Zeta")).toBeVisible();
    // The page subscribes to the new agent's own channel.
    await waitFor(() =>
      expect(
        FakeWebSocket.last().messages.some(
          (message) => message.data.agentId === newId,
        ),
      ).toBe(true),
    );

    telemetry(socket, "agent", {
      type: "agent.updated",
      agentId: id,
      seq: 400,
      at: "2026-12-17T10:02:00.000Z",
      name: "Alpha Prime",
      status: "inactive",
    });
    expect(main().getByText("Alpha Prime")).toBeVisible();
    telemetry(socket, "account", {
      type: "agent.removed",
      agentId: newId,
      seq: 11,
      at: "2026-12-17T10:03:00.000Z",
    });
    await waitFor(() => expect(main().queryByText("Zeta")).toBeNull());
  });

  it("shows reconnecting, then resynchronizes and does not lose a final state (CA14)", async () => {
    const id = "00000000-0000-4000-8000-000000000001";
    current = snapshot([
      agent(id, "Alpha", { activeRuns: [run("r1")], activeRunCount: 1 }),
    ]);
    renderApp("/live");
    const first = await connect();
    await main().findByText("Alpha");
    expect(main().getAllByRole("listitem")[0]).toHaveTextContent("Reasoning");

    act(() => first.serverClose(1006));
    expect(
      await main().findByRole("status", { name: "Connection" }),
    ).toHaveTextContent("Reconnecting");
    expect(main().getByText(/Showing the last known state/)).toBeVisible();

    // While it was down, the run finished.
    current = snapshot([
      agent(id, "Alpha", {
        seq: 500,
        lastRun: run("r1", { state: "achieved", reason: "done" }),
      }),
    ]);
    const callsBefore = snapshotCalls;
    await waitFor(() => expect(FakeWebSocket.instances.length).toBe(2), {
      timeout: 4000,
    });
    await connect();
    await waitFor(() =>
      expect(main().getAllByRole("listitem")[0]).toHaveTextContent("Achieved"),
    );
    expect(snapshotCalls).toBeGreaterThan(callsBefore);
    expect(
      main().getByRole("status", { name: "Connection" }),
    ).toHaveTextContent("Connected");
    // The stream starts over from the new subscription: one row, no duplicate.
    expect(main().getAllByRole("listitem")).toHaveLength(1);
  });

  it("goes to the login when the session ends (CA12)", async () => {
    current = snapshot([
      agent("00000000-0000-4000-8000-000000000001", "Alpha"),
    ]);
    const { router } = renderApp("/live");
    const socket = await connect();
    await main().findByText("Alpha");
    server.use(
      http.get(`${API}/telemetry/agents`, () =>
        HttpResponse.json({ message: "Unauthorized" }, { status: 401 }),
      ),
    );
    act(() => socket.serverClose(4401));
    expect(
      await screen.findByRole("heading", { name: "Sign in" }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/login");
  });

  it("closes the connection when the page goes away (CA15)", async () => {
    current = snapshot([
      agent("00000000-0000-4000-8000-000000000001", "Alpha"),
    ]);
    const { unmount } = renderApp("/live");
    const socket = await connect();
    await main().findByText("Alpha");
    unmount();
    expect(socket.closedByClient).toBe(true);
  });

  it("announces a run starting or ending, not every step (CA17)", async () => {
    const id = "00000000-0000-4000-8000-000000000001";
    current = snapshot([agent(id, "Alpha")]);
    renderApp("/live");
    const socket = await connect();
    await main().findByText("Alpha");
    const live = () => document.querySelector("[aria-live='polite']");
    expect(live()).toHaveTextContent("");

    telemetry(socket, "agent", state(id, "r1", "perceiving", 601));
    await waitFor(() => expect(live()).toHaveTextContent("Alpha: running"));
    telemetry(socket, "agent", state(id, "r1", "reasoning", 602));
    telemetry(socket, "agent", state(id, "r1", "acting", 603));
    expect(live()).toHaveTextContent("Alpha: running");
    telemetry(socket, "agent", state(id, "r1", "achieved", 604));
    await waitFor(() => expect(live()).toHaveTextContent("Alpha: achieved"));
    // The list is a list of named items a screen reader can walk.
    expect(main().getByRole("list", { name: "Agents" })).toBeInTheDocument();
    expect(main().getByRole("link", { name: "Alpha" })).toHaveAttribute(
      "href",
      `/agents/${id}`,
    );
  });
});
