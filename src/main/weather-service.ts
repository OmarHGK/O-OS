import type { WeatherData } from '../shared/ipc-types';
import type { WeatherLocationConfig } from '../shared/settings-schema';

export type FetchLike = (
  input: string | URL,
  init?: RequestInit
) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

interface OpenMeteoCurrentPayload {
  temperature_2m?: number;
  apparent_temperature?: number;
  relative_humidity_2m?: number;
  weather_code?: number;
  wind_speed_10m?: number;
  is_day?: number;
}

interface OpenMeteoResponse {
  current?: OpenMeteoCurrentPayload;
}

export interface WeatherServiceOptions {
  fetchFn?: FetchLike;
  cacheTtlMs?: number;
  nowFn?: () => number;
}

const WMO_DESCRIPTIONS: Record<number, string> = {
  0: 'Clear Sky',
  1: 'Mainly Clear',
  2: 'Partly Cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Rime Fog',
  51: 'Light Drizzle',
  53: 'Moderate Drizzle',
  55: 'Dense Drizzle',
  56: 'Light Freezing Drizzle',
  57: 'Dense Freezing Drizzle',
  61: 'Slight Rain',
  63: 'Moderate Rain',
  65: 'Heavy Rain',
  66: 'Light Freezing Rain',
  67: 'Heavy Freezing Rain',
  71: 'Slight Snow',
  73: 'Moderate Snow',
  75: 'Heavy Snow',
  77: 'Snow Grains',
  80: 'Slight Rain Showers',
  81: 'Moderate Rain Showers',
  82: 'Violent Rain Showers',
  85: 'Slight Snow Showers',
  86: 'Heavy Snow Showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm with Slight Hail',
  99: 'Thunderstorm with Heavy Hail',
};

export function describeWmoCode(code: number): string {
  if (!Number.isFinite(code)) return 'Unknown';
  return WMO_DESCRIPTIONS[code] ?? 'Unknown';
}

interface CachedEntry {
  key: string;
  data: WeatherData;
  fetchedAt: number;
}

export class WeatherService {
  private readonly fetchFn: FetchLike;
  private readonly cacheTtlMs: number;
  private readonly nowFn: () => number;
  private cache: CachedEntry | null = null;

  constructor(options: WeatherServiceOptions = {}) {
    this.fetchFn =
      options.fetchFn ?? ((input, init) => globalThis.fetch(input, init));
    this.cacheTtlMs = options.cacheTtlMs ?? 15 * 60 * 1000;
    this.nowFn = options.nowFn ?? (() => Date.now());
  }

  private static makeCacheKey(loc: WeatherLocationConfig): string {
    return `${loc.latitude.toFixed(4)},${loc.longitude.toFixed(4)}`;
  }

  private static buildUrl(loc: WeatherLocationConfig): string {
    const params = new URLSearchParams({
      latitude: String(loc.latitude),
      longitude: String(loc.longitude),
      current:
        'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day',
      timezone: 'auto',
    });
    return `https://api.open-meteo.com/v1/forecast?${params.toString()}`;
  }

  private makeOfflineFallback(loc: WeatherLocationConfig): WeatherData {
    return {
      temperatureC: 0,
      apparentTemperatureC: 0,
      weatherCode: -1,
      condition: 'Offline',
      isDay: true,
      humidityPct: 0,
      windKph: 0,
      locationName: loc.name || 'Local',
      latitude: loc.latitude,
      longitude: loc.longitude,
      updatedAt: this.nowFn(),
    };
  }

  clearCache(): void {
    this.cache = null;
  }

  async getCurrent(
    location: WeatherLocationConfig,
    forceRefresh = false
  ): Promise<WeatherData> {
    const key = WeatherService.makeCacheKey(location);
    const now = this.nowFn();

    if (
      !forceRefresh &&
      this.cache &&
      this.cache.key === key &&
      now - this.cache.fetchedAt < this.cacheTtlMs
    ) {
      return {
        ...this.cache.data,
        locationName: location.name || this.cache.data.locationName,
      };
    }

    const url = WeatherService.buildUrl(location);

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      let res;
      try {
        res = await this.fetchFn(url, { signal: controller.signal });
      } finally {
        clearTimeout(timeout);
      }

      if (!res.ok) {
        throw new Error(`Open-Meteo HTTP ${res.status}`);
      }

      const payload = (await res.json()) as OpenMeteoResponse;
      const cur = payload?.current;
      if (!cur || typeof cur.temperature_2m !== 'number') {
        throw new Error('Invalid Open-Meteo response payload');
      }

      const weatherCode =
        typeof cur.weather_code === 'number' ? cur.weather_code : 0;

      const data: WeatherData = {
        temperatureC: Math.round(cur.temperature_2m * 10) / 10,
        apparentTemperatureC:
          typeof cur.apparent_temperature === 'number'
            ? Math.round(cur.apparent_temperature * 10) / 10
            : Math.round(cur.temperature_2m * 10) / 10,
        weatherCode,
        condition: describeWmoCode(weatherCode),
        isDay: cur.is_day !== 0,
        humidityPct:
          typeof cur.relative_humidity_2m === 'number'
            ? Math.round(cur.relative_humidity_2m)
            : 0,
        windKph:
          typeof cur.wind_speed_10m === 'number'
            ? Math.round(cur.wind_speed_10m * 10) / 10
            : 0,
        locationName: location.name || 'Local',
        latitude: location.latitude,
        longitude: location.longitude,
        updatedAt: now,
      };

      this.cache = { key, data, fetchedAt: now };
      return { ...data };
    } catch {
      if (this.cache && this.cache.key === key) {
        return {
          ...this.cache.data,
          locationName: location.name || this.cache.data.locationName,
        };
      }
      return this.makeOfflineFallback(location);
    }
  }
}
