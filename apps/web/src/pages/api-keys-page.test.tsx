import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { makeApiKey } from "@/test/factories";
import { renderApp } from "@/test/render";
import { API, server } from "@/test/server";

const FULL_KEY = `alm_${"A".repeat(43)}`;
const main = () => within(screen.getByRole("main"));

beforeEach(() => {
  server.use(http.get(`${API}/agents`, () => HttpResponse.json([])));
});

function listKeys(keys: unknown[]) {
  server.use(http.get(`${API}/api-keys`, () => HttpResponse.json(keys)));
}

describe("API keys menu", () => {
  it("has an API keys link that opens the page", async () => {
    listKeys([]);
    const { user, router } = renderApp("/agents");
    const link = screen.getByRole("link", { name: "API keys" });
    expect(link).toHaveAttribute("href", "/api-keys");
    await user.click(link);
    expect(router.state.location.pathname).toBe("/api-keys");
    expect(
      await main().findByRole("heading", { name: "API keys" }),
    ).toBeVisible();
  });
});

describe("API keys page", () => {
  it("shows loading, then an empty state that explains what to do (CA25)", async () => {
    listKeys([]);
    renderApp("/api-keys");
    expect(
      main().getByRole("status", { name: "Loading API keys" }),
    ).toBeInTheDocument();
    expect(await main().findByText("No API keys yet")).toBeInTheDocument();
    expect(main().getByText(/Create a key above/)).toBeVisible();
  });

  it("lists keys with hint, status and dates, never a full key (CA24)", async () => {
    listKeys([
      makeApiKey({
        name: "Desktop",
        hint: "alm_...Zz9y",
        lastUsedAt: "2026-12-15T08:30:00.000Z",
      }),
      makeApiKey({
        name: "Old",
        status: "revoked",
        revokedAt: "2026-12-16T08:30:00.000Z",
      }),
    ]);
    renderApp("/api-keys");
    const desktop = (await main().findByText("Desktop")).closest("li");
    expect(desktop).toHaveTextContent("Active");
    expect(desktop).toHaveTextContent("alm_...Zz9y");
    expect(desktop).toHaveTextContent("Dec 15, 2026");
    expect(desktop).toHaveTextContent("No expiration");
    const old = main().getByText("Old").closest("li");
    expect(old).toHaveTextContent("Revoked");
    expect(
      within(old as HTMLElement).queryByRole("button", { name: /Revoke/ }),
    ).not.toBeInTheDocument();
  });

  it("shows a retry action when the list fails (CA25)", async () => {
    let calls = 0;
    server.use(
      http.get(`${API}/api-keys`, () => {
        calls += 1;
        return calls === 1
          ? HttpResponse.json({ message: "boom" }, { status: 500 })
          : HttpResponse.json([]);
      }),
    );
    const { user } = renderApp("/api-keys");
    expect(
      await main().findByText("API keys could not be loaded"),
    ).toBeVisible();
    await user.click(main().getByRole("button", { name: "Try again" }));
    expect(await main().findByText("No API keys yet")).toBeInTheDocument();
  });

  it("creates a key and shows the full key once, with a copy action (CA24)", async () => {
    let keys: unknown[] = [];
    let body: unknown;
    server.use(
      http.get(`${API}/api-keys`, () => HttpResponse.json(keys)),
      http.post(`${API}/api-keys`, async ({ request }) => {
        body = await request.json();
        const created = makeApiKey({ name: "Desktop", hint: "alm_...AAAA" });
        keys = [created];
        return HttpResponse.json(
          { ...created, key: FULL_KEY },
          { status: 201 },
        );
      }),
    );
    const { user } = renderApp("/api-keys");
    await main().findByText("No API keys yet");
    await user.type(main().getByLabelText("Name"), "Desktop");
    await user.click(main().getByRole("button", { name: "Create key" }));

    expect(body).toEqual({ name: "Desktop" });
    expect(await main().findByTestId("new-api-key")).toHaveTextContent(
      FULL_KEY,
    );
    expect(main().getByText(/will not be shown again/)).toBeVisible();
    await user.click(main().getByRole("button", { name: "Copy key" }));
    expect(await main().findByRole("button", { name: "Copied" })).toBeVisible();

    // The list shows the hint only.
    const row = (await main().findAllByText("Desktop"))
      .map((node) => node.closest("li"))
      .find(Boolean) as HTMLElement;
    expect(row).toHaveTextContent("alm_...AAAA");
    expect(row).not.toHaveTextContent(FULL_KEY);

    await user.click(main().getByRole("button", { name: "I have saved it" }));
    expect(main().queryByTestId("new-api-key")).not.toBeInTheDocument();
  });

  it("sends the chosen expiration as the end of that day in UTC", async () => {
    let body: { name: string; expiresAt?: string } | undefined;
    listKeys([]);
    server.use(
      http.post(`${API}/api-keys`, async ({ request }) => {
        body = (await request.json()) as typeof body;
        return HttpResponse.json(
          { ...makeApiKey(), key: FULL_KEY },
          { status: 201 },
        );
      }),
    );
    const { user } = renderApp("/api-keys");
    await user.type(await main().findByLabelText("Name"), "Temp");
    await user.type(main().getByLabelText(/Expires on/), "2027-01-31");
    await user.click(main().getByRole("button", { name: "Create key" }));
    await waitFor(() =>
      expect(body).toEqual({
        name: "Temp",
        expiresAt: "2027-01-31T23:59:59.000Z",
      }),
    );
  });

  it("does not submit an empty name and shows the API's message on conflict (CA25)", async () => {
    listKeys([]);
    server.use(
      http.post(`${API}/api-keys`, () =>
        HttpResponse.json(
          { message: "You already have an active API key with this name." },
          { status: 409 },
        ),
      ),
    );
    const { user } = renderApp("/api-keys");
    const create = await main().findByRole("button", { name: "Create key" });
    expect(create).toBeDisabled();
    await user.type(main().getByLabelText("Name"), "Desktop");
    await user.click(create);
    expect(
      await main().findByText(/already have an active API key/),
    ).toBeVisible();
    expect(main().queryByTestId("new-api-key")).not.toBeInTheDocument();
  });

  it("revokes a key only after confirmation (CA24)", async () => {
    const key = makeApiKey({ name: "Desktop" });
    let revoked = false;
    server.use(
      http.get(`${API}/api-keys`, () =>
        HttpResponse.json([
          revoked
            ? {
                ...key,
                status: "revoked",
                revokedAt: "2026-12-17T00:00:00.000Z",
              }
            : key,
        ]),
      ),
      http.delete(`${API}/api-keys/${key.id}`, () => {
        revoked = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { user } = renderApp("/api-keys");
    await user.click(
      await main().findByRole("button", { name: "Revoke Desktop" }),
    );
    expect(revoked).toBe(false);
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText(/stops working immediately/)).toBeVisible();
    await user.click(dialog.getByRole("button", { name: "Revoke key" }));
    await waitFor(() => expect(revoked).toBe(true));
    await waitFor(() =>
      expect(main().getByText("Desktop").closest("li")).toHaveTextContent(
        "Revoked",
      ),
    );
  });
});
