/**
 * "What to ride today": picks a few of the user's rated routes for a distance or time budget.
 * Pure: the caller supplies the routes, the wind and the date.
 */
import { haversineM, localProjection, type LatLng } from '../geo/geo.ts';

export const MAX_IDEAS = 3;
/** Routes may miss the budget by this share. */
export const BUDGET_TOLERANCE = 0.3;
/** After this many days a route counts as completely fresh again. */
const FRESH_AFTER_DAYS = 120;
/** Below this wind speed the direction doesn't matter. */
const NOTICEABLE_WIND_KMH = 10;
const STRONG_WIND_KMH = 30;
const WEIGHT = { stars: 0.45, fresh: 0.3, budget: 0.15, wind: 0.25 };
const DAY_MS = 86_400_000;

export interface Wind {
  speedKmh: number;
  /** Where the wind comes from, in degrees (0 = north). */
  fromDeg: number;
}

export interface IdeaRoute {
  id: string;
  stars: number;
  distanceKm: number;
  /** Typical moving time; null when no ride recorded one. */
  minutes: number | null;
  lastRidden: number | null;
  line: readonly LatLng[];
}

export type Budget = { km: number } | { minutes: number };

export interface Idea {
  id: string;
  score: number;
  reasons: string[];
}

/**
 * +1 = straight into the wind on the way out (tailwind home), −1 = the other way round. Only the
 * halfway point counts, so it is the same in both directions of a loop.
 */
export function windAlignment(line: readonly LatLng[], fromDeg: number): number {
  const start = line[0];
  const half = line[Math.floor(line.length / 2)];
  if (!start || !half) return 0;
  const proj = localProjection(start.lat);
  const east = proj.x(half.lng) - proj.x(start.lng);
  const north = proj.y(half.lat) - proj.y(start.lat);
  const reach = Math.hypot(east, north);
  if (reach < 1000) return 0;
  const from = (fromDeg * Math.PI) / 180;
  return (east * Math.sin(from) + north * Math.cos(from)) / reach;
}

export function pickIdeas(
  routes: readonly IdeaRoute[],
  budget: Budget,
  wind: Wind | null,
  now: number
): Idea[] {
  const ideas: Idea[] = [];
  for (const r of routes) {
    const [value, target] =
      'km' in budget ? [r.distanceKm, budget.km] : [r.minutes, budget.minutes];
    if (value === null) continue;
    const miss = Math.abs(value / target - 1);
    if (miss > BUDGET_TOLERANCE) continue;

    const days = r.lastRidden === null ? null : Math.max(0, (now - r.lastRidden) / DAY_MS);
    const fresh = days === null ? 1 : Math.min(days / FRESH_AFTER_DAYS, 1);
    const windy = wind !== null && wind.speedKmh >= NOTICEABLE_WIND_KMH;
    const alignment = windy ? windAlignment(r.line, wind.fromDeg) : 0;
    const force = windy ? Math.min(wind.speedKmh / STRONG_WIND_KMH, 1) : 0;

    const reasons: string[] = [];
    if (alignment > 0.4) reasons.push('headwind out, tailwind home');
    if (alignment < -0.4) reasons.push('headwind on the way home');
    ideas.push({
      id: r.id,
      score:
        WEIGHT.stars * (r.stars / 6) +
        WEIGHT.fresh * fresh +
        WEIGHT.budget * (1 - miss / BUDGET_TOLERANCE) +
        WEIGHT.wind * force * alignment,
      reasons,
    });
  }
  return ideas.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id)).slice(0, MAX_IDEAS);
}

const HOME_RADIUS_M = 3000;

/** Where most of the given rides start, so holiday routes aren't suggested at home. */
export function usualStart(starts: readonly LatLng[]): LatLng | null {
  let best: LatLng | null = null;
  let bestCount = 0;
  for (const a of starts) {
    const count = starts.filter((b) => haversineM(a.lat, a.lng, b.lat, b.lng) < HOME_RADIUS_M);
    if (count.length > bestCount) {
      best = a;
      bestCount = count.length;
    }
  }
  return best;
}
