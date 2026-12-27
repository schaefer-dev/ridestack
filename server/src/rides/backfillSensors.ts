/**
 * Fills power and heart rate of rides imported before they were kept, from the FIT files the
 * syncs store. Runs after startup, one ride at a time, so the server stays responsive.
 */
import fs from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import { summarizeEfforts } from '../climbs/climbRepo.ts';
import type { DB } from '../db/connection.ts';
import { logger } from '../logger.ts';
import { parseFit } from '../parsers/fit.ts';
import type { SensorSample } from '../track/sensors.ts';
import { storedFitPaths } from './backfillPower.ts';
import { saveSensors } from './repo.ts';

/** Returns how many rides got power or heart rate. */
export async function backfillSensors(db: DB, fitDir: string): Promise<number> {
  const pending = db
    .prepare(
      `SELECT id, garmin_activity_id, hammerhead_activity_id FROM rides
       WHERE indoor = 0 AND id NOT IN (SELECT ride_id FROM ride_sensors)
         AND (garmin_activity_id IS NOT NULL OR hammerhead_activity_id IS NOT NULL)
       ORDER BY COALESCE(start_time, date) DESC`
    )
    .all() as Array<{
    id: string;
    garmin_activity_id: number | null;
    hammerhead_activity_id: string | null;
  }>;
  const save = db.transaction((rideId: string, sensors: readonly SensorSample[]) => {
    saveSensors(db, rideId, sensors);
    summarizeEfforts(db, rideId);
  });

  let filled = 0;
  for (const ride of pending) {
    await setImmediate();
    if (!db.open) break;
    const files = storedFitPaths(fitDir, ride).filter((f) => fs.existsSync(f));
    if (files.length === 0) continue;
    let best: SensorSample[] = [];
    for (const file of files) {
      try {
        const sensors = parseFit(fs.readFileSync(file)).sensors ?? [];
        if (best.length === 0) best = sensors;
        if (sensors.some((s) => s.power !== null)) {
          best = sensors;
          break;
        }
      } catch {
        // Unreadable file: try the other provider's copy.
      }
    }
    save(ride.id, best);
    if (best.length > 0) filled++;
  }
  if (filled > 0) logger.info(`Read power and heart rate of ${filled} ride(s) from FIT files`);
  return filled;
}
