import type { Migration } from '../migrate.ts';

/**
 * Power and heart rate over time (track/sensors.ts), and what they were on each climb. An empty
 * blob = the FIT file has neither. Existing rides are filled in from their stored FIT files after
 * startup (rides/backfillSensors.ts).
 */
export const rideSensors: Migration = {
  version: 10,
  name: 'ride-sensors',
  up(db) {
    db.exec(`
      CREATE TABLE ride_sensors (
        ride_id TEXT PRIMARY KEY REFERENCES rides(id) ON DELETE CASCADE,
        t0 INTEGER,
        samples BLOB NOT NULL
      );
      ALTER TABLE climb_efforts ADD COLUMN normalized_power_w INTEGER;
      ALTER TABLE climb_efforts ADD COLUMN avg_hr INTEGER;
    `);
  },
};
