import type { Migration } from '../migrate.ts';

/**
 * Chain maintenance per bike (drip wax + chain wear) and indoor ride distances.
 *
 * - bikes: one active bike per category; rides count towards it by bike_type ('indoor' = Garmin
 *   indoor/virtual rides from indoor_rides).
 * - maintenance_events: what was done (wax, measure, chain_replaced) and when.
 * - maintenance_tasks: reminders derived from bikes + events + usage (maintenance/planner.ts);
 *   persisted so external todo apps can mirror them by a stable id.
 * - indoor_rides: Garmin list summaries of indoor rides (no GPS, so never imported as rides).
 */
export const bikeMaintenance: Migration = {
  version: 6,
  name: 'bike-maintenance',
  up(db) {
    db.exec(`
      CREATE TABLE bikes (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        category TEXT NOT NULL CHECK(category IN ('road', 'gravel', 'mtb', 'indoor')),
        wax_interval_km REAL NOT NULL,
        measure_interval_km REAL NOT NULL DEFAULT 1000,
        replace_at_pct REAL NOT NULL DEFAULT 0.5,
        retired_at TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE UNIQUE INDEX idx_bikes_active_category ON bikes(category) WHERE retired_at IS NULL;

      CREATE TABLE maintenance_events (
        id INTEGER PRIMARY KEY,
        bike_id INTEGER NOT NULL REFERENCES bikes(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK(kind IN ('wax', 'measure', 'chain_replaced')),
        at TEXT NOT NULL,
        value_pct REAL,
        note TEXT,
        task_id TEXT UNIQUE,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX idx_maintenance_events_bike ON maintenance_events(bike_id, at);

      CREATE TABLE maintenance_tasks (
        id TEXT PRIMARY KEY,
        bike_id INTEGER NOT NULL REFERENCES bikes(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK(kind IN ('wax', 'measure', 'replace')),
        anchor_event_id INTEGER NOT NULL,
        title TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL CHECK(status IN ('open', 'done', 'obsolete')),
        created_at TEXT NOT NULL,
        closed_at TEXT,
        event_id INTEGER REFERENCES maintenance_events(id) ON DELETE SET NULL
      );
      CREATE INDEX idx_maintenance_tasks_status ON maintenance_tasks(status, closed_at);

      CREATE TABLE indoor_rides (
        garmin_activity_id INTEGER PRIMARY KEY,
        start_time TEXT NOT NULL,
        name TEXT,
        type_key TEXT,
        distance_km REAL,
        duration_s REAL
      );
      CREATE INDEX idx_indoor_rides_start ON indoor_rides(start_time);
    `);
  },
};
