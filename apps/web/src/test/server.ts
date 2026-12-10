import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";

export const API = "http://api.test";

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
  http.get(`${API}/tools`, () => HttpResponse.json([TEST_TOOL])),
);
