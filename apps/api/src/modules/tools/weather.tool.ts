import { z } from 'zod';

export const getTemperatureInputSchema = z.object({
  latitude: z
    .number()
    .min(-90)
    .max(90)
    .describe('Latitude in decimal degrees, e.g. -23.5505 for São Paulo'),
  longitude: z
    .number()
    .min(-180)
    .max(180)
    .describe('Longitude in decimal degrees, e.g. -46.6333 for São Paulo'),
});

export type GetTemperatureInput = z.infer<typeof getTemperatureInputSchema>;

export type GetTemperatureResult = {
  latitude: number;
  longitude: number;
  temperature: number;
  unit: string;
  time: string;
};

const OPEN_METEO_URL = 'https://api.open-meteo.com/v1/forecast';

const openMeteoResponseSchema = z.object({
  current: z.object({ time: z.string(), temperature_2m: z.number() }),
  current_units: z.object({ temperature_2m: z.string() }),
});

/** Fetches the current air temperature (2 m) for a coordinate from Open-Meteo. */
export async function getTemperature(
  input: GetTemperatureInput,
  fetchImpl: typeof fetch = fetch,
): Promise<GetTemperatureResult> {
  const url = new URL(OPEN_METEO_URL);
  url.searchParams.set('latitude', String(input.latitude));
  url.searchParams.set('longitude', String(input.longitude));
  url.searchParams.set('current', 'temperature_2m');

  const response = await fetchImpl(url, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) {
    throw new Error(`Weather service responded with ${response.status}`);
  }

  const parsed = openMeteoResponseSchema.safeParse(await response.json());
  if (!parsed.success) {
    throw new Error('Weather service returned an unexpected response');
  }

  return {
    latitude: input.latitude,
    longitude: input.longitude,
    temperature: parsed.data.current.temperature_2m,
    unit: parsed.data.current_units.temperature_2m,
    // Open-Meteo returns UTC (GMT) by default.
    time: `${parsed.data.current.time}Z`,
  };
}
