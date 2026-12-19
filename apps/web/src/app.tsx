import { QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { createBrowserRouter, RouterProvider } from "react-router";
import { Toaster } from "@/components/ui/sonner";
import { createQueryClient } from "@/hooks/agents";
import { ConfigError, getApiUrl } from "@/lib/env";
import { createRoutes } from "@/routes";

function ConfigErrorScreen({ message }: { message: string }) {
  return (
    <main className="mx-auto max-w-xl space-y-3 px-6 py-16" role="alert">
      <h1 className="text-3xl">Configuration problem</h1>
      <p className="text-muted">{message}</p>
    </main>
  );
}

export function App() {
  const [config] = useState(() => {
    try {
      getApiUrl();
      return { error: null as string | null };
    } catch (error) {
      return {
        error:
          error instanceof ConfigError
            ? error.message
            : "Invalid configuration.",
      };
    }
  });
  const [queryClient] = useState(createQueryClient);
  const [router] = useState(() => createBrowserRouter(createRoutes()));

  if (config.error) return <ConfigErrorScreen message={config.error} />;

  return (
    <QueryClientProvider client={queryClient}>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      <RouterProvider router={router} />
      <Toaster />
    </QueryClientProvider>
  );
}
