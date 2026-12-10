import { screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { makeAgent } from "@/test/factories";
import { renderApp } from "@/test/render";
import { API, server } from "@/test/server";

function serve(agent = makeAgent()) {
  server.use(
    http.get(`${API}/agents`, () => HttpResponse.json([agent])),
    http.get(`${API}/agents/${agent.id}`, () => HttpResponse.json(agent)),
    http.get(`${API}/agents/${agent.id}/runs`, () => HttpResponse.json([])),
  );
  return agent;
}

describe("status toggle", () => {
  it("activates a draft agent in place with a status-only PATCH", async () => {
    const agent = serve(makeAgent({ status: "draft" }));
    let body: unknown;
    server.use(
      http.patch(`${API}/agents/${agent.id}`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ ...agent, status: "active" });
      }),
    );
    const { user, router } = renderApp(`/agents/${agent.id}`);
    const toggle = await screen.findByRole("switch", { name: "Active" });
    expect(toggle).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Run agent" })).toBeDisabled();

    await user.click(toggle);
    await waitFor(() =>
      expect(screen.getByRole("switch", { name: "Active" })).toBeChecked(),
    );
    expect(body).toEqual({ status: "active" });
    expect(router.state.location.pathname).toBe(`/agents/${agent.id}`);
    expect(await screen.findByText("Agent activated")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run agent" })).toBeEnabled();
  });

  it("deactivates an active agent", async () => {
    const agent = serve(makeAgent({ status: "active" }));
    let body: unknown;
    server.use(
      http.patch(`${API}/agents/${agent.id}`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ ...agent, status: "draft" });
      }),
    );
    const { user } = renderApp(`/agents/${agent.id}`);
    await user.click(await screen.findByRole("switch", { name: "Active" }));
    await waitFor(() =>
      expect(screen.getByRole("switch", { name: "Active" })).not.toBeChecked(),
    );
    expect(body).toEqual({ status: "draft" });
    expect(await screen.findByText("Agent deactivated")).toBeInTheDocument();
  });

  it("keeps the previous state and reports an error when the update fails", async () => {
    const agent = serve(makeAgent({ status: "draft" }));
    server.use(
      http.patch(`${API}/agents/${agent.id}`, () => HttpResponse.error()),
    );
    const { user } = renderApp(`/agents/${agent.id}`);
    await user.click(await screen.findByRole("switch", { name: "Active" }));
    expect(
      await screen.findByText(/Could not change the status/),
    ).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Active" })).not.toBeChecked();
  });
});

describe("run panel visibility by trigger", () => {
  it("is hidden when the agent has a schedule (cron) trigger", async () => {
    const agent = serve(
      makeAgent({
        status: "active",
        trigger: { cron: { enabled: true, expression: "*/15 * * * *" } },
      }),
    );
    renderApp(`/agents/${agent.id}`);
    await screen.findByRole("switch", { name: "Active" });
    expect(
      screen.queryByRole("button", { name: "Run agent" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText("Ask the agent something"),
    ).not.toBeInTheDocument();
    expect(
      await screen.findByRole("heading", { name: "Run history" }),
    ).toBeInTheDocument();
  });

  it("is still shown for webhook-only and trigger-less agents", async () => {
    const hooked = serve(
      makeAgent({
        status: "active",
        trigger: { webhook: { enabled: true, token: "t" } },
      }),
    );
    const first = renderApp(`/agents/${hooked.id}`);
    expect(
      await screen.findByRole("button", { name: "Run agent" }),
    ).toBeInTheDocument();
    first.unmount();

    const plain = serve(makeAgent({ status: "active" }));
    renderApp(`/agents/${plain.id}`);
    expect(
      await screen.findByRole("button", { name: "Run agent" }),
    ).toBeInTheDocument();
  });
});
