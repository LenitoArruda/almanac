import { Navigate, type RouteObject } from "react-router";
import { AppShell } from "@/components/layout/app-shell";
import { NotFoundState } from "@/components/layout/states";
import { AgentDetailPage } from "@/pages/agent-detail-page";
import { CreateAgentPage, EditAgentPage } from "@/pages/agent-form-page";
import { AgentsListPage } from "@/pages/agents-list-page";
import { RagPage } from "@/pages/rag-page";

export const routes: RouteObject[] = [
  {
    element: <AppShell />,
    children: [
      { index: true, element: <Navigate to="/agents" replace /> },
      { path: "agents", element: <AgentsListPage /> },
      { path: "agents/new", element: <CreateAgentPage /> },
      { path: "agents/:id", element: <AgentDetailPage /> },
      { path: "agents/:id/edit", element: <EditAgentPage /> },
      { path: "rag", element: <RagPage /> },
      { path: "*", element: <NotFoundState title="Page not found" /> },
    ],
  },
];
