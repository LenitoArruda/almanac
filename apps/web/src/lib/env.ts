export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

/**
 * Returns the API base URL (no trailing slash).
 * Read at call time so a missing `VITE_API_URL` fails explicitly instead of
 * falling back to a hard-coded host.
 */
export function getApiUrl(): string {
  const raw: unknown = import.meta.env.VITE_API_URL;
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value) {
    throw new ConfigError(
      "VITE_API_URL is not set. Add it to apps/web/.env (see .env.example) and restart the dev server.",
    );
  }
  return value.replace(/\/+$/, "");
}
