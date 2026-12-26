/**
 * Route ratings: 1–6 stars and a surface. They are fields of the route. On the head unit and in
 * the Hammerhead library the user writes them into the name instead ("6SG Biotop Beeden"), so
 * names coming from there are split on the way in and joined again on export.
 */
export const ROUTE_SURFACES = ['gravel', 'road'] as const;
export type RouteSurface = (typeof ROUTE_SURFACES)[number];
export const MAX_STARS = 6;

/** "xS" (x = 1–6), optionally followed by G (gravel) or R (road). */
const RATED_NAME = /^\s*([1-6])S([GR])?(?![\p{L}\p{N}])\s*/u;

export interface RatedName {
  stars: number;
  surface: RouteSurface | null;
  /** The name without the rating. */
  rest: string;
}

export function parseRatedName(name: string | null | undefined): RatedName | null {
  const m = RATED_NAME.exec(name ?? '');
  if (!m) return null;
  return {
    stars: Number(m[1]),
    surface: m[2] === 'G' ? 'gravel' : m[2] === 'R' ? 'road' : null,
    rest: name!.slice(m[0].length).trim(),
  };
}

/** The inverse of parseRatedName: "Biotop Beeden" → "6SG Biotop Beeden". */
export function toRatedName(route: {
  name: string | null;
  stars: number | null;
  surface: RouteSurface | null;
}): string {
  const name = route.name ?? 'Route';
  if (!route.stars) return name;
  const suffix = route.surface === 'gravel' ? 'G' : route.surface === 'road' ? 'R' : '';
  return `${route.stars}S${suffix} ${name}`;
}
