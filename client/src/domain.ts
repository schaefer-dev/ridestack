/** Shared vocabulary and colours. Values must match server/src/domain.ts. */

export const BIKE_TYPES = ['road', 'gravel', 'mtb'] as const;
export type BikeType = (typeof BIKE_TYPES)[number];

/** Colours are tuned for the dark UI and both dark and light base maps. */
export const BIKE: Record<BikeType, { label: string; color: string }> = {
  road: { label: 'Road', color: '#60a5fa' },
  gravel: { label: 'Gravel', color: '#f59e0b' },
  mtb: { label: 'MTB', color: '#4ade80' },
};
/** Indoor rides have no GPS track; their colour matches the indoor bike category. */
export const INDOOR_BIKE = { label: 'Indoor', color: '#a78bfa' } as const;
export const UNASSIGNED_COLOR = '#8b93a7';

export function bikeLabel(type: BikeType | 'indoor' | null | undefined): string {
  if (type === 'indoor') return INDOOR_BIKE.label;
  return type ? BIKE[type].label : 'Unassigned';
}

/** Brand heat ramp (Ridestack icon), from rarely to often ridden. */
export const HEAT_RAMP = ['#22d3ee', '#a3e635', '#facc15', '#fb923c', '#ef4444'] as const;

/** Heat colour for `value` out of `max`, on a log scale (counts are heavily skewed). */
export function heatColor(value: number, max: number): string {
  const t = max > 1 ? Math.log(value) / Math.log(max) : 0;
  const i = Math.round(Math.min(Math.max(t, 0), 1) * (HEAT_RAMP.length - 1));
  return HEAT_RAMP[i]!;
}

export type RouteSurface = 'gravel' | 'road';
export const SURFACE_LABEL: Record<RouteSurface, string> = { gravel: 'Gravel', road: 'Road' };
export const MAX_STARS = 6;

/** Tags for marked spots: worth a visit, useful, or a warning. */
export const SPOT_TAGS = [
  { value: 'great', label: 'Great stretch', kind: 'good' },
  { value: 'view', label: 'View', kind: 'good' },
  { value: 'water', label: 'Water', kind: 'stop' },
  { value: 'food', label: 'Food', kind: 'stop' },
  { value: 'loose_gravel', label: 'Loose gravel', kind: 'warning' },
  { value: 'mud', label: 'Mud', kind: 'warning' },
  { value: 'poor_surface', label: 'Poor surface', kind: 'warning' },
  { value: 'technical', label: 'Technical', kind: 'warning' },
  { value: 'steep', label: 'Steep', kind: 'warning' },
  { value: 'traffic', label: 'Traffic', kind: 'warning' },
  { value: 'blocked', label: 'Blocked', kind: 'warning' },
] as const;
export const SPOT_COLOR = { good: '#4ade80', stop: '#38bdf8', warning: '#fb923c' } as const;

export function spotTag(value: string): { label: string; kind: keyof typeof SPOT_COLOR } {
  return SPOT_TAGS.find((t) => t.value === value) ?? { label: value, kind: 'warning' };
}

export function bikeColor(bikeType: string | null | undefined): string {
  if (bikeType === 'indoor') return INDOOR_BIKE.color;
  return bikeType && bikeType in BIKE ? BIKE[bikeType as BikeType].color : UNASSIGNED_COLOR;
}

/**
 * The rating prefix the user writes on the head unit: "xS" (x = 1–6 stars), optionally followed by
 * G (gravel) or R (road), e.g. "6SG Biotop Beeden". Routes store it as fields (see
 * server/src/matching/rating.ts); ride titles keep it, so it is only hidden there.
 */
const RATED_NAME = /^\s*[1-6]S[GR]?(?![\p{L}\p{N}])\s*/u;

/**
 * Automatic route names end in their distance ("… · 59 km") to tell similar routes apart. Lists
 * show the distance anyway, so it is left out there.
 */
export function routeTitle(name: string | null | undefined): string {
  return (name ?? '').replace(/ · \d+ km(?=$| \(\d+\)$)/, '') || 'Unnamed route';
}

/** A ride's title without the rating prefix it may have been given on the head unit. */
export function rideTitle(ride: { title: string | null }): string {
  return (ride.title ?? '').replace(RATED_NAME, '') || ride.title || 'Untitled ride';
}

/** What rides can be filtered by: each bike type, rides without one, and indoor rides. */
export type BikeFilterValue = BikeType | 'indoor' | 'unassigned';
/** What the bike chips toggle: all outdoor rides. Indoor rides are a list of their own. */
export const BIKE_FILTER_VALUES: readonly BikeFilterValue[] = [...BIKE_TYPES, 'unassigned'];

/** The bike types shown, in canonical order; `null` = all of them (no filter sent). */
export type BikeFilter = readonly BikeFilterValue[] | null;

/** The filter for the rides list, which shows either outdoor or indoor rides. */
export function ridesFilter(filter: BikeFilter, indoor: boolean): BikeFilter {
  return indoor ? ['indoor'] : (filter ?? BIKE_FILTER_VALUES);
}

export function bikeFilterIncludes(filter: BikeFilter, value: BikeFilterValue): boolean {
  return filter === null || filter.includes(value);
}

/**
 * Turns one bike type on or off. Turning off the last one still on among `visible` (the chips
 * on screen) is ignored, so the lists never go empty by accident. All visible ones on again = `null`.
 */
export function toggleBikeFilter(
  filter: BikeFilter,
  value: BikeFilterValue,
  visible: readonly BikeFilterValue[] = BIKE_FILTER_VALUES
): BikeFilter {
  const on = new Set(filter ?? visible);
  if (on.has(value)) on.delete(value);
  else on.add(value);
  if (!visible.some((v) => on.has(v))) return filter;
  const next = BIKE_FILTER_VALUES.filter((v) => on.has(v));
  return visible.every((v) => on.has(v)) ? null : next;
}
