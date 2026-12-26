/** Shared domain vocabulary. Keep in sync with client/src/domain.js. */

export const BIKE_TYPES = ['road', 'gravel', 'mtb'] as const;
export type BikeType = (typeof BIKE_TYPES)[number];

/** Platforms rides are synced from. */
export const PROVIDERS = ['garmin', 'hammerhead'] as const;
export type Provider = (typeof PROVIDERS)[number];

/** What a marked spot on the map can be. */
export const SPOT_TAGS = [
  'great',
  'view',
  'water',
  'food',
  'loose_gravel',
  'mud',
  'poor_surface',
  'technical',
  'steep',
  'traffic',
  'blocked',
] as const;
export type SpotTag = (typeof SPOT_TAGS)[number];

/**
 * A bike type, 'indoor' for rides without GPS, or 'unassigned' for rides without one: what the
 * list/map filters accept.
 */
export type BikeFilterValue = BikeType | 'indoor' | 'unassigned';

/**
 * SQL for "bike type is one of `types`" on `column` ('unassigned' = NULL). `indoorColumn` names
 * the rides.indoor flag when the queried table has it; without it indoor cannot match anything.
 * No types means no filter (empty sql).
 */
export function bikeTypeClause(
  column: string,
  types: readonly BikeFilterValue[] | undefined,
  indoorColumn?: string
): { sql: string; params: string[] } {
  if (!types?.length) return { sql: '', params: [] };
  const named = types.filter((t): t is BikeType => t !== 'unassigned' && t !== 'indoor');
  const parts: string[] = [];
  if (named.length) parts.push(`${column} IN (${named.map(() => '?').join(', ')})`);
  if (types.includes('indoor')) parts.push(indoorColumn ? `${indoorColumn} = 1` : '0');
  if (types.includes('unassigned')) {
    parts.push(indoorColumn ? `(${column} IS NULL AND ${indoorColumn} = 0)` : `${column} IS NULL`);
  }
  return { sql: `(${parts.join(' OR ')})`, params: named };
}

export function isBikeType(v: unknown): v is BikeType {
  return typeof v === 'string' && (BIKE_TYPES as readonly string[]).includes(v);
}

export interface RideDevice {
  deviceIndex: string | null;
  deviceType: string | null;
  sourceType: string | null;
  manufacturer: string | null;
  product: string | null;
  productName: string | null;
  serialNumber: number | null;
  antDeviceNumber: number | null;
}
