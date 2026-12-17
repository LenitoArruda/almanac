import { apiRequest } from "./client";
import type { ApiKey, CreatedApiKey } from "./types";

export const listApiKeys = () => apiRequest<ApiKey[]>("GET", "/api-keys");

export const createApiKey = (payload: { name: string; expiresAt?: string }) =>
  apiRequest<CreatedApiKey>("POST", "/api-keys", payload);

export const revokeApiKey = (id: string) =>
  apiRequest<void>("DELETE", `/api-keys/${encodeURIComponent(id)}`);
