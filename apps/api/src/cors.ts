import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface.js';

/**
 * Builds the CORS options for the web console.
 *
 * Returns `null` when `WEB_ORIGIN` is missing or blank so CORS stays disabled
 * (fail-safe: never allow an arbitrary origin). The origin is passed as an
 * array so the middleware only echoes it back for a matching request origin.
 * Credentials are allowed because the session cookie must reach the API.
 */
export function buildCorsOptions(
  webOrigin: string | undefined,
): CorsOptions | null {
  const origin = webOrigin?.trim().replace(/\/+$/, '');
  if (!origin) {
    return null;
  }

  return {
    origin: [origin],
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type'],
    // The session travels in an HttpOnly cookie (spec 016); the origin is a single, exact match.
    credentials: true,
    maxAge: 600,
  };
}
