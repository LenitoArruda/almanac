import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { makeAgent } from "@/test/factories";
import { renderApp } from "@/test/render";
import { API, server } from "@/test/server";

const main = () => within(screen.getByRole("main"));

describe("agents list", () => {
  it("lists agents with description, trigger badges and updated date", async () => {
    const withBoth = makeAgent({
      name: "Alpha",
      description: null,
      trigger: {
        webhook: { enabled: true, token: "t" },
        cron: { enabled: true, expression: "* * * * *" },
      },
    });
    const plain = makeAgent({ name: "Beta", description: "Plain agent" });
    server.use(
      http.get(`${API}/agents`, () => HttpResponse.json([withBoth, plain])),
    );
    renderApp("/agents");

    expect(await main().findByText("Alpha")).toBeInTheDocument();
    expect(main().getByText("No description")).toBeInTheDocument();
    const alphaRow = main().getByRole("link", { name: /Alpha/ });
    expect(within(alphaRow).getByText("Webhook")).toBeInTheDocument();
    expect(within(alphaRow).getByText("Schedule")).toBeInTheDocument();
    expect(
      within(main().getByRole("link", { name: /Beta/ })).getByText(
        "No trigger",
      ),
    ).toBeInTheDocument();
    expect(main().getAllByText(/Updated Dec 2, 2026.*UTC/)).toHaveLength(2);
    const links = main().getAllByRole("link", { name: /Alpha|Beta/ });
    expect(links[0]).toHaveTextContent("Alpha");
  });

  it("shows an empty state with a primary action", async () => {
    server.use(http.get(`${API}/agents`, () => HttpResponse.json([])));
    renderApp("/agents");
    expect(await main().findByText("No agents yet")).toBeInTheDocument();
    expect(
      main().getByRole("link", { name: "Create your first agent" }),
    ).toHaveAttribute("href", "/agents/new");
  });

  it("shows loading, then an error with retry", async () => {
    let calls = 0;
    server.use(
      http.get(`${API}/agents`, () => {
        calls += 1;
        return calls === 1
          ? HttpResponse.json({ message: "boom" }, { status: 500 })
          : HttpResponse.json([makeAgent({ name: "Recovered" })]);
      }),
    );
    const { user } = renderApp("/agents");
    expect(
      main().getByRole("status", { name: "Loading agents" }),
    ).toBeInTheDocument();
    const alert = await main().findByRole("alert");
    expect(alert).toHaveTextContent("Agents could not be loaded");
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await main().findByText("Recovered")).toBeInTheDocument();
  });

  it("filters by name and trigger and distinguishes the empty filtered state", async () => {
    server.use(
      http.get(`${API}/agents`, () =>
        HttpResponse.json([
          makeAgent({
            name: "Hooked",
            trigger: { webhook: { enabled: true, token: "t" } },
          }),
          makeAgent({
            name: "Timed",
            trigger: { cron: { enabled: true, expression: "* * * * *" } },
          }),
          makeAgent({ name: "Manual" }),
        ]),
      ),
    );
    const { user } = renderApp("/agents");
    await main().findByText("Hooked");

    await user.type(main().getByLabelText("Search agents"), "tim");
    expect(main().queryByText("Hooked")).not.toBeInTheDocument();
    expect(main().getByText("Timed")).toBeInTheDocument();

    await user.selectOptions(main().getByLabelText("Trigger"), "webhook");
    expect(await main().findByText("No matching agents")).toBeInTheDocument();
    expect(main().queryByText("No agents yet")).not.toBeInTheDocument();

    await user.click(main().getByRole("button", { name: "Clear filters" }));
    expect(main().getByText("Manual")).toBeInTheDocument();
    expect(main().getByText("Hooked")).toBeInTheDocument();
  });

  it("opens the detail of a selected agent", async () => {
    const agent = makeAgent({ name: "Gamma" });
    server.use(
      http.get(`${API}/agents`, () => HttpResponse.json([agent])),
      http.get(`${API}/agents/${agent.id}`, () => HttpResponse.json(agent)),
    );
    const { user, router } = renderApp("/agents");
    await user.click(await main().findByRole("link", { name: /Gamma/ }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`/agents/${agent.id}`),
    );
    expect(
      await screen.findByRole("heading", { level: 1, name: "Gamma" }),
    ).toBeInTheDocument();
  });
});
