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
  if (status === 401) return "Your session expired. Sign in again.";
  if (status === 429) return "Too many attempts. Try again later.";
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

export async function toApiError(response: Response): Promise<ApiError> {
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

type UnauthorizedHandler = () => void;

let unauthorizedHandler: UnauthorizedHandler | null = null;

/**
 * Registers the single listener told when a request answers 401 (session
 * missing, expired or ended). Returns a function that unregisters it.
 * Auth calls and calls made with `expireSessionOn401: false` never signal it.
 */
export function setUnauthorizedHandler(
  handler: UnauthorizedHandler | null,
): () => void {
  unauthorizedHandler = handler;
  return () => {
    if (unauthorizedHandler === handler) unauthorizedHandler = null;
  };
}

export type RequestOptions = {
  /**
   * Whether a 401 means "the session ended" (default). Turn off for calls where
   * 401 has another meaning (wrong credentials, public endpoints).
   */
  expireSessionOn401?: boolean;
};

export async function apiRequest<T>(
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  body?: unknown,
  options: RequestOptions = {},
): Promise<T> {
  // FormData sets its own multipart Content-Type (with the boundary).
  const isForm = body instanceof FormData;
  let response: Response;
  try {
    response = await fetch(`${getApiUrl()}${path}`, {
      method,
      // The session is an HttpOnly cookie set by the API: it is only sent when asked.
      credentials: "include",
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
    const error = await toApiError(response);
    if (response.status === 401 && options.expireSessionOn401 !== false) {
      unauthorizedHandler?.();
    }
    throw error;
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

/** Tells the app that a request answered 401, for calls that do not go through `apiRequest` (streams). */
export function signalUnauthorized(): void {
  unauthorizedHandler?.();
}

export const NETWORK_ERROR = () =>
  new ApiError({ status: 0, kind: "network", message: NETWORK_MESSAGE });
