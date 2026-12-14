import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import {
  buildCreatePayload,
  buildUpdatePayload,
  emptyFormValues,
  valuesFromAgent,
} from "@/lib/agent-form";
import { makeAgent } from "@/test/factories";
import { renderApp } from "@/test/render";
import { API, server, TEST_TOOL } from "@/test/server";

describe("tools in the form payloads", () => {
  it("includes tools on create only when some are enabled", () => {
    const base = { ...emptyFormValues, name: "A", instructions: "I" };
    expect(buildCreatePayload(base).tools).toBeUndefined();
    expect(
      buildCreatePayload({ ...base, tools: ["get_temperature"] }).tools,
    ).toEqual(["get_temperature"]);
  });

  it("sends the full tools list on update only when it changed", () => {
    const initial = valuesFromAgent(makeAgent({ tools: ["get_temperature"] }));
    expect(buildUpdatePayload(initial, { ...initial })).toBeNull();
    expect(buildUpdatePayload(initial, { ...initial, tools: [] })).toEqual({
      tools: [],
    });
  });
});

describe("tools in the UI", () => {
  it("lists every tool in the form and sends the enabled ones", async () => {
    const created = makeAgent({ name: "Weather", tools: ["get_temperature"] });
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
    const checkbox = await screen.findByRole("checkbox", {
      name: /Get temperature/,
    });
    expect(checkbox).not.toBeChecked();
    expect(
      screen.getByText(/latitude: number, longitude: number/),
    ).toBeInTheDocument();

    await user.type(screen.getByLabelText("Name"), "Weather");
    await user.type(
      screen.getByLabelText("System prompt"),
      "Answer weather questions",
    );
    // Tools need Loop mode: the checkbox is disabled in single shot.
    await user.selectOptions(screen.getByLabelText("Execution mode"), "loop");
    await user.click(checkbox);
    await user.click(screen.getByRole("button", { name: "Create agent" }));
    await waitFor(() =>
      expect(body).toMatchObject({ tools: ["get_temperature"] }),
    );
  });

  it("prefills enabled tools on edit and patches only the tools when toggled off", async () => {
    const agent = makeAgent({ tools: ["get_temperature"] });
    let body: unknown;
    server.use(
      http.get(`${API}/agents`, () => HttpResponse.json([agent])),
      http.get(`${API}/agents/${agent.id}`, () => HttpResponse.json(agent)),
      http.patch(`${API}/agents/${agent.id}`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ ...agent, tools: [] });
      }),
    );
    const { user } = renderApp(`/agents/${agent.id}/edit`);
    const checkbox = await screen.findByRole("checkbox", {
      name: /Get temperature/,
    });
    await waitFor(() => expect(checkbox).toBeChecked());
    await user.click(checkbox);
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(body).toEqual({ tools: [] }));
  });

  it("shows every tool on the detail marked enabled or not", async () => {
    const on = makeAgent({ tools: ["get_temperature"] });
    server.use(
      http.get(`${API}/agents`, () => HttpResponse.json([on])),
      http.get(`${API}/agents/${on.id}`, () => HttpResponse.json(on)),
      http.get(`${API}/agents/${on.id}/runs`, () => HttpResponse.json([])),
    );
    const first = renderApp(`/agents/${on.id}`);
    const section = (
      await screen.findByRole("heading", { name: "Tools" })
    ).closest("section") as HTMLElement;
    expect(
      await within(section).findByText("Get temperature"),
    ).toBeInTheDocument();
    expect(within(section).getByText("Enabled")).toBeInTheDocument();
    first.unmount();

    const off = makeAgent({ tools: [] });
    server.use(
      http.get(`${API}/agents/${off.id}`, () => HttpResponse.json(off)),
      http.get(`${API}/agents/${off.id}/runs`, () => HttpResponse.json([])),
    );
    renderApp(`/agents/${off.id}`);
    expect(await screen.findByText("Not enabled")).toBeInTheDocument();
  });

  it("reports when the tool list cannot be loaded", async () => {
    server.use(
      http.get(`${API}/agents`, () => HttpResponse.json([])),
      http.get(`${API}/tools`, () => HttpResponse.error()),
    );
    renderApp("/agents/new");
    expect(
      await screen.findByText(/Tools could not be loaded/),
    ).toBeInTheDocument();
  });

  it("lists the four memory tools and patches only the tools when one is enabled (spec 012, CA22)", async () => {
    const memoryTools = [
      ["memory.save", "Persist a long-term hard memory fact for this agent"],
      ["memory.forget", "Delete a long-term hard memory fact by key"],
      ["memory.recall", "Look up a long-term hard memory by exact key"],
      ["memory.soft.save", "Write a short-term soft memory note"],
    ].map(([id, description]) => ({
      id,
      name: id,
      description,
      parameters: [{ name: "key", type: "string", description: "Key" }],
    }));
    const agent = makeAgent({ tools: [], executionMode: "loop" });
    let body: unknown;
    server.use(
      http.get(`${API}/tools`, () =>
        HttpResponse.json([TEST_TOOL, ...memoryTools]),
      ),
      http.get(`${API}/agents`, () => HttpResponse.json([agent])),
      http.get(`${API}/agents/${agent.id}`, () => HttpResponse.json(agent)),
      http.patch(`${API}/agents/${agent.id}`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ ...agent, tools: ["memory.recall"] });
      }),
    );
    const { user } = renderApp(`/agents/${agent.id}/edit`);
    for (const [id, description] of [
      ["memory.save", /long-term hard memory fact for this agent/],
      ["memory.forget", /Delete a long-term/],
      ["memory.recall", /exact key/],
      ["memory.soft.save", /short-term soft memory note/],
    ] as const) {
      const box = await screen.findByRole("checkbox", { name: id });
      expect(box).not.toBeChecked();
      expect(screen.getByText(description)).toBeInTheDocument();
    }
    await user.click(screen.getByRole("checkbox", { name: "memory.recall" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(body).toEqual({ tools: ["memory.recall"] }));
  });
});

describe("RAG-only mode in the tools field (spec 013, CA25)", () => {
  const tools = [
    {
      id: "web_search",
      name: "Web search",
      description: "Searches Google.",
      parameters: [],
    },
    {
      id: "run_command",
      name: "Run command",
      description: "Runs a program.",
      parameters: [],
    },
    {
      id: "rag.search",
      name: "rag.search",
      description: "Semantic search.",
      parameters: [],
    },
  ];

  it("unchecks and disables external tools while a rag tool is on", async () => {
    server.use(http.get(`${API}/tools`, () => HttpResponse.json(tools)));
    const { user } = renderApp("/agents/new");
    const web = await screen.findByRole("checkbox", { name: /Web search/ });
    await user.selectOptions(screen.getByLabelText("Execution mode"), "loop");
    const command = screen.getByRole("checkbox", { name: /Run command/ });
    await user.click(web);
    expect(web).toBeChecked();

    await user.click(screen.getByRole("checkbox", { name: /rag\.search/ }));
    expect(web).not.toBeChecked();
    expect(web).toBeDisabled();
    expect(command).toBeEnabled();
    expect(
      screen.getAllByText(/Unavailable while RAG tools are enabled/),
    ).toHaveLength(1);

    await user.click(screen.getByRole("checkbox", { name: /rag\.search/ }));
    expect(web).toBeEnabled();
  });
});

describe("tools need Loop mode in the form", () => {
  it("blocks enabling tools in single shot and single shot while tools are on", async () => {
    const { user } = renderApp("/agents/new");
    const tool = await screen.findByRole("checkbox", {
      name: /Get temperature/,
    });
    const mode = screen.getByLabelText("Execution mode");

    // Single shot is the default: tools cannot be enabled.
    expect(tool).toBeDisabled();
    expect(
      screen.getByText(/Switch the execution mode to Loop to enable them/),
    ).toBeInTheDocument();

    await user.selectOptions(mode, "loop");
    expect(tool).toBeEnabled();
    await user.click(tool);

    // With a tool on, single shot cannot be chosen.
    expect(screen.getByRole("option", { name: "Single shot" })).toBeDisabled();
    expect(
      screen.getByText(/unavailable while tools are enabled/),
    ).toBeInTheDocument();

    await user.click(tool);
    expect(screen.getByRole("option", { name: "Single shot" })).toBeEnabled();
  });
});
