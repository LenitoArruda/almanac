import { screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isWebGLAvailable } from "@/lib/office/webgl";
import { FakeWebSocket } from "@/test/fake-websocket";
import { renderApp } from "@/test/render";
import { API, server } from "@/test/server";

const loaded = vi.hoisted(() => ({ three: 0 }));

vi.mock("three", () => {
  loaded.three += 1;
  return {};
});
vi.mock("@/lib/office/webgl", () => ({
  isWebGLAvailable: vi.fn(() => false),
  readGpuName: vi.fn(() => null),
}));

beforeEach(() => {
  FakeWebSocket.install();
  server.use(
    http.get(`${API}/agents`, () => HttpResponse.json([])),
    http.get(`${API}/telemetry/agents`, () =>
      HttpResponse.json({
        serverTime: "2026-12-17T10:00:00.000Z",
        accountSeq: 0,
        agents: [],
      }),
    ),
  );
});
afterEach(() => FakeWebSocket.uninstall());

describe("3D assets load on demand (spec 027, CA12)", () => {
  it("does not load Three.js for the rest of the console", async () => {
    const { user } = renderApp("/agents");
    await screen.findByRole("link", { name: "3D office" });
    await user.click(screen.getByRole("link", { name: "Live agents" }));
    await screen.findByRole("heading", { name: "Live agents" });
    expect(loaded.three).toBe(0);
  });

  it("does not load it either when the browser has no WebGL", async () => {
    vi.mocked(isWebGLAvailable).mockReturnValue(false);
    renderApp("/office");
    await waitFor(() =>
      expect(screen.getByText(/3D is not available/)).toBeVisible(),
    );
    expect(loaded.three).toBe(0);
  });
});
