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

/** The canvas is not testable in jsdom: this stand-in exposes selection and key capture. */
vi.mock("@/components/office/office-canvas", () => ({
  default: ({
    robots,
    onSelect,
  }: {
    robots: { id: string; name: string; appearance: { label: string } }[];
    onSelect: (id: string | null) => void;
  }) => (
    <div
      data-office-canvas=""
      onKeyDown={() => {
        (window as unknown as { __sceneKeys: number }).__sceneKeys += 1;
      }}
    >
      <ul aria-label="Robots">
        {robots.map((r) => (
          <li key={r.id}>
            <button onClick={() => onSelect(r.id)}>{r.name}:</button>
          </li>
        ))}
      </ul>
    </div>
  ),
}));

const A = "00000000-0000-4000-8000-0000000000a1";
const B = "00000000-0000-4000-8000-0000000000a2";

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

let status: Record<string, "active" | "draft">;

beforeEach(() => {
  FakeWebSocket.install();
  vi.mocked(isWebGLAvailable).mockReturnValue(true);
  localStorage.clear();
  (window as unknown as { __sceneKeys: number }).__sceneKeys = 0;
  status = { [A]: "active", [B]: "active" };
  server.use(
    http.get(`${API}/agents`, () => HttpResponse.json([])),
    http.get(`${API}/telemetry/agents`, () =>
      HttpResponse.json(snapshot([live(A, "Alpha"), live(B, "Beta")])),
    ),
    http.get(`${API}/agents/:id`, ({ params }) =>
      HttpResponse.json(
        makeAgent({
          id: String(params.id),
          status: status[String(params.id)] ?? "active",
        }),
      ),
    ),
    http.get(`${API}/agents/:id/runs`, () => HttpResponse.json([])),
  );
});
afterEach(() => FakeWebSocket.uninstall());

async function open(user: ReturnType<typeof renderApp>["user"], name: string) {
  await waitFor(() =>
    expect(FakeWebSocket.instances.length).toBeGreaterThan(0),
  );
  const socket = FakeWebSocket.last();
  socket.autoAck = true;
  act(() => socket.open());
  await user.click(await screen.findByRole("button", { name: `${name}:` }));
  return screen.findByRole("complementary", { name: `${name} details` });
}

describe("prompt in the 3D office panel (spec 032)", () => {
  it("runs the selected agent and shows the answer in the panel (CA1)", async () => {
    let body: unknown;
    server.use(
      http.post(`${API}/agents/${A}/run`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ output: "Four issues are open." });
      }),
    );
    const { user } = renderApp("/office");
    const panel = await open(user, "Alpha");
    await user.type(
      await within(panel).findByLabelText("Ask the agent something"),
      "summarise",
    );
    await user.click(within(panel).getByRole("button", { name: "Run agent" }));
    expect(
      await within(panel).findByText("Four issues are open."),
    ).toBeVisible();
    expect(body).toMatchObject({ input: "summarise" });
  });

  it("disables the field for an agent that is not active and says why (CA2)", async () => {
    status[A] = "draft";
    const { user } = renderApp("/office");
    const panel = await open(user, "Alpha");
    expect(
      await within(panel).findByLabelText("Ask the agent something"),
    ).toBeDisabled();
    expect(
      within(panel).getByText("Only active agents can run."),
    ).toBeVisible();
    expect(
      within(panel).getByRole("button", { name: "Run agent" }),
    ).toBeDisabled();
  });

  it("shows the plan and asks for a decision (CA3)", async () => {
    server.use(
      http.post(`${API}/agents/${A}/run`, () =>
        HttpResponse.json(
          { runId: "run-9", status: "awaiting_approval", plan: "1. Answer." },
          { status: 202 },
        ),
      ),
      http.post(`${API}/agents/${A}/runs/run-9/approve`, () =>
        HttpResponse.json({ output: "Approved answer." }),
      ),
    );
    const { user } = renderApp("/office");
    const panel = await open(user, "Alpha");
    await user.type(
      await within(panel).findByLabelText("Ask the agent something"),
      "go",
    );
    await user.click(within(panel).getByRole("button", { name: "Run agent" }));
    expect(await within(panel).findByText("Answer.")).toBeVisible();
    await user.click(within(panel).getByRole("button", { name: "Approve" }));
    expect(await within(panel).findByText("Approved answer.")).toBeVisible();
  });

  it("shows the guardrail error and lets the user try again (CA4, CA8)", async () => {
    let calls = 0;
    server.use(
      http.post(`${API}/agents/${A}/run`, () => {
        calls += 1;
        return calls === 1
          ? HttpResponse.json(
              {
                message: "Your request was blocked by the platform guardrails.",
              },
              { status: 422 },
            )
          : HttpResponse.json({ output: "Second time works." });
      }),
    );
    const { user } = renderApp("/office");
    const panel = await open(user, "Alpha");
    const field = await within(panel).findByLabelText(
      "Ask the agent something",
    );
    await user.type(field, "bad");
    await user.click(within(panel).getByRole("button", { name: "Run agent" }));
    expect(
      await within(panel).findByText(/blocked by the platform guardrails/),
    ).toBeVisible();
    await user.type(
      within(panel).getByLabelText("Ask the agent something"),
      "again",
    );
    await user.click(within(panel).getByRole("button", { name: "Run agent" }));
    expect(await within(panel).findByText("Second time works.")).toBeVisible();
  });

  it("keeps each agent's text when the selection changes and never mixes them (CA7)", async () => {
    const bodies: string[] = [];
    server.use(
      http.post(`${API}/agents/:id/run`, async ({ params, request }) => {
        const body = (await request.json()) as { input: string };
        bodies.push(`${String(params.id)}:${body.input}`);
        return HttpResponse.json({ output: "ok" });
      }),
    );
    const { user } = renderApp("/office");
    const alpha = await open(user, "Alpha");
    await user.type(
      await within(alpha).findByLabelText("Ask the agent something"),
      "for alpha",
    );
    await user.click(await screen.findByRole("button", { name: "Beta:" }));
    const beta = await screen.findByRole("complementary", {
      name: "Beta details",
    });
    const betaField = await within(beta).findByLabelText(
      "Ask the agent something",
    );
    expect(betaField).toHaveValue("");
    await user.type(betaField, "for beta");

    await user.click(screen.getByRole("button", { name: "Alpha:" }));
    const again = await screen.findByRole("complementary", {
      name: "Alpha details",
    });
    const alphaField = await within(again).findByLabelText(
      "Ask the agent something",
    );
    expect(alphaField).toHaveValue("for alpha");
    await user.click(within(again).getByRole("button", { name: "Run agent" }));
    await within(again).findByText("ok");
    expect(bodies).toEqual([`${A}:for alpha`]);
  });

  it("keeps the text after closing the panel and opening the agent again (CA7)", async () => {
    const { user } = renderApp("/office");
    const panel = await open(user, "Alpha");
    await user.type(
      await within(panel).findByLabelText("Ask the agent something"),
      "draft",
    );
    await user.click(screen.getByRole("button", { name: "Close details" }));
    expect(screen.queryByRole("complementary")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Alpha:" }));
    expect(await screen.findByLabelText("Ask the agent something")).toHaveValue(
      "draft",
    );
  });

  it("does not reach the scene while typing, and Esc leaves the field before closing (CA6)", async () => {
    const { user } = renderApp("/office");
    const panel = await open(user, "Alpha");
    const field = await within(panel).findByLabelText(
      "Ask the agent something",
    );
    await user.click(field);
    await user.keyboard("wasd+-0{ArrowLeft}");
    expect(field).toHaveValue("wasd+-0");
    expect((window as unknown as { __sceneKeys: number }).__sceneKeys).toBe(0);

    await user.keyboard("{Escape}");
    expect(field).not.toHaveFocus();
    expect(
      screen.getByRole("complementary", { name: "Alpha details" }),
    ).toBeVisible();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("complementary")).toBeNull();
  });
});
