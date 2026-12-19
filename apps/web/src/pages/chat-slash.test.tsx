import { screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { makeAgent } from "@/test/factories";
import { renderApp } from "@/test/render";
import { API, server } from "@/test/server";

type Sent = { input: string; agentId?: string };

const reviewer = makeAgent({
  id: "11111111-1111-4111-8111-111111111111",
  name: "Code Reviewer",
  description: "Reviews pull requests",
  status: "active",
});
const analyst = makeAgent({
  id: "22222222-2222-4222-8222-222222222222",
  name: "Análise de Dados",
  description: null,
  status: "active",
});
const draft = makeAgent({
  id: "33333333-3333-4333-8333-333333333333",
  name: "Draft Agent",
  status: "draft",
});

function sse(events: object[]): Response {
  const body = events
    .map(
      (event) =>
        `event: ${(event as { type: string }).type}\ndata: ${JSON.stringify(event)}\n\n`,
    )
    .join("");
  return new HttpResponse(body, {
    headers: { "Content-Type": "text/event-stream" },
  });
}

function mockAgents(list = [reviewer, analyst, draft]) {
  server.use(http.get(`${API}/agents`, () => HttpResponse.json(list)));
}

const field = () => screen.getByRole("textbox", { name: "Message" });
const options = () => screen.queryAllByRole("option");

describe("chat slash commands (spec 041)", () => {
  it("opens on / with the active agents only, then filters ignoring case and accents (CA1, CA2)", async () => {
    mockAgents();
    const { user } = renderApp("/chat");
    await screen.findByRole("textbox", { name: "Message" });
    await user.type(field(), "/");
    expect(await screen.findAllByRole("option")).toHaveLength(2);
    expect(screen.queryByText(/Draft Agent/)).toBeNull();
    expect(options()[0]).toHaveAttribute("aria-selected", "true");

    await user.type(field(), "ANALISE");
    await waitFor(() => expect(options()).toHaveLength(1));
    expect(options()[0]).toHaveTextContent("Análise de Dados");
  });

  it("moves with the arrows, wrapping around, and completes with Enter without sending (CA3, CA4)", async () => {
    mockAgents();
    let posted = 0;
    server.use(
      http.post(`${API}/chat`, () => {
        posted += 1;
        return sse([{ type: "done" }]);
      }),
    );
    const { user } = renderApp("/chat");
    await screen.findByRole("textbox", { name: "Message" });
    await user.type(field(), "/");
    await screen.findAllByRole("option");
    await user.keyboard("{ArrowDown}");
    expect(options()[1]).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{ArrowDown}");
    expect(options()[0]).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{ArrowUp}");
    expect(options()[1]).toHaveAttribute("aria-selected", "true");

    await user.keyboard("{Enter}");
    expect(field()).toHaveValue("/Análise de Dados ");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(field()).toHaveFocus();
    expect(posted).toBe(0);
  });

  it("completes with Tab and with a click (CA4)", async () => {
    mockAgents();
    const { user } = renderApp("/chat");
    await screen.findByRole("textbox", { name: "Message" });
    await user.type(field(), "/rev{Tab}");
    expect(field()).toHaveValue("/Code Reviewer ");

    await user.clear(field());
    await user.type(field(), "/");
    await user.click(await screen.findByRole("option", { name: /Análise/ }));
    expect(field()).toHaveValue("/Análise de Dados ");
  });

  it("closes with Esc keeping the text, and Enter then sends it as a normal message (CA5, CA13)", async () => {
    mockAgents();
    const bodies: Sent[] = [];
    server.use(
      http.post(`${API}/chat`, async ({ request }) => {
        bodies.push((await request.json()) as Sent);
        return sse([{ type: "none", reason: "no_match" }, { type: "done" }]);
      }),
    );
    const { user } = renderApp("/chat");
    await screen.findByRole("textbox", { name: "Message" });
    await user.type(field(), "/etc/hosts?");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(field()).toHaveValue("/etc/hosts?");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual(
      expect.objectContaining({ input: "/etc/hosts?" }),
    );
    expect(bodies[0]?.agentId).toBeUndefined();
  });

  it("shows 'No agent found' and Enter sends nothing while the popup is open (CA6)", async () => {
    mockAgents();
    let posted = 0;
    server.use(
      http.post(`${API}/chat`, () => {
        posted += 1;
        return sse([{ type: "done" }]);
      }),
    );
    const { user } = renderApp("/chat");
    await screen.findByRole("textbox", { name: "Message" });
    await user.type(field(), "/zzz");
    expect(await screen.findByText("No agent found")).toBeInTheDocument();
    await user.keyboard("{Enter}");
    expect(posted).toBe(0);
    expect(field()).toHaveValue("/zzz");
  });

  it("does not open for a slash in the middle of the text (CA13)", async () => {
    mockAgents();
    const { user } = renderApp("/chat");
    await screen.findByRole("textbox", { name: "Message" });
    await user.type(field(), "see /etc");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.queryByText("No agent found")).toBeNull();
  });

  it("sends the chosen agent, skips the router step and shows the badge (CA7, CA8)", async () => {
    mockAgents();
    const bodies: Sent[] = [];
    server.use(
      http.post(`${API}/chat`, async ({ request }) => {
        bodies.push((await request.json()) as Sent);
        return sse([
          {
            type: "agent",
            agentId: reviewer.id,
            name: reviewer.name,
            chosenBy: "user",
          },
          { type: "chunk", text: "Looks good." },
          { type: "done" },
        ]);
      }),
    );
    const { user } = renderApp("/chat");
    await screen.findByRole("textbox", { name: "Message" });
    await user.type(field(), "/rev{Enter}");
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    await user.type(field(), "check this PR");
    await user.click(screen.getByRole("button", { name: "Send" }));

    expect(await screen.findByText("Looks good.")).toBeInTheDocument();
    expect(bodies[0]).toEqual(
      expect.objectContaining({ input: "check this PR", agentId: reviewer.id }),
    );
    expect(screen.queryByText("Choosing an agent…")).toBeNull();
    expect(
      screen.getByText(/CODE REVIEWER · CHOSEN BY YOU/),
    ).toBeInTheDocument();
    expect(screen.getByText("check this PR")).toBeInTheDocument();
  });

  it("undoes the choice when the command is edited (CA10)", async () => {
    mockAgents();
    const bodies: Sent[] = [];
    server.use(
      http.post(`${API}/chat`, async ({ request }) => {
        bodies.push((await request.json()) as Sent);
        return sse([{ type: "none", reason: "no_match" }, { type: "done" }]);
      }),
    );
    const { user } = renderApp("/chat");
    await screen.findByRole("textbox", { name: "Message" });
    await user.type(field(), "/rev{Enter}");
    await user.type(field(), "hello");
    await user.keyboard("{Escape}");
    // Remove one letter of the command: it is plain text again.
    await user.clear(field());
    await user.type(field(), "/Code Reviewe hello");
    await user.keyboard("{Escape}{Enter}");
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]?.agentId).toBeUndefined();
    expect(bodies[0]?.input).toBe("/Code Reviewe hello");
  });

  it("explains an agent that is no longer available (CA12)", async () => {
    mockAgents();
    server.use(
      http.post(`${API}/chat`, () =>
        sse([{ type: "none", reason: "agent_unavailable" }, { type: "done" }]),
      ),
    );
    const { user } = renderApp("/chat");
    await screen.findByRole("textbox", { name: "Message" });
    await user.type(field(), "/rev{Enter}hi");
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(
      await screen.findByText(/That agent is not available/),
    ).toBeInTheDocument();
  });

  it("points to creating agents when there are none (CA11)", async () => {
    mockAgents([draft]);
    const { user } = renderApp("/chat");
    await screen.findByRole("textbox", { name: "Message" });
    await user.type(field(), "/");
    expect(await screen.findByText(/No active agents/)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Create an agent" }),
    ).toHaveAttribute("href", "/agents/new");
  });

  it("offers a retry when the agents fail to load, without blocking normal messages (CA16)", async () => {
    let calls = 0;
    server.use(
      http.get(`${API}/agents`, () => {
        calls += 1;
        return calls === 1
          ? HttpResponse.json({ message: "boom" }, { status: 500 })
          : HttpResponse.json([reviewer]);
      }),
    );
    const { user } = renderApp("/chat");
    await screen.findByRole("textbox", { name: "Message" });
    await user.type(field(), "/");
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findAllByRole("option")).toHaveLength(1);
  });

  it("exposes the list to assistive tech through the field (CA14)", async () => {
    mockAgents();
    const { user } = renderApp("/chat");
    await screen.findByRole("textbox", { name: "Message" });
    await user.type(field(), "/");
    await screen.findAllByRole("option");
    expect(field()).toHaveAttribute("aria-autocomplete", "list");
    expect(field()).toHaveAttribute(
      "aria-activedescendant",
      options()[0]?.id ?? "x",
    );
    expect(screen.getByText("2 agents available")).toBeInTheDocument();
  });
});
