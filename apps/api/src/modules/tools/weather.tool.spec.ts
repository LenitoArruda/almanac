import { describe, expect, it, vi } from 'vitest';
import { getTemperature, getTemperatureInputSchema } from './weather.tool.js';

const sample = {
  current_units: { temperature_2m: '°C' },
  current: { time: '2026-12-09T23:00', temperature_2m: 21.2 },
};

describe('getTemperature', () => {
  it('queries Open-Meteo with the coordinates and maps the result', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify(sample), { status: 200 }));

    const result = await getTemperature(
      { latitude: -23.5505, longitude: -46.6333 },
      fetchImpl as never,
    );

    const url = fetchImpl.mock.calls[0]?.[0] as URL;
    expect(url.origin + url.pathname).toBe(
      'https://api.open-meteo.com/v1/forecast',
    );
    expect(url.searchParams.get('latitude')).toBe('-23.5505');
    expect(url.searchParams.get('longitude')).toBe('-46.6333');
    expect(url.searchParams.get('current')).toBe('temperature_2m');
    expect(result).toEqual({
      latitude: -23.5505,
      longitude: -46.6333,
      temperature: 21.2,
      unit: '°C',
      time: '2026-12-09T23:00Z',
    });
  });

  it('fails on non-OK or malformed responses', async () => {
    await expect(
      getTemperature(
        { latitude: 0, longitude: 0 },
        vi.fn().mockResolvedValue(new Response('x', { status: 503 })) as never,
      ),
    ).rejects.toThrow('503');
    await expect(
      getTemperature(
        { latitude: 0, longitude: 0 },
        vi.fn().mockResolvedValue(new Response('{}', { status: 200 })) as never,
      ),
    ).rejects.toThrow('unexpected');
  });

  it('validates coordinate ranges', () => {
    expect(
      getTemperatureInputSchema.safeParse({ latitude: 91, longitude: 0 })
        .success,
    ).toBe(false);
    expect(
      getTemperatureInputSchema.safeParse({ latitude: 0, longitude: -181 })
        .success,
    ).toBe(false);
    expect(
      getTemperatureInputSchema.safeParse({ latitude: -23.5, longitude: -46.6 })
        .success,
    ).toBe(true);
  });
});
