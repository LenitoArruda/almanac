import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { renderApp } from "@/test/render";
import { API, server } from "@/test/server";

type Sent = { input: string; history: { role: string; content: string }[] };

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

const answer = (name: string, text: string) =>
  sse([
    { type: "routing" },
    { type: "agent", agentId: "a1", name },
    { type: "chunk", text },
    { type: "done" },
  ]);

async function send(user: ReturnType<typeof renderApp>["user"], text: string) {
  await user.type(screen.getByRole("textbox", { name: "Message" }), text);
  await user.click(screen.getByRole("button", { name: "Send" }));
}

describe("chat page (spec 040)", () => {
  it("is a bare conversation: no app header or menu, a back link to /agents and the form (CA1, CA3)", async () => {
    renderApp("/chat");
    expect(
      await screen.findByRole("textbox", { name: "Message" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Main" })).toBeNull();
    expect(screen.queryByRole("banner")).toBeNull();
    expect(
      screen.getByRole("link", { name: /Back to agents/ }),
    ).toHaveAttribute("href", "/agents");
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
  });

  it("goes back to /agents with the back link (CA3)", async () => {
    server.use(http.get(`${API}/agents`, () => HttpResponse.json([])));
    const { user, router } = renderApp("/chat");
    await user.click(
      await screen.findByRole("link", { name: /Back to agents/ }),
    );
    await waitFor(() => expect(router.state.location.pathname).toBe("/agents"));
  });

  it("has a Chat link in the main menu that opens /chat and is highlighted (CA4)", async () => {
    server.use(http.get(`${API}/agents`, () => HttpResponse.json([])));
    const { user, router } = renderApp("/agents");
    const nav = await screen.findAllByRole("navigation", { name: "Main" });
    await user.click(within(nav[0]!).getByRole("link", { name: "Chat" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/chat"));
  });

  it("shows the chosen agent and the streamed answer, then sends the history with the next message (CA5, CA6, CA8)", async () => {
    const bodies: Sent[] = [];
    server.use(
      http.post(`${API}/chat`, async ({ request }) => {
        bodies.push((await request.json()) as Sent);
        return bodies.length === 1
          ? answer("Weather", "It is **sunny** in Lisbon today.")
          : answer("Weather", "Tomorrow: rain.");
      }),
    );
    const { user } = renderApp("/chat");
    await send(user, "Weather in Lisbon?");
    expect(await screen.findByText(/sunny/)).toBeInTheDocument();
    expect(screen.getByText("WEATHER")).toBeInTheDocument();
    expect(screen.getByText("Weather in Lisbon?")).toBeInTheDocument();

    await send(user, "And tomorrow?");
    expect(await screen.findByText("Tomorrow: rain.")).toBeInTheDocument();
    expect(bodies[1]?.history).toEqual([
      { role: "user", content: "Weather in Lisbon?" },
      { role: "assistant", content: "It is **sunny** in Lisbon today." },
    ]);
    expect(screen.getByRole("textbox", { name: "Message" })).toHaveValue("");
  });

  it("says there is no agent, with a link to create one (CA9)", async () => {
    server.use(
      http.post(`${API}/chat`, () =>
        sse([{ type: "none", reason: "no_agents" }, { type: "done" }]),
      ),
    );
    const { user } = renderApp("/chat");
    await send(user, "hello");
    expect(await screen.findByText(/no active agents/)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Create an agent" }),
    ).toHaveAttribute("href", "/agents/new");
  });

  it("says when no agent fits (CA10) and shows a generic error from the router (CA11)", async () => {
    let call = 0;
    server.use(
      http.post(`${API}/chat`, () => {
        call += 1;
        return call === 1
          ? sse([
              { type: "routing" },
              { type: "none", reason: "no_match" },
              { type: "done" },
            ])
          : sse([
              {
                type: "error",
                code: "router_unavailable",
                message: "internal detail",
              },
            ]);
      }),
    );
    const { user } = renderApp("/chat");
    await send(user, "one");
    expect(await screen.findByText(/No agent fits/)).toBeInTheDocument();
    await send(user, "two");
    expect(
      await screen.findByText(/could not choose an agent/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/internal detail/)).toBeNull();
  });

  it("shows the plan with Approve, then the answer (CA12)", async () => {
    server.use(
      http.post(`${API}/chat`, () =>
        sse([
          { type: "routing" },
          { type: "agent", agentId: "a1", name: "Careful" },
          {
            type: "approval",
            agentId: "a1",
            runId: "r1",
            plan: "Do the thing first",
          },
          { type: "done" },
        ]),
      ),
      http.post(`${API}/agents/a1/runs/r1/approve`, () =>
        HttpResponse.json({ output: "All done." }),
      ),
      http.get(`${API}/agents/a1/runs`, () => HttpResponse.json([])),
    );
    const { user } = renderApp("/chat");
    await send(user, "do it");
    expect(await screen.findByText("Do the thing first")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Approve" }));
    expect(await screen.findByText("All done.")).toBeInTheDocument();
  });

  it("shows the blocked message without any content from the server body (CA13)", async () => {
    server.use(
      http.post(`${API}/chat`, () =>
        sse([
          {
            type: "error",
            code: "blocked",
            message: "Your request was blocked by the platform guardrails.",
          },
        ]),
      ),
    );
    const { user } = renderApp("/chat");
    await send(user, "bad");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "blocked by the platform guardrails",
    );
  });

  it("explains an HTTP 400 as a too long conversation and lets the user start over (CA15b)", async () => {
    server.use(
      http.post(`${API}/chat`, () =>
        HttpResponse.json({ message: "Invalid run payload" }, { status: 400 }),
      ),
    );
    const { user } = renderApp("/chat");
    await send(user, "hello");
    expect(await screen.findByText(/start a new one/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "New conversation" }));
    expect(screen.queryByText("hello")).toBeNull();
    expect(
      screen.getByRole("button", { name: "New conversation" }),
    ).toBeDisabled();
  });

  it("stops a response that is still coming (CA15)", async () => {
    server.use(
      http.post(`${API}/chat`, () => {
        const stream = new ReadableStream({
          start(controller) {
            controller.enqueue(
              new TextEncoder().encode(
                `event: routing\ndata: {"type":"routing"}\n\n`,
              ),
            );
          },
        });
        return new HttpResponse(stream, {
          headers: { "Content-Type": "text/event-stream" },
        });
      }),
    );
    const { user } = renderApp("/chat");
    await send(user, "slow one");
    await user.click(await screen.findByRole("button", { name: "Stop" }));
    expect(await screen.findByText("Stopped.")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Send" })).toBeDisabled();
  });

  it("ignores empty messages (CA15b)", async () => {
    renderApp("/chat");
    const { user } = renderApp("/chat");
    await user.type(
      screen.getAllByRole("textbox", { name: "Message" })[0]!,
      "   ",
    );
    expect(screen.getAllByRole("button", { name: "Send" })[0]).toBeDisabled();
  });
});
