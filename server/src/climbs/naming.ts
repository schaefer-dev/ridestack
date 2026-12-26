/** Names climbs after the places at their foot and top. */
import type { DB } from '../db/connection.ts';
import type { Geocoder } from '../matching/geocoder.ts';
import { climbsNeedingName, setClimbName } from './climbRepo.ts';

/** Async because of geocoding (≤ 1 request/s); never runs inside a transaction. */
export async function nameClimbs(db: DB, geocoder: Geocoder): Promise<void> {
  for (const { id, foot, top } of climbsNeedingName(db)) {
    const to = await geocoder.placeName(top.lat, top.lng);
    if (!to) continue;
    const from = await geocoder.placeName(foot.lat, foot.lng);
    setClimbName(db, id, from && from !== to ? `${from} → ${to}` : `${to} climb`, 'geo');
  }
}
