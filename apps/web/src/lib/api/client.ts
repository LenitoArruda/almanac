import { getApiUrl } from "@/lib/env";

export type ApiErrorKind = "http" | "network";

/**
 * Normalized API error. Messages are fixed, human-readable strings: they never
 * include the request URL (webhook URLs carry a secret token) or server internals.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly kind: ApiErrorKind;
  readonly fieldErrors: Record<string, string>;
  readonly serverMessage: string | null;

  constructor(init: {
    status: number;
    kind: ApiErrorKind;
    message: string;
    fieldErrors?: Record<string, string>;
    serverMessage?: string | null;
  }) {
    super(init.message);
    this.name = "ApiError";
    this.status = init.status;
    this.kind = init.kind;
    this.fieldErrors = init.fieldErrors ?? {};
    this.serverMessage = init.serverMessage ?? null;
  }
}

const NETWORK_MESSAGE =
  "Could not reach the API. Check that it is running and try again.";

function humanMessage(status: number): string {
  if (status === 404) return "Not found.";
  if (status === 409) return "This change conflicts with an existing record.";
  if (status === 400) return "Some fields are invalid.";
  if (status >= 500) return "The API had a problem. Try again in a moment.";
  return "The request failed. Try again.";
}

type ErrorBody = {
  message?: unknown;
  errors?: unknown;
};

async function toApiError(response: Response): Promise<ApiError> {
  const body: ErrorBody = await (response.json() as Promise<ErrorBody>).catch(
    () => ({}),
  );

  const fieldErrors: Record<string, string> = {};
  if (Array.isArray(body.errors)) {
    for (const entry of body.errors as unknown[]) {
      if (typeof entry === "object" && entry !== null) {
        const { path, message } = entry as {
          path?: unknown;
          message?: unknown;
        };
        if (typeof path === "string" && typeof message === "string") {
          fieldErrors[path] ??= message;
        }
      }
    }
  }

  const serverMessage =
    typeof body.message === "string"
      ? body.message
      : Array.isArray(body.message)
        ? body.message.filter((m) => typeof m === "string").join(" ")
        : null;

  return new ApiError({
    status: response.status,
    kind: "http",
    message: humanMessage(response.status),
    fieldErrors,
    serverMessage,
  });
}

export async function apiRequest<T>(
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  body?: unknown,
): Promise<T> {
  // FormData sets its own multipart Content-Type (with the boundary).
  const isForm = body instanceof FormData;
  let response: Response;
  try {
    response = await fetch(`${getApiUrl()}${path}`, {
      method,
      headers:
        body === undefined || isForm
          ? undefined
          : { "Content-Type": "application/json" },
      body:
        body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError({
      status: 0,
      kind: "network",
      message: NETWORK_MESSAGE,
    });
  }

  if (!response.ok) {
    throw await toApiError(response);
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}
