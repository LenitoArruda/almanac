import { screen, within } from "@testing-library/react";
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

const FACTS = [
  { key: "color", value: "blue", updatedAt: "2026-12-14T10:00:00.000Z" },
  { key: "city", value: "Recife\nPE", updatedAt: "2026-12-13T09:30:00.000Z" },
];

describe("agent detail: Memory section (spec 012)", () => {
  it("lists the saved facts with key, value and update date, read-only (CA21)", async () => {
    const agent = serve(
      makeAgent({ executionMode: "loop", tools: ["memory.save"] }),
    );
    server.use(
      http.get(`${API}/agents/${agent.id}/memory`, () =>
        HttpResponse.json(FACTS),
      ),
    );
    renderApp(`/agents/${agent.id}`);
    const section = (
      await screen.findByRole("heading", { name: "Memory" })
    ).closest("section") as HTMLElement;
    expect(await within(section).findByText("color")).toBeInTheDocument();
    expect(within(section).getByText("blue")).toBeInTheDocument();
    expect(within(section).getByText("city")).toBeInTheDocument();
    expect(within(section).getByText(/Recife/)).toBeInTheDocument();
    expect(
      within(section).getByText(/Updated Dec 14, 2026.*UTC/),
    ).toBeInTheDocument();
    expect(within(section).getByText("2")).toBeInTheDocument();
    // No way to edit or delete facts from the console in this version.
    expect(
      within(section).queryByRole("button", { name: /delete|edit|add|save/i }),
    ).not.toBeInTheDocument();
    expect(within(section).queryByRole("textbox")).not.toBeInTheDocument();
    expect(
      within(section).queryByText(/not enabled for this agent/),
    ).not.toBeInTheDocument();
  });

  it("explains how to start using memory when nothing is saved yet", async () => {
    const agent = serve();
    server.use(
      http.get(`${API}/agents/${agent.id}/memory`, () => HttpResponse.json([])),
    );
    renderApp(`/agents/${agent.id}`);
    expect(await screen.findByText(/Nothing saved yet/)).toHaveTextContent(
      /Enable memory\.save.*Loop mode/,
    );
  });

  it("warns that saved facts are unused while the memory tools are off", async () => {
    const agent = serve(makeAgent({ executionMode: "loop", tools: [] }));
    server.use(
      http.get(`${API}/agents/${agent.id}/memory`, () =>
        HttpResponse.json(FACTS),
      ),
    );
    renderApp(`/agents/${agent.id}`);
    expect(
      await screen.findByText(/Memory tools are not enabled/),
    ).toBeInTheDocument();
    expect(screen.getByText("color")).toBeInTheDocument();
  });

  it("reminds that memory only works in Loop mode", async () => {
    const agent = serve(
      makeAgent({ executionMode: "single_shot", tools: ["memory.recall"] }),
    );
    server.use(
      http.get(`${API}/agents/${agent.id}/memory`, () => HttpResponse.json([])),
    );
    renderApp(`/agents/${agent.id}`);
    expect(
      await screen.findByText(/only used in Loop mode/),
    ).toBeInTheDocument();
  });

  it("shows an error and reloads with Refresh", async () => {
    const agent = serve();
    let calls = 0;
    server.use(
      http.get(`${API}/agents/${agent.id}/memory`, () => {
        calls += 1;
        return calls === 1
          ? HttpResponse.json({ message: "boom" }, { status: 500 })
          : HttpResponse.json(FACTS);
      }),
    );
    const { user } = renderApp(`/agents/${agent.id}`);
    expect(
      await screen.findByText(/Memory could not be loaded/),
    ).toBeInTheDocument();
    const section = screen
      .getByRole("heading", { name: "Memory" })
      .closest("section") as HTMLElement;
    await user.click(within(section).getByRole("button", { name: "Refresh" }));
    expect(await within(section).findByText("blue")).toBeInTheDocument();
  });
});
