import { QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { Toaster } from "@/components/ui/sonner";
import { createQueryClient } from "@/hooks/agents";
import { createRoutes } from "@/routes";
import { TEST_USER } from "@/test/server";

type RenderOptions = {
  /**
   * `preloaded` (default): the user is already signed in, so page tests do not
   * wait for the session probe. `probe`: the app asks GET /auth/me like it does
   * in the browser (the default MSW handler answers with TEST_USER; override it
   * with a 401 to test a signed-out visitor).
   */
  session?: "preloaded" | "probe";
};

export function renderApp(path: string, options: RenderOptions = {}) {
  const router = createMemoryRouter(
    createRoutes(options.session === "probe" ? {} : { initialUser: TEST_USER }),
    { initialEntries: [path] },
  );
  const queryClient = createQueryClient();
  const user = userEvent.setup();
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      <Toaster />
    </QueryClientProvider>,
  );
  return { router, user, queryClient, ...utils };
}
