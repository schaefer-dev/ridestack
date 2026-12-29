/**
 * "What to ride today": picks a few of the user's routes for a distance or time budget.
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
const WEIGHT = { stars: 0.45, fresh: 0.3, budget: 0.15, wind: 0.25, terrain: 0.35 };
/** Climbing in metres per km that counts as completely flat, and as not flat at all. */
const FLAT_M_PER_KM = 4;
const HILLY_M_PER_KM = 16;
/** A climb suits an interval if riding up takes this many times as long. */
const CLIMB_FIT = { min: 0.9, max: 3 };
const DAY_MS = 86_400_000;

export interface Wind {
  speedKmh: number;
  /** Where the wind comes from, in degrees (0 = north). */
  fromDeg: number;
}

export interface IdeaClimb {
  id: number;
  name: string | null;
  /** The user's usual time to the top. */
  minutes: number;
}

export interface IdeaRoute {
  id: string;
  /** null = not rated; such routes come after all rated ones. */
  stars: number | null;
  distanceKm: number;
  /** Typical moving time; null when no ride recorded one. */
  minutes: number | null;
  lastRidden: number | null;
  line: readonly LatLng[];
  gainM: number | null;
  climbs: readonly IdeaClimb[];
}

/** What the ride is for: an easy one on flat roads, or intervals of this length up a climb. */
export type Terrain = { flat: true } | { climbMinutes: number };

export type Budget = { km: number } | { minutes: number };

export interface Idea {
  id: string;
  score: number;
  reasons: string[];
  /** The leg against the wind, if it is worth mentioning. */
  headwind: 'out' | 'home' | null;
  /** The climb that suits the intervals best. */
  climb: IdeaClimb | null;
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

/** The shortest climb that is long enough for the interval. */
function climbFor(climbs: readonly IdeaClimb[], minutes: number): IdeaClimb | null {
  const fits = climbs.filter(
    (c) => c.minutes >= minutes * CLIMB_FIT.min && c.minutes <= minutes * CLIMB_FIT.max
  );
  return fits.sort((a, b) => a.minutes - b.minutes)[0] ?? null;
}

function flatness(r: IdeaRoute): number {
  if (r.gainM === null || r.distanceKm <= 0) return 0;
  const share = (HILLY_M_PER_KM - r.gainM / r.distanceKm) / (HILLY_M_PER_KM - FLAT_M_PER_KM);
  return Math.min(Math.max(share, 0), 1);
}

export function pickIdeas(
  routes: readonly IdeaRoute[],
  budget: Budget,
  wind: Wind | null,
  now: number,
  terrain: Terrain | null = null
): Idea[] {
  const ideas: Array<Idea & { rated: boolean }> = [];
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

    const climb =
      terrain && 'climbMinutes' in terrain ? climbFor(r.climbs, terrain.climbMinutes) : null;
    const suits = terrain && 'flat' in terrain ? flatness(r) : climb ? 1 : 0;

    const headwind = alignment > 0.4 ? 'out' : alignment < -0.4 ? 'home' : null;
    const reasons: string[] = [];
    if (headwind === 'out') reasons.push('headwind out, tailwind home');
    if (headwind === 'home') reasons.push('headwind on the way home');
    ideas.push({
      id: r.id,
      score:
        WEIGHT.stars * ((r.stars ?? 0) / 6) +
        WEIGHT.fresh * fresh +
        WEIGHT.budget * (1 - miss / BUDGET_TOLERANCE) +
        WEIGHT.wind * force * alignment +
        WEIGHT.terrain * suits,
      reasons,
      headwind,
      climb,
      rated: r.stars !== null,
    });
  }
  return ideas
    .sort(
      (a, b) => Number(b.rated) - Number(a.rated) || b.score - a.score || a.id.localeCompare(b.id)
    )
    .slice(0, MAX_IDEAS)
    .map(({ rated: _rated, ...idea }) => idea);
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
