import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";

export const API = "http://api.test";

export const TEST_USER = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "ada@example.com",
};

export const TEST_TOOL = {
  id: "get_temperature",
  name: "Get temperature",
  description:
    "Returns the current air temperature (°C) for a latitude and longitude.",
  parameters: [
    { name: "latitude", type: "number", description: "Latitude" },
    { name: "longitude", type: "number", description: "Longitude" },
  ],
};

// Defaults restored after every test (server.resetHandlers).
export const server = setupServer(
  // Signed in by default; a test overrides it with a 401 to act as a visitor.
  http.get(`${API}/auth/me`, () => HttpResponse.json(TEST_USER)),
  http.get(`${API}/tools`, () => HttpResponse.json([TEST_TOOL])),
);
