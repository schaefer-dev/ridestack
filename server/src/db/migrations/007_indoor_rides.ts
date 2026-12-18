import type { Migration } from '../migrate.ts';

/**
 * Indoor rides become rows in `rides` (no track/geometry, `indoor = 1`) so they show up in the
 * Rides list, totals and mobile UI without entering map, route or geometry logic. Copies the
 * Garmin list summaries from `indoor_rides` and drops that table.
 */
export const indoorRides: Migration = {
  version: 7,
  name: 'indoor-rides',
  up(db) {
    db.exec(`
      ALTER TABLE rides ADD COLUMN indoor INTEGER NOT NULL DEFAULT 0;
      INSERT INTO rides (id, title, date, start_time, bike_type, bike_type_source, distance_km,
        elevation_gain_m, duration_s, moving_time_s, avg_power_w, normalized_power_w, source,
        activity_type, garmin_activity_id, indoor)
      SELECT 'indoor-' || garmin_activity_id, name, NULL, start_time, NULL, NULL, distance_km,
        NULL, duration_s, NULL, NULL, NULL, 'garmin', type_key, garmin_activity_id, 1
      FROM indoor_rides;
      DROP TABLE indoor_rides;
    `);
  },
};
