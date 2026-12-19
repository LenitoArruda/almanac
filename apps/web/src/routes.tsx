import { Navigate, type RouteObject } from "react-router";
import { AuthProvider } from "@/components/auth/auth-provider";
import { GuestOnly, RequireAuth } from "@/components/auth/route-guards";
import { AppShell } from "@/components/layout/app-shell";
import { NotFoundState } from "@/components/layout/states";
import type { AuthUser } from "@/lib/api/types";
import { AgentDetailPage } from "@/pages/agent-detail-page";
import { CreateAgentPage, EditAgentPage } from "@/pages/agent-form-page";
import { ApiKeysPage } from "@/pages/api-keys-page";
import { AgentsListPage } from "@/pages/agents-list-page";
import { ChatPage } from "@/pages/chat-page";
import { LiveAgentsPage } from "@/pages/live-agents-page";
import { LoginPage } from "@/pages/login-page";
import { PersonalAiPage } from "@/pages/personal-ai-page";
import { RagPage } from "@/pages/rag-page";
import { SignupPage } from "@/pages/signup-page";

/**
 * `initialUser` starts the app already signed in (skipping the first /auth/me
 * probe). It exists for tests; the app itself always probes.
 */
export function createRoutes(options: { initialUser?: AuthUser } = {}) {
  const routes: RouteObject[] = [
    {
      element: <AuthProvider initialUser={options.initialUser} />,
      children: [
        {
          element: <GuestOnly />,
          children: [
            { path: "login", element: <LoginPage /> },
            { path: "signup", element: <SignupPage /> },
          ],
        },
        {
          element: <RequireAuth />,
          children: [
            {
              // Full screen, outside the AppShell. Loaded on demand (CA12): the page, and
              // through it Three.js, is a separate chunk the rest of the console never fetches.
              path: "office",
              lazy: async () => ({
                Component: (await import("@/pages/office-page")).OfficePage,
              }),
            },
            // Full screen too, no shell: just the conversation (spec 040).
            { path: "chat", element: <ChatPage /> },
            // Its own product surface, outside the shell and not in the menu (spec 042).
            { path: "personal-ai", element: <PersonalAiPage /> },
            {
              element: <AppShell />,
              children: [
                { index: true, element: <Navigate to="/agents" replace /> },
                { path: "agents", element: <AgentsListPage /> },
                { path: "agents/new", element: <CreateAgentPage /> },
                { path: "agents/:id", element: <AgentDetailPage /> },
                { path: "agents/:id/edit", element: <EditAgentPage /> },
                { path: "live", element: <LiveAgentsPage /> },
                { path: "rag", element: <RagPage /> },
                { path: "api-keys", element: <ApiKeysPage /> },
                {
                  path: "*",
                  element: <NotFoundState title="Page not found" />,
                },
              ],
            },
          ],
        },
      ],
    },
  ];
  return routes;
}
