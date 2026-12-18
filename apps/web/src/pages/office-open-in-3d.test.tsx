import { act, screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LiveAgentSnapshot, LiveSnapshot } from "@/lib/api/telemetry";
import { isWebGLAvailable } from "@/lib/office/webgl";
import { FakeWebSocket } from "@/test/fake-websocket";
import { makeAgent } from "@/test/factories";
import { renderApp } from "@/test/render";
import { API, server } from "@/test/server";

vi.mock("@/lib/office/webgl", () => ({
  isWebGLAvailable: vi.fn(() => true),
  readGpuName: vi.fn(() => null),
}));
vi.mock("@/components/office/office-canvas", () => ({
  default: () => <div data-office-canvas="" />,
}));

const A = "00000000-0000-4000-8000-0000000000a1";

const live = (id: string, name: string): LiveAgentSnapshot => ({
  id,
  name,
  status: "active",
  seq: 100,
  activeRuns: [],
  activeRunCount: 0,
  lastRun: null,
});
const snapshot = (agents: LiveAgentSnapshot[]): LiveSnapshot => ({
  serverTime: "2026-12-17T10:00:00.000Z",
  accountSeq: 5,
  agents,
});

let status: "active" | "draft";
let runBodies: unknown[];

beforeEach(() => {
  FakeWebSocket.install();
  vi.mocked(isWebGLAvailable).mockReturnValue(true);
  localStorage.clear();
  sessionStorage.clear();
  status = "active";
  runBodies = [];
  server.use(
    http.get(`${API}/agents`, () => HttpResponse.json([])),
    http.get(`${API}/telemetry/agents`, () =>
      HttpResponse.json(snapshot([live(A, "Alpha")])),
    ),
    http.get(`${API}/agents/:id`, ({ params }) =>
      HttpResponse.json(makeAgent({ id: String(params.id), status })),
    ),
    http.get(`${API}/agents/:id/runs`, () => HttpResponse.json([])),
    http.post(`${API}/agents/${A}/run`, async ({ request }) => {
      runBodies.push(await request.json());
      return HttpResponse.json({ output: "Done in 3D." });
    }),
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
}

describe("open in 3D toggle (spec 033)", () => {
  it("is off by default and runs on the page when off (CA1, CA4)", async () => {
    const { user, router } = renderApp(`/agents/${A}`);
    const toggle = await screen.findByRole("switch", { name: "Open in 3D" });
    expect(toggle).not.toBeChecked();
    await user.type(
      await screen.findByLabelText("Ask the agent something"),
      "hello",
    );
    await user.click(screen.getByRole("button", { name: "Run agent" }));
    expect(await screen.findByText("Done in 3D.")).toBeVisible();
    expect(router.state.location.pathname).toBe(`/agents/${A}`);
    expect(runBodies).toHaveLength(1);
  });

  it("remembers the choice in this browser (CA4, CA8)", async () => {
    const first = renderApp(`/agents/${A}`);
    await first.user.click(
      await screen.findByRole("switch", { name: "Open in 3D" }),
    );
    expect(localStorage.getItem("almanac.office.openIn3d")).toBe("1");
    first.unmount();
    renderApp(`/agents/${A}`);
    expect(
      await screen.findByRole("switch", { name: "Open in 3D" }),
    ).toBeChecked();
  });

  it("typing stays; sending goes to the office and runs there once (CA2, CA3)", async () => {
    localStorage.setItem("almanac.office.openIn3d", "1");
    const { user, router } = renderApp(`/agents/${A}`);
    await user.type(
      await screen.findByLabelText("Ask the agent something"),
      "summarise",
    );
    expect(router.state.location.pathname).toBe(`/agents/${A}`);
    expect(runBodies).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Run agent" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/office"));
    expect(router.state.location.search).toBe(`?agent=${A}`);
    expect(router.state.location.search).not.toContain("summarise");
    await connect();
    const panel = await screen.findByRole("complementary", {
      name: "Alpha details",
    });
    expect(await within(panel).findByText("Done in 3D.")).toBeVisible();
    expect(runBodies).toEqual([
      expect.objectContaining({ input: "summarise" }),
    ]);
    expect(sessionStorage.getItem("almanac.office.handoff")).toBeNull();
  });

  it("does not run again on reload (CA3)", async () => {
    const { unmount } = renderApp(`/office?agent=${A}`);
    await connect();
    await screen.findByRole("complementary", { name: "Alpha details" });
    unmount();
    FakeWebSocket.uninstall();
    FakeWebSocket.install();
    renderApp(`/office?agent=${A}`);
    await connect();
    await screen.findByRole("complementary", { name: "Alpha details" });
    expect(runBodies).toHaveLength(0);
  });

  it("warns for an unknown agent and selects nothing (CA5)", async () => {
    renderApp("/office?agent=00000000-0000-4000-8000-00000000ffff");
    await connect();
    expect(
      await screen.findByText("That agent is not available."),
    ).toBeVisible();
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
  });

  it("shows the guardrail error in the office panel and starts no run (CA6)", async () => {
    status = "draft";
    sessionStorage.setItem(
      "almanac.office.handoff",
      JSON.stringify({ agentId: A, input: "go" }),
    );
    renderApp(`/office?agent=${A}`);
    await connect();
    const panel = await screen.findByRole("complementary", {
      name: "Alpha details",
    });
    expect(
      (await within(panel).findAllByText("Only active agents can run.")).length,
    ).toBeGreaterThan(0);
    expect(runBodies).toHaveLength(0);
  });

  it("runs on the page with a notice when WebGL is missing (CA7)", async () => {
    vi.mocked(isWebGLAvailable).mockReturnValue(false);
    localStorage.setItem("almanac.office.openIn3d", "1");
    const { user, router } = renderApp(`/agents/${A}`);
    expect(
      await screen.findByText(
        "3D is not available in this browser, so the run stays on this page.",
      ),
    ).toBeVisible();
    await user.type(
      await screen.findByLabelText("Ask the agent something"),
      "hello",
    );
    await user.click(screen.getByRole("button", { name: "Run agent" }));
    expect(await screen.findByText("Done in 3D.")).toBeVisible();
    expect(router.state.location.pathname).toBe(`/agents/${A}`);
  });
});
