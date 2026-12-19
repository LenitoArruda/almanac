import { ApiError } from "@/lib/api/client";

// Mirrors the API limit (spec 025); the API enforces it too.
export const API_KEY_NAME_MAX = 80;

/** Message for a failed /api-keys call; the API's message is safe to show for 400 and 409. */
export function apiKeyErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.fieldErrors.name) return error.fieldErrors.name;
    if (error.fieldErrors.expiresAt) return error.fieldErrors.expiresAt;
    if ([400, 409].includes(error.status) && error.serverMessage) {
      return error.serverMessage;
    }
    return error.message;
  }
  return "Something went wrong. Try again.";
}

/** End of the chosen day in UTC, as the API expects; null for an empty field. */
export function expiryFromDate(date: string): string | null {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? `${date}T23:59:59.000Z` : null;
}
