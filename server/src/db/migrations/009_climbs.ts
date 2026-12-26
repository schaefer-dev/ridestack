import type { Migration } from '../migrate.ts';

/**
 * Climbs and every ride's times on them. Derived from the tracks: filled in on startup and on
 * import (climbs/climbRepo.ts), except for names given by the user.
 */
export const climbs: Migration = {
  version: 9,
  name: 'climbs',
  up(db) {
    db.exec(`
      CREATE TABLE climbs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT,
        name_source TEXT CHECK(name_source IN ('geo', 'user')),
        length_m REAL NOT NULL,
        gain_m REAL NOT NULL,
        foot_cell INTEGER NOT NULL,
        line BLOB NOT NULL
      );
      CREATE INDEX idx_climbs_foot ON climbs(foot_cell);

      CREATE TABLE climb_efforts (
        climb_id INTEGER NOT NULL REFERENCES climbs(id) ON DELETE CASCADE,
        ride_id TEXT NOT NULL REFERENCES rides(id) ON DELETE CASCADE,
        from_m INTEGER NOT NULL,
        started_at INTEGER,
        duration_s INTEGER,
        PRIMARY KEY (climb_id, ride_id, from_m)
      ) WITHOUT ROWID;
      CREATE INDEX idx_climb_efforts_ride ON climb_efforts(ride_id);

      CREATE TABLE climb_scans (
        ride_id TEXT PRIMARY KEY REFERENCES rides(id) ON DELETE CASCADE,
        version INTEGER NOT NULL
      );
    `);
  },
};
