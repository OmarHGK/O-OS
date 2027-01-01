import { describe, expect, it, vi } from 'vitest';
import {
  describeWmoCode,
  WeatherService,
  type FetchLike,
} from '../src/main/weather-service';
import type { WeatherLocationConfig } from '../src/shared/settings-schema';

const CAIRO: WeatherLocationConfig = {
  name: 'Cairo',
  latitude: 30.0444,
  longitude: 31.2357,
  autoDetect: false,
};

describe('WeatherService (Open-Meteo client, WMO codes, cache & offline fallback)', () => {
  it('maps WMO weather interpretation codes accurately', () => {
    expect(describeWmoCode(0)).toBe('Clear Sky');
    expect(describeWmoCode(2)).toBe('Partly Cloudy');
    expect(describeWmoCode(45)).toBe('Fog');
    expect(describeWmoCode(63)).toBe('Moderate Rain');
    expect(describeWmoCode(75)).toBe('Heavy Snow');
    expect(describeWmoCode(95)).toBe('Thunderstorm');
    expect(describeWmoCode(999)).toBe('Unknown');
  });

  it('parses Open-Meteo current weather response and caches for 15 minutes', async () => {
    let now = 1_700_000_000_000;
    const fetchMock = vi.fn<FetchLike>().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        current: {
          temperature_2m: 24.6,
          apparent_temperature: 25.2,
          relative_humidity_2m: 48,
          weather_code: 2,
          wind_speed_10m: 14.3,
          is_day: 1,
        },
      }),
    });

    const service = new WeatherService({
      fetchFn: fetchMock,
      nowFn: () => now,
      cacheTtlMs: 15 * 60 * 1000,
    });

    const first = await service.getCurrent(CAIRO);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const requestedUrl = String(fetchMock.mock.calls[0][0]);
    expect(requestedUrl).toContain('https://api.open-meteo.com/v1/forecast');
    expect(requestedUrl).toContain('latitude=30.0444');
    expect(requestedUrl).toContain('longitude=31.2357');

    expect(first).toMatchObject({
      temperatureC: 24.6,
      apparentTemperatureC: 25.2,
      humidityPct: 48,
      weatherCode: 2,
      condition: 'Partly Cloudy',
      windKph: 14.3,
      isDay: true,
      locationName: 'Cairo',
    });

    // Within 15 minutes -> cache hit (no extra fetch)
    now += 10 * 60 * 1000;
    const cached = await service.getCurrent(CAIRO);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cached.temperatureC).toBe(24.6);

    // Explicit forceRefresh -> bypasses cache
    await service.getCurrent(CAIRO, true);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // After 15 minutes TTL expires -> fetches again
    now += 16 * 60 * 1000;
    await service.getCurrent(CAIRO);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('degrades gracefully on network errors and returns stale cache when available', async () => {
    let now = 1_700_000_000_000;
    const failingFetch = vi.fn<FetchLike>().mockRejectedValue(new Error('ENOTFOUND'));

    const coldService = new WeatherService({
      fetchFn: failingFetch,
      nowFn: () => now,
    });

    const offline = await coldService.getCurrent(CAIRO);
    expect(offline.condition).toBe('Offline');
    expect(offline.weatherCode).toBe(-1);
    expect(offline.locationName).toBe('Cairo');

    // Warm cache, then simulate subsequent offline failure -> serves stale data
    const flakyFetch = vi
      .fn<FetchLike>()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          current: {
            temperature_2m: 19.4,
            apparent_temperature: 18.9,
            weather_code: 0,
            wind_speed_10m: 8.2,
            is_day: 0,
          },
        }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        json: async () => ({}),
      });

    const warmService = new WeatherService({
      fetchFn: flakyFetch,
      nowFn: () => now,
      cacheTtlMs: 15 * 60 * 1000,
    });

    const live = await warmService.getCurrent(CAIRO);
    expect(live.temperatureC).toBe(19.4);
    expect(live.isDay).toBe(false);

    now += 20 * 60 * 1000;
    const fallback = await warmService.getCurrent(CAIRO);
    expect(flakyFetch).toHaveBeenCalledTimes(2);
    expect(fallback.temperatureC).toBe(19.4);
    expect(fallback.condition).toBe('Clear Sky');
  });
});
