import type { ReactNode } from "react";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { Wordmark } from "@/components/ui/logo";

export function AuthLayout({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <div className="min-h-dvh">
      <header className="flex items-center justify-between px-4 py-3 sm:px-8">
        <Wordmark />
        <ThemeToggle />
      </header>
      <main id="main" className="mx-auto w-full max-w-sm px-4 py-10 sm:py-16">
        <div className="space-y-2 border-b border-line pb-6">
          <h1 className="text-3xl">{title}</h1>
          <p className="text-muted">{description}</p>
        </div>
        <div className="space-y-6 pt-6">{children}</div>
      </main>
    </div>
  );
}

/** Informational message (session expired, account created). */
export function Notice({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="border-l-2 border-accent pl-3 text-sm">
      {children}
    </p>
  );
}

/** Form-level failure the user must hear about right away. */
export function FormError({ children }: { children?: string | null }) {
  if (!children) return null;
  return (
    <p
      role="alert"
      className="rounded-md border border-accent px-3 py-2 text-sm text-accent"
    >
      {children}
    </p>
  );
}
