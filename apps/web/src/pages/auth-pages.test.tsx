import { act, screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { makeAgent } from "@/test/factories";
import { renderApp } from "@/test/render";
import { API, server, TEST_USER } from "@/test/server";

const PASSWORD = "correct horse battery";

const unauthorized = () =>
  HttpResponse.json(
    { statusCode: 401, message: "Unauthorized" },
    { status: 401 },
  );

function signedOut() {
  server.use(http.get(`${API}/auth/me`, unauthorized));
}

async function fillCredentials(
  user: ReturnType<typeof renderApp>["user"],
  email = "ada@example.com",
  password = PASSWORD,
) {
  await user.type(screen.getByLabelText("Email"), email);
  await user.type(screen.getByLabelText("Password"), password);
}

describe("route protection", () => {
  it("shows a neutral loading state, then sends a visitor to /login and back after signing in", async () => {
    signedOut();
    server.use(
      http.get(`${API}/agents`, () => HttpResponse.json([])),
      http.post(`${API}/auth/login`, () => HttpResponse.json(TEST_USER)),
    );
    const { router, user } = renderApp("/agents/new", { session: "probe" });

    expect(
      screen.getByRole("status", { name: "Checking your session" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Sign in" })).toBeNull();

    expect(
      await screen.findByRole("heading", { name: "Sign in" }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/login");
    // No notice for a visitor who simply was not signed in.
    expect(
      screen.queryByText("Your session expired. Sign in again."),
    ).toBeNull();

    await fillCredentials(user);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/agents/new"),
    );
    expect(
      await screen.findByRole("heading", { name: /new agent/i }),
    ).toBeInTheDocument();
    // The session is a cookie managed by the browser: nothing is stored by the app.
    expect(Object.keys({ ...sessionStorage })).toEqual([]);
    expect(
      Object.keys({ ...localStorage }).filter((k) => k !== "theme"),
    ).toEqual([]);
  });

  it.each(["/agents", "/agents/new", "/rag", "/nowhere"])(
    "redirects %s to /login without a session",
    async (path) => {
      signedOut();
      const { router } = renderApp(path, { session: "probe" });
      await screen.findByRole("heading", { name: "Sign in" });
      expect(router.state.location.pathname).toBe("/login");
    },
  );

  it("redirects a signed-in user away from /login and /signup", async () => {
    const { router } = renderApp("/login", { session: "probe" });
    await waitFor(() => expect(router.state.location.pathname).toBe("/agents"));
    await act(() => router.navigate("/signup"));
    await waitFor(() => expect(router.state.location.pathname).toBe("/agents"));
  });

  it("offers a retry when the session cannot be checked", async () => {
    let calls = 0;
    server.use(
      http.get(`${API}/auth/me`, () => {
        calls += 1;
        return calls === 1
          ? HttpResponse.json({ message: "boom" }, { status: 500 })
          : HttpResponse.json(TEST_USER);
      }),
      http.get(`${API}/agents`, () => HttpResponse.json([])),
    );
    const { user, router } = renderApp("/agents", { session: "probe" });
    expect(
      await screen.findByText("Could not check your session"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Sign in" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findAllByText(TEST_USER.email);
    expect(router.state.location.pathname).toBe("/agents");
  });
});

describe("login page", () => {
  it("validates before sending and never sends an invalid form", async () => {
    signedOut();
    let called = false;
    server.use(
      http.post(`${API}/auth/login`, () => {
        called = true;
        return HttpResponse.json(TEST_USER);
      }),
    );
    const { user } = renderApp("/login", { session: "probe" });
    await screen.findByRole("heading", { name: "Sign in" });
    await user.type(screen.getByLabelText("Email"), "not-an-email");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(
      await screen.findByText("Enter a valid email address."),
    ).toBeInTheDocument();
    expect(screen.getByText("Enter your password.")).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(called).toBe(false);
  });

  it("signs in and lands on /agents by default", async () => {
    signedOut();
    let body: unknown;
    server.use(
      http.get(`${API}/agents`, () => HttpResponse.json([])),
      http.post(`${API}/auth/login`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(TEST_USER);
      }),
    );
    const { router, user } = renderApp("/login", { session: "probe" });
    await screen.findByRole("heading", { name: "Sign in" });
    await fillCredentials(user, "  ada@example.com ");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/agents"));
    expect(body).toEqual({ email: "ada@example.com", password: PASSWORD });
    expect(
      (await screen.findAllByText(TEST_USER.email)).length,
    ).toBeGreaterThan(0);
  });

  it("shows one generic message for 401, never which part is wrong, and re-enables the form", async () => {
    signedOut();
    server.use(
      http.post(`${API}/auth/login`, () =>
        HttpResponse.json(
          { message: "Invalid email or password." },
          { status: 401 },
        ),
      ),
    );
    const { user, router } = renderApp("/login", { session: "probe" });
    await screen.findByRole("heading", { name: "Sign in" });
    await fillCredentials(user);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Invalid email or password.",
    );
    expect(screen.getByLabelText("Email")).not.toHaveAttribute("aria-invalid");
    expect(screen.getByLabelText("Password")).not.toHaveAttribute(
      "aria-invalid",
    );
    expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled();
    expect(router.state.location.pathname).toBe("/login");
  });

  it("shows the server message when too many attempts were made (429)", async () => {
    signedOut();
    server.use(
      http.post(`${API}/auth/login`, () =>
        HttpResponse.json(
          { message: "Too many attempts. Try again in 15 minutes." },
          { status: 429 },
        ),
      ),
    );
    const { user } = renderApp("/login", { session: "probe" });
    await screen.findByRole("heading", { name: "Sign in" });
    await fillCredentials(user);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Too many attempts. Try again in 15 minutes.",
    );
  });

  it("shows a loading state while the request is in flight", async () => {
    signedOut();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.get(`${API}/agents`, () => HttpResponse.json([])),
      http.post(`${API}/auth/login`, async () => {
        await gate;
        return HttpResponse.json(TEST_USER);
      }),
    );
    const { user } = renderApp("/login", { session: "probe" });
    await screen.findByRole("heading", { name: "Sign in" });
    await fillCredentials(user);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(
      await screen.findByRole("button", { name: /Signing in/ }),
    ).toBeDisabled();
    release();
    await screen.findAllByText(TEST_USER.email);
  });

  it("toggles password visibility and links to sign up", async () => {
    signedOut();
    const { user, router } = renderApp("/login", { session: "probe" });
    await screen.findByRole("heading", { name: "Sign in" });
    const password = screen.getByLabelText("Password");
    expect(password).toHaveAttribute("type", "password");
    await user.click(screen.getByRole("button", { name: "Show password" }));
    expect(password).toHaveAttribute("type", "text");
    await user.click(screen.getByRole("link", { name: "Create an account" }));
    expect(router.state.location.pathname).toBe("/signup");
  });
});

describe("signup page", () => {
  it("creates the account and continues on /login with a notice (no automatic sign-in)", async () => {
    signedOut();
    let body: unknown;
    server.use(
      http.post(`${API}/auth/signup`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(TEST_USER, { status: 201 });
      }),
    );
    const { user, router } = renderApp("/signup", { session: "probe" });
    await screen.findByRole("heading", { name: "Create an account" });
    await fillCredentials(user);
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(
      await screen.findByText("Account created. Sign in to continue."),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/login");
    expect(body).toEqual({ email: "ada@example.com", password: PASSWORD });
    expect(
      screen.getByRole("heading", { name: "Sign in" }),
    ).toBeInTheDocument();
  });

  it("validates the 12 to 128 character policy before sending", async () => {
    signedOut();
    let called = false;
    server.use(
      http.post(`${API}/auth/signup`, () => {
        called = true;
        return HttpResponse.json(TEST_USER, { status: 201 });
      }),
    );
    const { user } = renderApp("/signup", { session: "probe" });
    await screen.findByRole("heading", { name: "Create an account" });
    expect(screen.getByText("12 to 128 characters.")).toBeInTheDocument();
    await fillCredentials(user, "ada@example.com", "short");
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(
      await screen.findByText("Use at least 12 characters."),
    ).toBeInTheDocument();
    expect(called).toBe(false);
  });

  it("reports an email that is already registered (409) on the email field", async () => {
    signedOut();
    server.use(
      http.post(`${API}/auth/signup`, () =>
        HttpResponse.json({ message: "Conflict" }, { status: 409 }),
      ),
    );
    const { user, router } = renderApp("/signup", { session: "probe" });
    await screen.findByRole("heading", { name: "Create an account" });
    await fillCredentials(user);
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(
      await screen.findByText("An account with this email already exists."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(router.state.location.pathname).toBe("/signup");
  });

  it("maps server validation errors (400) to fields", async () => {
    signedOut();
    server.use(
      http.post(`${API}/auth/signup`, () =>
        HttpResponse.json(
          {
            message: "Validation failed.",
            errors: [{ path: "password", message: "Password is too common." }],
          },
          { status: 400 },
        ),
      ),
    );
    const { user } = renderApp("/signup", { session: "probe" });
    await screen.findByRole("heading", { name: "Create an account" });
    await fillCredentials(user);
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(
      await screen.findByText("Password is too common."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
  });

  it("shows the server message when sign-ups are rate limited (429)", async () => {
    signedOut();
    server.use(
      http.post(`${API}/auth/signup`, () =>
        HttpResponse.json({ message: "Too many sign-ups." }, { status: 429 }),
      ),
    );
    const { user } = renderApp("/signup", { session: "probe" });
    await screen.findByRole("heading", { name: "Create an account" });
    await fillCredentials(user);
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Too many sign-ups.",
    );
  });
});

describe("session expiry", () => {
  it("clears the cache, shows the notice and goes to /login when another call answers 401", async () => {
    const agent = makeAgent({ name: "Private agent" });
    server.use(http.get(`${API}/agents`, () => HttpResponse.json([agent])));
    const { router, queryClient } = renderApp("/agents");
    expect(
      (await screen.findAllByText("Private agent")).length,
    ).toBeGreaterThan(0);
    expect(queryClient.getQueryCache().getAll().length).toBeGreaterThan(0);

    server.use(http.get(`${API}/agents`, unauthorized));
    await queryClient.invalidateQueries();

    expect(
      await screen.findByText("Your session expired. Sign in again."),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/login");
    expect(screen.queryByText("Private agent")).toBeNull();
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    // The page the user was on is remembered for after the next sign-in.
    expect(router.state.location.state).toMatchObject({
      from: { pathname: "/agents" },
      expired: true,
    });
  });

  it("leaves an unsaved form without asking when the session ended", async () => {
    server.use(
      http.get(`${API}/agents`, () => HttpResponse.json([])),
      http.post(`${API}/agents`, unauthorized),
    );
    const { user, router } = renderApp("/agents/new");
    await user.type(await screen.findByLabelText("Name"), "Draft");
    await user.type(screen.getByLabelText("System prompt"), "Go");
    await user.click(screen.getByRole("button", { name: "Create agent" }));
    await screen.findByRole("heading", { name: "Sign in" });
    expect(router.state.location.pathname).toBe("/login");
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});

describe("sign out", () => {
  it("shows the account, ends the session, clears all data and goes to /login", async () => {
    const agent = makeAgent({ name: "Private agent" });
    let loggedOut = false;
    server.use(
      http.get(`${API}/agents`, () => HttpResponse.json([agent])),
      http.post(`${API}/auth/logout`, () => {
        loggedOut = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { user, router, queryClient } = renderApp("/agents");
    expect(
      (await screen.findAllByText("Private agent")).length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByText(TEST_USER.email).length).toBeGreaterThan(0);

    await user.click(screen.getAllByRole("button", { name: "Sign out" })[0]!);

    expect(
      await screen.findByRole("heading", { name: "Sign in" }),
    ).toBeInTheDocument();
    expect(loggedOut).toBe(true);
    expect(router.state.location.pathname).toBe("/login");
    expect(screen.queryByText("Private agent")).toBeNull();
    expect(screen.queryByText(TEST_USER.email)).toBeNull();
    expect(
      screen.queryByText("Your session expired. Sign in again."),
    ).toBeNull();
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);

    // Going back to the console is not possible without signing in again.
    await act(() => router.navigate("/agents"));
    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
    expect(
      screen.getByRole("heading", { name: "Sign in" }),
    ).toBeInTheDocument();
  });

  it("stays signed in and says so when the API could not be reached", async () => {
    server.use(
      http.get(`${API}/agents`, () => HttpResponse.json([])),
      http.post(`${API}/auth/logout`, () => HttpResponse.error()),
    );
    const { user, router } = renderApp("/agents");
    await user.click(screen.getAllByRole("button", { name: "Sign out" })[0]!);
    expect(
      await screen.findByText("Could not sign out. Try again."),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/agents");
    expect(
      within(screen.getByRole("main")).queryByRole("heading", {
        name: "Sign in",
      }),
    ).toBeNull();
  });
});
