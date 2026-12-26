/**
 * Current wind from Open-Meteo (no account needed). Only a position rounded to 0.1° (~10 km) is
 * sent. Any failure means "no wind known"; it never fails the request that asked.
 */
import { logger } from '../logger.ts';
import type { Wind } from './score.ts';

export type WindSource = (lat: number, lng: number) => Promise<Wind | null>;

export const noWind: WindSource = async () => null;

const CACHE_MS = 30 * 60_000;
const TIMEOUT_MS = 4000;

export function createOpenMeteo(
  baseUrl: string,
  fetchFn: typeof fetch = fetch,
  now: () => number = Date.now
): WindSource {
  let cached: { key: string; at: number; wind: Wind } | null = null;
  return async (lat, lng) => {
    const position = { latitude: lat.toFixed(1), longitude: lng.toFixed(1) };
    const key = `${position.latitude},${position.longitude}`;
    if (cached?.key === key && now() - cached.at < CACHE_MS) return cached.wind;
    const url = new URL('/v1/forecast', baseUrl);
    url.search = new URLSearchParams({
      ...position,
      current: 'wind_speed_10m,wind_direction_10m',
    }).toString();
    try {
      const res = await fetchFn(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const { current } = (await res.json()) as {
        current?: { wind_speed_10m?: number; wind_direction_10m?: number };
      };
      if (current?.wind_speed_10m == null || current.wind_direction_10m == null) return null;
      const wind = { speedKmh: current.wind_speed_10m, fromDeg: current.wind_direction_10m };
      cached = { key, at: now(), wind };
      return wind;
    } catch (e) {
      logger.warn(`Weather request failed: ${(e as Error).message}`);
      return null;
    }
  };
}
