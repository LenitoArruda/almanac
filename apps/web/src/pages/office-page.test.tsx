import { act, screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentRun } from "@/lib/api/types";
import type {
  LiveAgentSnapshot,
  LiveRunView,
  LiveSnapshot,
} from "@/lib/api/telemetry";
import { isWebGLAvailable } from "@/lib/office/webgl";
import { FakeWebSocket } from "@/test/fake-websocket";
import { makeAgent } from "@/test/factories";
import { renderApp } from "@/test/render";
import { API, server } from "@/test/server";

vi.mock("@/lib/office/webgl", () => ({
  isWebGLAvailable: vi.fn(() => true),
  readGpuName: vi.fn(() => null),
}));

/** The canvas is not testable in jsdom: this stand-in exposes what the scene receives. */
vi.mock("@/components/office/office-canvas", () => ({
  default: ({
    robots,
    selectedId,
    onSelect,
    quality,
  }: {
    robots: { id: string; name: string; appearance: { label: string } }[];
    selectedId: string | null;
    onSelect: (id: string | null) => void;
    quality: { level: string };
  }) => (
    <div
      data-office-canvas=""
      data-quality={quality.level}
      data-selected={selectedId ?? ""}
    >
      <ul aria-label="Robots">
        {robots.map((r) => (
          <li key={r.id}>
            <button onClick={() => onSelect(r.id)}>
              {r.name}: {r.appearance.label}
            </button>
          </li>
        ))}
      </ul>
      <button onClick={() => onSelect(null)}>Floor</button>
    </div>
  ),
}));

const A = "00000000-0000-4000-8000-0000000000a1";
const B = "00000000-0000-4000-8000-0000000000a2";

const now = () => new Date().toISOString();
const view = (id: string, over: Partial<LiveRunView> = {}): LiveRunView => ({
  runId: id,
  source: "manual",
  originAgentId: null,
  state: "reasoning",
  reason: "deciding the next step",
  action: null,
  observation: null,
  iteration: 2,
  approval: null,
  blocked: null,
  startedAt: now(),
  updatedAt: now(),
  ...over,
});
const live = (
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

const record = (over: Partial<AgentRun> = {}): AgentRun => ({
  id: "r1",
  agentId: A,
  source: "manual",
  originAgentId: null,
  originAgentName: null,
  conversationId: null,
  status: "running",
  input: "go",
  output: null,
  error: null,
  durationMs: 1200,
  createdAt: now(),
  objective: "Summarise the open issues",
  state: "reasoning",
  iterations: 2,
  transitions: [
    {
      from: null,
      to: "perceiving",
      reason: "reading the inbox",
      at: now(),
      iteration: 1,
    },
    {
      from: "perceiving",
      to: "acting",
      reason: "calling a tool",
      at: now(),
      iteration: 2,
      action: { tool: "github.list_issues", args: { repo: "x" } },
      observation: "12 issues",
    },
  ],
  plan: null,
  approvalDecision: null,
  decidedAt: null,
  rejectionReason: null,
  inputTokens: 1200,
  outputTokens: 300,
  tokensEstimated: false,
  ...over,
});

let current: LiveSnapshot;
let runs: AgentRun[];

beforeEach(() => {
  FakeWebSocket.install();
  vi.mocked(isWebGLAvailable).mockReturnValue(true);
  localStorage.clear();
  current = snapshot([]);
  runs = [];
  server.use(
    http.get(`${API}/agents`, () => HttpResponse.json([])),
    http.get(`${API}/telemetry/agents`, () => HttpResponse.json(current)),
    http.get(`${API}/agents/:id`, ({ params }) =>
      HttpResponse.json(
        makeAgent({
          id: String(params.id),
          description: "Triage helper",
          model: "openai/gpt-4.1-mini",
          executionMode: "loop",
          maxIterations: 8,
          tools: ["github.list_issues"],
        }),
      ),
    ),
    http.get(`${API}/agents/:id/runs`, () => HttpResponse.json(runs)),
  );
});
afterEach(() => FakeWebSocket.uninstall());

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

const stateEvent = (agentId: string, to: string, seq: number) => ({
  type: "run.state",
  agentId,
  runId: "r1",
  seq,
  at: now(),
  source: "manual",
  originAgentId: null,
  startedAt: now(),
  state: to,
  previousState: null,
  reason: `now ${to}`,
  action: null,
  observation: null,
  iteration: 3,
  approval: null,
  blocked: null,
});

const robot = (name: string) =>
  screen.findByRole("button", { name: new RegExp(`^${name}:`) });

describe("3D office page (spec 027)", () => {
  it("is in the menu and opens full screen, outside the console shell", async () => {
    const { user, router } = renderApp("/agents");
    await user.click(screen.getByRole("link", { name: "3D office" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/office"));
    expect(
      await screen.findByRole("heading", { name: "3D office", hidden: true }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Main" })).toBeNull();
    expect(screen.getByRole("link", { name: "Console" })).toHaveAttribute(
      "href",
      "/agents",
    );
  });

  it("puts exactly one robot per agent in the scene, with its name and state (CA1, CA2)", async () => {
    current = snapshot([
      live(A, "Alpha", {
        activeRuns: [view("r1", { state: "acting" })],
        activeRunCount: 1,
      }),
      live(B, "Beta", { status: "inactive" }),
    ]);
    renderApp("/office");
    await connect();
    const robots = await screen.findByRole("list", { name: "Robots" });
    const items = await within(robots).findAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("Alpha: Acting");
    expect(items[1]).toHaveTextContent("Beta: Asleep");
  });

  it("changes a robot's look as the state changes, and adds, renames and removes robots live (CA3, CA4)", async () => {
    current = snapshot([live(A, "Alpha")]);
    renderApp("/office");
    const socket = await connect();
    expect(await robot("Alpha")).toHaveTextContent("Alpha: Asleep");

    telemetry(socket, "agent", stateEvent(A, "reasoning", 200));
    expect(await robot("Alpha")).toHaveTextContent("Alpha: Reasoning");
    telemetry(socket, "agent", stateEvent(A, "acting", 201));
    expect(await robot("Alpha")).toHaveTextContent("Alpha: Acting");

    telemetry(socket, "account", {
      type: "agent.created",
      agentId: B,
      seq: 300,
      at: now(),
      name: "Beta",
      status: "active",
    });
    expect(await robot("Beta")).toBeVisible();

    telemetry(socket, "agent", {
      type: "agent.updated",
      agentId: B,
      seq: 400,
      at: new Date(Date.now() + 1000).toISOString(),
      name: "Beta 2",
      status: "inactive",
    });
    expect(await robot("Beta 2")).toHaveTextContent("Asleep");

    telemetry(socket, "agent", {
      type: "agent.removed",
      agentId: B,
      seq: 500,
      at: now(),
    });
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /^Beta 2:/ })).toBeNull(),
    );
  });

  it("opens the details of a robot on click and shows them live (CA6)", async () => {
    current = snapshot([
      live(A, "Alpha", { activeRuns: [view("r1")], activeRunCount: 1 }),
      live(B, "Beta"),
    ]);
    runs = [
      record({
        id: "r0",
        status: "succeeded",
        createdAt: "2026-12-16T10:00:00.000Z",
        output: "x".repeat(900),
      }),
      record(),
    ];
    const { user } = renderApp("/office");
    const socket = await connect();
    await user.click(await robot("Alpha"));

    const panel = await screen.findByRole("complementary", {
      name: "Alpha details",
    });
    expect(within(panel).getByRole("heading", { name: "Alpha" })).toBeVisible();
    expect(within(panel).getAllByText("Reasoning").length).toBeGreaterThan(0);
    expect(within(panel).getByTestId("live-step")).toHaveTextContent(
      "deciding the next step",
    );
    expect(await within(panel).findByText("2 of 8")).toBeVisible();
    expect(within(panel).getByText("Manual")).toBeVisible();
    expect(await within(panel).findByText("1,500 tokens")).toBeVisible();
    expect(within(panel).getByText("Summarise the open issues")).toBeVisible();
    expect(within(panel).getByText("openai/gpt-4.1-mini")).toBeVisible();
    expect(within(panel).getByText("Triage helper")).toBeVisible();
    expect(
      within(panel).getByRole("list", { name: "Enabled tools" }),
    ).toHaveTextContent("github.list_issues");
    const timeline = within(panel).getByRole("list", { name: "Run timeline" });
    expect(within(timeline).getAllByRole("listitem")).toHaveLength(2);
    expect(timeline).toHaveTextContent("github.list_issues");
    expect(timeline).toHaveTextContent("Observation: 12 issues");
    // The last result is cut and points to the run history.
    const result = within(panel).getByRole("region", { name: "Last result" });
    expect(result.textContent).toContain("…");
    expect(result.textContent?.length).toBeLessThan(700);
    expect(
      within(panel).getByRole("link", { name: /run history/ }),
    ).toHaveAttribute("href", `/agents/${A}`);

    // Live while open
    telemetry(socket, "agent", {
      ...stateEvent(A, "observing", 300),
      reason: "reading the answer",
    });
    await waitFor(() =>
      expect(within(panel).getByTestId("live-step")).toHaveTextContent(
        "reading the answer",
      ),
    );

    // Another robot replaces the content
    await user.click(await robot("Beta"));
    expect(
      await screen.findByRole("complementary", { name: "Beta details" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("complementary", { name: "Alpha details" }),
    ).toBeNull();
  });

  it("closes the panel with the button, Esc, a click outside and a click on the floor (CA6)", async () => {
    current = snapshot([live(A, "Alpha")]);
    const { user } = renderApp("/office");
    await connect();
    const open = async () => {
      await user.click(await robot("Alpha"));
      return screen.findByRole("complementary", { name: "Alpha details" });
    };
    await open();
    await user.click(screen.getByRole("button", { name: "Close details" }));
    expect(screen.queryByRole("complementary")).toBeNull();

    await open();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("complementary")).toBeNull();

    await open();
    await user.click(document.body);
    expect(screen.queryByRole("complementary")).toBeNull();

    await open();
    await user.click(screen.getByRole("button", { name: "Floor" }));
    expect(screen.queryByRole("complementary")).toBeNull();
  });

  it("closes the panel and says so when the selected agent is removed (CA7)", async () => {
    current = snapshot([live(A, "Alpha"), live(B, "Beta")]);
    const { user } = renderApp("/office");
    const socket = await connect();
    await user.click(await robot("Alpha"));
    await screen.findByRole("complementary", { name: "Alpha details" });

    telemetry(socket, "agent", {
      type: "agent.removed",
      agentId: A,
      seq: 500,
      at: now(),
    });
    await waitFor(() => expect(screen.queryByRole("complementary")).toBeNull());
    expect(await screen.findByText("Alpha was removed.")).toBeVisible();
  });

  it("keeps the selection and the panel when the quality changes, and remembers the choice (CA13)", async () => {
    current = snapshot([live(A, "Alpha")]);
    const { user } = renderApp("/office");
    await connect();
    await user.click(await robot("Alpha"));
    await screen.findByRole("complementary", { name: "Alpha details" });

    await user.selectOptions(
      screen.getByRole("combobox", { name: "Quality" }),
      "low",
    );
    expect(document.querySelector("[data-office-canvas]")).toHaveAttribute(
      "data-quality",
      "low",
    );
    expect(document.querySelector("[data-office-canvas]")).toHaveAttribute(
      "data-selected",
      A,
    );
    expect(
      screen.getByRole("complementary", { name: "Alpha details" }),
    ).toBeVisible();
    expect(localStorage.getItem("office-quality")).toBe("low");
  });

  it("shows the empty office with the way to create an agent, and the error with Try again (CA9)", async () => {
    const { unmount } = renderApp("/office");
    await connect();
    expect(await screen.findByText("The office is empty")).toBeVisible();
    expect(screen.getByRole("link", { name: /new agent/i })).toHaveAttribute(
      "href",
      "/agents/new",
    );
    unmount();

    FakeWebSocket.install();
    server.use(
      http.get(`${API}/telemetry/agents`, () =>
        HttpResponse.json({ message: "boom" }, { status: 500 }),
      ),
    );
    const { user } = renderApp("/office");
    await connect();
    expect(
      await screen.findByText("The office could not be loaded"),
    ).toBeVisible();
    current = snapshot([live(A, "Alpha")]);
    server.use(
      http.get(`${API}/telemetry/agents`, () => HttpResponse.json(current)),
    );
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() =>
      expect(FakeWebSocket.instances.length).toBeGreaterThan(1),
    );
    await connect();
    expect(await robot("Alpha")).toBeVisible();
  });
});

describe("3D office page without WebGL (spec 027, CA8)", () => {
  beforeEach(() => vi.mocked(isWebGLAvailable).mockReturnValue(false));

  it("warns and lists the agents live, with details reachable by keyboard", async () => {
    current = snapshot([
      live(A, "Alpha", { activeRuns: [view("r1")], activeRunCount: 1 }),
      live(B, "Beta"),
    ]);
    const { user } = renderApp("/office");
    const socket = await connect();
    expect(screen.getByText(/3D is not available/)).toBeVisible();
    const list = await screen.findByRole("list", { name: "Agents" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(screen.queryByRole("list", { name: "Robots" })).toBeNull();

    telemetry(socket, "agent", stateEvent(A, "acting", 300));
    await waitFor(() =>
      expect(within(list).getAllByRole("listitem")[0]).toHaveTextContent(
        "Acting",
      ),
    );

    const details = screen.getByRole("button", { name: "Details for Alpha" });
    details.focus();
    await user.keyboard("{Enter}");
    const panel = await screen.findByRole("complementary", {
      name: "Alpha details",
    });
    expect(panel).toBeVisible();
    await waitFor(() =>
      expect(
        within(panel).getByRole("heading", { name: "Alpha" }),
      ).toHaveFocus(),
    );

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("complementary")).toBeNull();
    await waitFor(() => expect(details).toHaveFocus());
  });
});
