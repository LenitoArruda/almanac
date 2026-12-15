import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { makeAgent } from "@/test/factories";
import { renderApp } from "@/test/render";
import { API, server } from "@/test/server";

describe("create agent", () => {
  it("blocks submit with field errors and no API call", async () => {
    let called = false;
    server.use(
      http.get(`${API}/agents`, () => HttpResponse.json([])),
      http.post(`${API}/agents`, () => {
        called = true;
        return HttpResponse.json(makeAgent(), { status: 201 });
      }),
    );
    const { user } = renderApp("/agents/new");
    await user.click(screen.getByRole("button", { name: "Create agent" }));
    expect(await screen.findByText("Name is required.")).toBeInTheDocument();
    expect(screen.getByText("System prompt is required.")).toBeInTheDocument();
    expect(screen.getByLabelText("Name")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(called).toBe(false);
  });

  it("creates with only name and instructions and shows the new agent", async () => {
    const created = makeAgent({
      name: "Fresh",
      description: null,
      instructions: "Go",
    });
    let body: unknown;
    let hits = 0;
    server.use(
      http.get(`${API}/agents`, () => HttpResponse.json(hits ? [created] : [])),
      http.get(`${API}/agents/${created.id}`, () => HttpResponse.json(created)),
      http.post(`${API}/agents`, async ({ request }) => {
        hits += 1;
        body = await request.json();
        return HttpResponse.json(created, { status: 201 });
      }),
    );
    const { user, router } = renderApp("/agents/new");
    await user.type(screen.getByLabelText("Name"), "Fresh");
    await user.type(screen.getByLabelText("System prompt"), "Go");
    await user.click(screen.getByRole("button", { name: "Create agent" }));

    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`/agents/${created.id}`),
    );
    expect(body).toEqual({
      name: "Fresh",
      instructions: "Go",
      model: "openai/gpt-4o-mini",
      temperature: 1,
      status: "draft",
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Fresh" }),
    ).toBeInTheDocument();
    expect(await screen.findByText("Agent created")).toBeInTheDocument();
    // new agent is reflected in the index (list invalidated)
    expect(
      await within(
        screen.getByRole("navigation", { name: "Agents" }),
      ).findByText("Fresh"),
    ).toBeInTheDocument();
  });

  it("sends webhook and cron triggers and guards against duplicate submits", async () => {
    const created = makeAgent({ name: "Trig" });
    const bodies: unknown[] = [];
    server.use(
      http.get(`${API}/agents`, () => HttpResponse.json([])),
      http.get(`${API}/agents/${created.id}`, () => HttpResponse.json(created)),
      http.post(`${API}/agents`, async ({ request }) => {
        bodies.push(await request.json());
        await new Promise((r) => setTimeout(r, 80));
        return HttpResponse.json(created, { status: 201 });
      }),
    );
    const { user } = renderApp("/agents/new");
    await user.type(screen.getByLabelText("Name"), "Trig");
    await user.type(screen.getByLabelText("System prompt"), "Go");
    await user.click(screen.getByLabelText("Webhook"));
    await user.click(screen.getByLabelText("Schedule"));
    await user.type(screen.getByLabelText("Cron expression"), "0 9 * * 1-5");
    const submit = screen.getByRole("button", { name: "Create agent" });
    await user.dblClick(submit);
    expect(
      await screen.findByRole("button", { name: "Saving…" }),
    ).toBeDisabled();
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Saving…" }),
      ).not.toBeInTheDocument(),
    );
    expect(bodies).toEqual([
      {
        name: "Trig",
        instructions: "Go",
        model: "openai/gpt-4o-mini",
        temperature: 1,
        status: "draft",
        trigger: {
          webhook: { enabled: true },
          cron: { enabled: true, expression: "0 9 * * 1-5" },
        },
      },
    ]);
  });

  it("lists only other active agents in the Agent trigger dropdown and sends the choice", async () => {
    const created = makeAgent({ name: "Chain" });
    const active = makeAgent({ name: "Active B", status: "active" });
    const draft = makeAgent({ name: "Draft C", status: "draft" });
    const bodies: unknown[] = [];
    server.use(
      http.get(`${API}/agents`, () => HttpResponse.json([active, draft])),
      http.get(`${API}/agents/${created.id}`, () => HttpResponse.json(created)),
      http.post(`${API}/agents`, async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json(created, { status: 201 });
      }),
    );
    const { user } = renderApp("/agents/new");
    await user.type(screen.getByLabelText("Name"), "Chain");
    await user.type(screen.getByLabelText("System prompt"), "Go");
    await user.click(screen.getByLabelText("Agent"));
    const select = await screen.findByLabelText("Agent to run next");
    await screen.findByRole("option", { name: "Active B" });
    expect(screen.queryByRole("option", { name: "Draft C" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Create agent" }));
    expect(
      await screen.findByText(
        "Select the agent to run when this one finishes.",
      ),
    ).toBeInTheDocument();
    expect(bodies).toHaveLength(0);

    await user.selectOptions(select, active.id);
    await user.click(screen.getByRole("button", { name: "Create agent" }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({
      trigger: { agent: { enabled: true, agentId: active.id } },
    });
  });

  it("shows an empty message when there are no active agents", async () => {
    server.use(http.get(`${API}/agents`, () => HttpResponse.json([])));
    const { user } = renderApp("/agents/new");
    await user.click(screen.getByLabelText("Agent"));
    expect(
      await screen.findByText("No active agents available."),
    ).toBeInTheDocument();
  });

  it("creates a loop agent with max iterations and validates the range", async () => {
    const created = makeAgent({ name: "Looper" });
    const bodies: unknown[] = [];
    server.use(
      http.get(`${API}/agents`, () => HttpResponse.json([])),
      http.get(`${API}/agents/${created.id}`, () => HttpResponse.json(created)),
      http.post(`${API}/agents`, async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json(created, { status: 201 });
      }),
    );
    const { user } = renderApp("/agents/new");
    await user.type(screen.getByLabelText("Name"), "Looper");
    await user.type(screen.getByLabelText("System prompt"), "Go");
    // Single shot is the default and hides the iteration limit.
    expect(screen.getByLabelText("Execution mode")).toHaveValue("single_shot");
    expect(screen.queryByLabelText("Max iterations")).toBeNull();

    await user.selectOptions(screen.getByLabelText("Execution mode"), "loop");
    const iterations = screen.getByLabelText("Max iterations");
    expect(iterations).toHaveValue(5);
    expect(
      screen.getByText("Between 1 and 10. Default is 5."),
    ).toBeInTheDocument();

    await user.clear(iterations);
    await user.type(iterations, "11");
    await user.click(screen.getByRole("button", { name: "Create agent" }));
    expect(
      await screen.findByText(/between 1 and 10/i, { selector: "[id$=error]" }),
    ).toBeInTheDocument();
    expect(bodies).toHaveLength(0);

    await user.clear(iterations);
    await user.type(iterations, "7");
    await user.click(screen.getByRole("button", { name: "Create agent" }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({
      executionMode: "loop",
      maxIterations: 7,
    });
  });

  it("rejects a cron expression with the wrong number of fields locally", async () => {
    server.use(http.get(`${API}/agents`, () => HttpResponse.json([])));
    const { user } = renderApp("/agents/new");
    await user.type(screen.getByLabelText("Name"), "N");
    await user.type(screen.getByLabelText("System prompt"), "I");
    await user.click(screen.getByLabelText("Schedule"));
    await user.type(screen.getByLabelText("Cron expression"), "* * *");
    await user.click(screen.getByRole("button", { name: "Create agent" }));
    expect(
      await screen.findByText("Enter a cron expression with 5 or 6 fields."),
    ).toBeInTheDocument();
  });

  it("shows a 409 on the name field and keeps the entered data", async () => {
    server.use(
      http.get(`${API}/agents`, () => HttpResponse.json([])),
      http.post(`${API}/agents`, () =>
        HttpResponse.json(
          { message: "Agent name already exists" },
          { status: 409 },
        ),
      ),
    );
    const { user } = renderApp("/agents/new");
    await user.type(screen.getByLabelText("Name"), "Dup");
    await user.type(screen.getByLabelText("System prompt"), "Keep me");
    await user.click(screen.getByRole("button", { name: "Create agent" }));
    expect(
      await screen.findByText("An agent with this name already exists."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Name")).toHaveValue("Dup");
    expect(screen.getByLabelText("System prompt")).toHaveValue("Keep me");
  });

  it("maps API 400 errors to the cron field", async () => {
    server.use(
      http.get(`${API}/agents`, () => HttpResponse.json([])),
      http.post(`${API}/agents`, () =>
        HttpResponse.json(
          { message: "Invalid cron expression" },
          { status: 400 },
        ),
      ),
    );
    const { user } = renderApp("/agents/new");
    await user.type(screen.getByLabelText("Name"), "C");
    await user.type(screen.getByLabelText("System prompt"), "I");
    await user.click(screen.getByLabelText("Schedule"));
    await user.type(screen.getByLabelText("Cron expression"), "99 * * * *");
    await user.click(screen.getByRole("button", { name: "Create agent" }));
    expect(
      await screen.findByText("This cron expression is not valid."),
    ).toBeInTheDocument();
  });

  it("asks before discarding unsaved changes (stay / discard)", async () => {
    server.use(
      http.get(`${API}/agents`, () =>
        HttpResponse.json([makeAgent({ name: "Other" })]),
      ),
    );
    const { user, router } = renderApp("/agents/new");
    await user.type(screen.getByLabelText("Name"), "Draft");
    await user.click(screen.getByRole("link", { name: "Cancel" }));
    let dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Discard unsaved changes?");
    await user.click(
      within(dialog).getByRole("button", { name: "Stay on page" }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(router.state.location.pathname).toBe("/agents/new");
    expect(screen.getByLabelText("Name")).toHaveValue("Draft");

    await user.click(screen.getByRole("link", { name: "Cancel" }));
    dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Discard changes" }),
    );
    await waitFor(() => expect(router.state.location.pathname).toBe("/agents"));
  });

  it("does not ask when the form is untouched", async () => {
    server.use(http.get(`${API}/agents`, () => HttpResponse.json([])));
    const { user, router } = renderApp("/agents/new");
    await user.click(screen.getByRole("link", { name: "Cancel" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/agents"));
  });
});

describe("model settings and status", () => {
  it("creates an active agent with a custom model and temperature", async () => {
    const created = makeAgent({ name: "Q", status: "active" });
    let body: unknown;
    server.use(
      http.get(`${API}/agents`, () => HttpResponse.json([])),
      http.get(`${API}/agents/${created.id}`, () => HttpResponse.json(created)),
      http.post(`${API}/agents`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(created, { status: 201 });
      }),
    );
    const { user } = renderApp("/agents/new");
    await user.type(screen.getByLabelText("Name"), "Q");
    await user.type(screen.getByLabelText("System prompt"), "Be an SQL expert");
    await user.clear(screen.getByLabelText("Model"));
    await user.type(screen.getByLabelText("Model"), "openai/gpt-4.1-mini");
    await user.clear(screen.getByLabelText("Temperature"));
    await user.type(screen.getByLabelText("Temperature"), "0.3");
    await user.selectOptions(screen.getByLabelText("Status"), "active");
    await user.click(screen.getByRole("button", { name: "Create agent" }));
    await waitFor(() =>
      expect(body).toEqual({
        name: "Q",
        instructions: "Be an SQL expert",
        model: "openai/gpt-4.1-mini",
        temperature: 0.3,
        status: "active",
      }),
    );
  });

  it("rejects an out-of-range temperature and an empty model locally", async () => {
    server.use(http.get(`${API}/agents`, () => HttpResponse.json([])));
    const { user } = renderApp("/agents/new");
    await user.type(screen.getByLabelText("Name"), "N");
    await user.type(screen.getByLabelText("System prompt"), "I");
    await user.clear(screen.getByLabelText("Model"));
    await user.clear(screen.getByLabelText("Temperature"));
    await user.type(screen.getByLabelText("Temperature"), "3");
    await user.click(screen.getByRole("button", { name: "Create agent" }));
    expect(await screen.findByText("Model is required.")).toBeInTheDocument();
    expect(
      screen.getByText("Temperature must be a number between 0 and 2."),
    ).toBeInTheDocument();
  });
});

describe("edit agent", () => {
  const agent = makeAgent({
    name: "Editable",
    description: "old",
    trigger: {
      webhook: { enabled: true, token: "tok" },
      cron: { enabled: true, expression: "0 9 * * *" },
    },
  });

  function serveAgent(onPatch: (body: unknown) => typeof agent) {
    server.use(
      http.get(`${API}/agents`, () => HttpResponse.json([agent])),
      http.get(`${API}/agents/${agent.id}`, () => HttpResponse.json(agent)),
      http.patch(`${API}/agents/${agent.id}`, async ({ request }) => {
        const body = await request.json();
        return HttpResponse.json(onPatch(body), { status: 200 });
      }),
    );
  }

  it("prefills the form and PATCHes only the changed top-level field", async () => {
    let received: unknown;
    serveAgent((body) => {
      received = body;
      return {
        ...agent,
        description: "new",
        updatedAt: "2026-12-09T12:00:00.000Z",
      };
    });
    const { user, router } = renderApp(`/agents/${agent.id}/edit`);
    const description = await screen.findByLabelText("Description (optional)");
    expect(screen.getByLabelText("Name")).toHaveValue("Editable");
    expect(screen.getByLabelText("Cron expression")).toHaveValue("0 9 * * *");
    await user.clear(description);
    await user.type(description, "new");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`/agents/${agent.id}`),
    );
    expect(received).toEqual({ description: "new" });
    expect(
      await screen.findByText(/Dec 9, 2026, 12:00 PM UTC/),
    ).toBeInTheDocument();
  });

  it("sends the complete trigger when a trigger control changes", async () => {
    let received: unknown;
    serveAgent((body) => {
      received = body;
      return agent;
    });
    const { user } = renderApp(`/agents/${agent.id}/edit`);
    await user.click(await screen.findByLabelText("Webhook"));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(received).toEqual({
        trigger: { cron: { enabled: true, expression: "0 9 * * *" } },
      }),
    );
  });

  it("sends trigger: null when every trigger is removed", async () => {
    let received: unknown;
    serveAgent((body) => {
      received = body;
      return { ...agent, trigger: null };
    });
    const { user } = renderApp(`/agents/${agent.id}/edit`);
    await user.click(await screen.findByLabelText("Webhook"));
    await user.click(screen.getByLabelText("Schedule"));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(received).toEqual({ trigger: null }));
    expect(await screen.findByText("No trigger")).toBeInTheDocument();
  });

  it("patches only the status when it is the only change", async () => {
    let received: unknown;
    serveAgent((body) => {
      received = body;
      return { ...agent, status: "active" };
    });
    const { user } = renderApp(`/agents/${agent.id}/edit`);
    await user.selectOptions(await screen.findByLabelText("Status"), "active");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(received).toEqual({ status: "active" }));
  });

  it("toggles Require approval and patches only that field (CA1, CA16)", async () => {
    let received: unknown;
    serveAgent((body) => {
      received = body;
      return { ...agent, requiresApproval: true };
    });
    const { user } = renderApp(`/agents/${agent.id}/edit`);
    const toggle = await screen.findByLabelText("Require approval");
    expect(toggle).not.toBeChecked();
    expect(
      screen.getByText(
        "Runs wait for your approval of a plan before anything is executed.",
      ),
    ).toBeInTheDocument();
    await user.click(toggle);
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(received).toEqual({ requiresApproval: true }));
  });

  it("creates an agent that requires approval", async () => {
    const created = makeAgent({ name: "Safe", requiresApproval: true });
    let body: Record<string, unknown> = {};
    server.use(
      http.get(`${API}/agents`, () => HttpResponse.json([])),
      http.get(`${API}/agents/${created.id}`, () => HttpResponse.json(created)),
      http.post(`${API}/agents`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(created, { status: 201 });
      }),
    );
    const { user } = renderApp("/agents/new");
    await user.type(screen.getByLabelText("Name"), "Safe");
    await user.type(screen.getByLabelText("System prompt"), "Go");
    await user.click(screen.getByLabelText("Require approval"));
    await user.click(screen.getByRole("button", { name: "Create agent" }));
    await waitFor(() => expect(body.requiresApproval).toBe(true));
  });

  it("sends nothing and shows no success message when nothing changed", async () => {
    let patched = false;
    serveAgent(() => {
      patched = true;
      return agent;
    });
    const { user } = renderApp(`/agents/${agent.id}/edit`);
    await screen.findByLabelText("Name");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("No changes to save")).toBeInTheDocument();
    expect(screen.queryByText("Changes saved")).not.toBeInTheDocument();
    expect(patched).toBe(false);
  });

  it("keeps the other edits when the name conflicts (409)", async () => {
    server.use(
      http.get(`${API}/agents`, () => HttpResponse.json([agent])),
      http.get(`${API}/agents/${agent.id}`, () => HttpResponse.json(agent)),
      http.patch(`${API}/agents/${agent.id}`, () =>
        HttpResponse.json(
          { message: "Agent name already exists" },
          { status: 409 },
        ),
      ),
    );
    const { user } = renderApp(`/agents/${agent.id}/edit`);
    const name = await screen.findByLabelText("Name");
    await user.clear(name);
    await user.type(name, "Taken");
    await user.clear(screen.getByLabelText("Description (optional)"));
    await user.type(screen.getByLabelText("Description (optional)"), "changed");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(
      await screen.findByText("An agent with this name already exists."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Description (optional)")).toHaveValue(
      "changed",
    );
  });
});

describe("schedule prompt", () => {
  it("sends the schedule prompt with the cron trigger on create", async () => {
    const created = makeAgent({ name: "Weather" });
    let body: { trigger?: unknown } = {};
    server.use(
      http.get(`${API}/agents`, () => HttpResponse.json([])),
      http.get(`${API}/agents/${created.id}`, () => HttpResponse.json(created)),
      http.post(`${API}/agents`, async ({ request }) => {
        body = (await request.json()) as { trigger?: unknown };
        return HttpResponse.json(created, { status: 201 });
      }),
    );
    const { user } = renderApp("/agents/new");
    await user.type(screen.getByLabelText("Name"), "Weather");
    await user.type(
      screen.getByLabelText("System prompt"),
      "Answer weather questions",
    );
    await user.click(screen.getByLabelText("Schedule"));
    await user.type(screen.getByLabelText("Cron expression"), "*/15 * * * *");
    await user.type(
      screen.getByLabelText("Schedule prompt"),
      "Qual a temperatura de SP?",
    );
    await user.click(screen.getByRole("button", { name: "Create agent" }));
    await waitFor(() =>
      expect(body.trigger).toEqual({
        cron: {
          enabled: true,
          expression: "*/15 * * * *",
          prompt: "Qual a temperatura de SP?",
        },
      }),
    );
  });
});
