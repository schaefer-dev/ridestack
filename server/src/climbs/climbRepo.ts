/** Climbs in the database: scanning rides for them, and reading them back. */
import type { DB } from '../db/connection.ts';
import { stmt } from '../db/stmt.ts';
import { bikeTypeClause, type BikeFilterValue } from '../domain.ts';
import { cellNeighbourhood, cellOf } from '../geo/cells.ts';
import type { LatLng } from '../geo/geo.ts';
import { loadSensors, loadTrack } from '../rides/repo.ts';
import { decodePolyline, encodePolyline } from '../track/codec.ts';
import { summarizeSensors } from '../track/sensors.ts';
import { detectClimbs, findPassages, SAMPLE_M, sampleTrack, type Sample } from './detect.ts';

/** Bump when detection changes: all climbs are found again, user-given names are kept. */
export const CLIMBS_VERSION = 1;
/** A climb found in a ride is a known one if they share this much of the shorter one. */
const SAME_CLIMB_OVERLAP = 0.6;

interface ClimbLine {
  id: number;
  line: Buffer;
}

function savePassages(
  db: DB,
  climbId: number,
  rideId: string,
  samples: readonly Sample[],
  line: readonly LatLng[]
) {
  const passages = findPassages(samples, line);
  const insert = stmt(
    db,
    `INSERT OR REPLACE INTO climb_efforts (climb_id, ride_id, from_m, started_at, duration_s)
     VALUES (?, ?, ?, ?, ?)`
  );
  for (const p of passages)
    insert.run(climbId, rideId, p.from * SAMPLE_M, p.startedAt, p.durationS);
  return passages;
}

/** Normalized power and average heart rate of a ride on each climb, from its sensor data. */
export function summarizeEfforts(db: DB, rideId: string): void {
  const efforts = stmt(
    db,
    `SELECT climb_id, from_m, started_at, duration_s FROM climb_efforts
     WHERE ride_id = ? AND duration_s IS NOT NULL`
  ).all(rideId) as Array<{
    climb_id: number;
    from_m: number;
    started_at: number;
    duration_s: number;
  }>;
  const sensors = efforts.length > 0 ? loadSensors(db, rideId) : [];
  if (sensors.length === 0) return;
  const update = stmt(
    db,
    `UPDATE climb_efforts SET normalized_power_w = ?, avg_hr = ?
     WHERE climb_id = ? AND ride_id = ? AND from_m = ?`
  );
  for (const e of efforts) {
    const s = summarizeSensors(sensors, e.started_at, e.started_at + e.duration_s * 1000);
    update.run(s.normalizedPowerW, s.avgHr, e.climb_id, rideId, e.from_m);
  }
}

/**
 * Whether at least half the rides up a climb do most of another one there: then it is the same
 * climb with a slightly different foot or top.
 */
function isVariant(db: DB, climbId: number): boolean {
  return !!stmt(
    db,
    `WITH spans AS (
       SELECT e.climb_id, e.ride_id, e.from_m AS a, e.from_m + c.length_m AS b
       FROM climb_efforts e JOIN climbs c ON c.id = e.climb_id
     )
     SELECT 1 FROM spans x JOIN spans y ON y.ride_id = x.ride_id AND y.climb_id != x.climb_id
     WHERE x.climb_id = @id
       AND MIN(x.b, y.b) - MAX(x.a, y.a) >= @overlap * MIN(x.b - x.a, y.b - y.a)
     GROUP BY y.climb_id
     HAVING COUNT(DISTINCT x.ride_id) * 2 >=
       (SELECT COUNT(DISTINCT ride_id) FROM climb_efforts WHERE climb_id = @id)`
  ).get({ id: climbId, overlap: SAME_CLIMB_OVERLAP });
}

/**
 * Times a ride on the known climbs and adds the climbs it is the first to show; those are then
 * looked up in the rides scanned before. Runs inside the import transaction.
 */
export function scanRide(db: DB, rideId: string): void {
  const samples = sampleTrack(loadTrack(db, rideId) ?? []);
  const known = stmt(
    db,
    `SELECT id, line FROM climbs WHERE foot_cell IN (SELECT value FROM json_each(?))`
  ).all(
    JSON.stringify([...new Set(samples.flatMap((s) => cellNeighbourhood(s.lat, s.lng)))])
  ) as ClimbLine[];
  const covered = known.flatMap((c) =>
    savePassages(db, c.id, rideId, samples, decodePolyline(c.line))
  );

  for (const climb of detectClimbs(samples)) {
    const isKnown = covered.some((c) => {
      const shared = Math.min(c.to, climb.to) - Math.max(c.from, climb.from);
      return shared >= SAME_CLIMB_OVERLAP * Math.min(c.to - c.from, climb.to - climb.from);
    });
    if (isKnown) continue;
    const line = samples.slice(climb.from, climb.to + 1);
    const foot = line[0]!;
    const { lastInsertRowid } = stmt(
      db,
      `INSERT INTO climbs (length_m, gain_m, foot_cell, line) VALUES (?, ?, ?, ?)`
    ).run(
      (climb.to - climb.from) * SAMPLE_M,
      Math.round(climb.gainM),
      cellOf(foot.lat, foot.lng),
      encodePolyline(line)
    );
    const id = Number(lastInsertRowid);
    covered.push(...savePassages(db, id, rideId, samples, line));
    const top = line[line.length - 1]!;
    const earlier = stmt(
      db,
      `SELECT ride_id FROM climb_scans WHERE ride_id != ?
         AND ride_id IN (SELECT ride_id FROM ride_cells WHERE cell IN (SELECT value FROM json_each(?)))
         AND ride_id IN (SELECT ride_id FROM ride_cells WHERE cell IN (SELECT value FROM json_each(?)))`
    ).all(
      rideId,
      JSON.stringify(cellNeighbourhood(foot.lat, foot.lng)),
      JSON.stringify(cellNeighbourhood(top.lat, top.lng))
    ) as Array<{ ride_id: string }>;
    for (const { ride_id } of earlier)
      savePassages(db, id, ride_id, sampleTrack(loadTrack(db, ride_id) ?? []), line);
    if (isVariant(db, id)) stmt(db, `DELETE FROM climbs WHERE id = ?`).run(id);
    else for (const { ride_id } of earlier) summarizeEfforts(db, ride_id);
  }
  summarizeEfforts(db, rideId);
  stmt(db, `INSERT OR REPLACE INTO climb_scans (ride_id, version) VALUES (?, ?)`).run(
    rideId,
    CLIMBS_VERSION
  );
}

/** Scans rides not scanned yet, oldest first. Returns how many. */
export function scanPendingRides(db: DB): number {
  const outdated = stmt(db, `SELECT 1 FROM climb_scans WHERE version != ? LIMIT 1`);
  if (outdated.get(CLIMBS_VERSION)) {
    db.transaction(() => {
      db.exec(`DELETE FROM climb_efforts; DELETE FROM climb_scans;
        DELETE FROM climbs WHERE name_source IS NOT 'user';`);
    })();
  }
  const pending = stmt(
    db,
    `SELECT r.id FROM rides r JOIN ride_geometry g ON g.ride_id = r.id
     WHERE r.id NOT IN (SELECT ride_id FROM climb_scans)
     ORDER BY COALESCE(r.start_time, r.date), r.id`
  ).all() as Array<{ id: string }>;
  const scan = db.transaction((id: string) => scanRide(db, id));
  for (const { id } of pending) scan(id);
  return pending.length;
}

// ---- reading ----------------------------------------------------------------------------------

export interface ClimbSummary {
  id: number;
  name: string | null;
  length_m: number;
  gain_m: number;
  ride_count: number;
  best_s: number | null;
  last_ridden: string | null;
}

const SUMMARY_SQL = `
  SELECT c.id, c.name, c.length_m, c.gain_m, COUNT(DISTINCT e.ride_id) AS ride_count,
    MIN(e.duration_s) AS best_s, MAX(COALESCE(r.start_time, r.date)) AS last_ridden
  FROM climbs c JOIN climb_efforts e ON e.climb_id = c.id JOIN rides r ON r.id = e.ride_id`;

/** Climbs ridden more than once; with a filter, by rides of these bike types. */
export function listClimbs(db: DB, bikeTypes?: readonly BikeFilterValue[]): ClimbSummary[] {
  const bike = bikeTypeClause('r.bike_type', bikeTypes, 'r.indoor');
  return db
    .prepare(
      `${SUMMARY_SQL} ${bike.sql ? `WHERE ${bike.sql}` : ''} GROUP BY c.id
       HAVING ride_count > 1 ORDER BY ride_count DESC, c.gain_m DESC`
    )
    .all(...bike.params) as ClimbSummary[];
}

export function getClimb(db: DB, id: number): (ClimbSummary & { line: LatLng[] }) | undefined {
  const climb = stmt(db, `${SUMMARY_SQL} WHERE c.id = ? GROUP BY c.id`).get(id) as
    ClimbSummary | undefined;
  if (!climb) return undefined;
  const { line } = stmt(db, `SELECT line FROM climbs WHERE id = ?`).get(id) as { line: Buffer };
  return { ...climb, line: decodePolyline(line) };
}

/** Every time up a climb, fastest first; untimed rides last. */
export function listEfforts(db: DB, climbId: number) {
  return stmt(
    db,
    `SELECT e.ride_id, e.from_m, e.duration_s, e.normalized_power_w, e.avg_hr, r.title, r.bike_type,
       COALESCE(r.start_time, r.date) AS date
     FROM climb_efforts e JOIN rides r ON r.id = e.ride_id
     WHERE e.climb_id = ? ORDER BY e.duration_s IS NULL, e.duration_s, date`
  ).all(climbId);
}

/** The climbs of a ride in riding order, each with its place among all times up there. */
export function rideClimbs(db: DB, rideId: string) {
  return stmt(
    db,
    `SELECT c.id, c.name, c.length_m, c.gain_m, e.from_m, e.duration_s,
       (SELECT COUNT(*) FROM climb_efforts o
        WHERE o.climb_id = c.id AND o.duration_s IS NOT NULL) AS timed,
       (SELECT COUNT(*) + 1 FROM climb_efforts o
        WHERE o.climb_id = c.id AND o.duration_s < e.duration_s) AS place,
       (SELECT MIN(duration_s) FROM climb_efforts o WHERE o.climb_id = c.id) AS best_s
     FROM climb_efforts e JOIN climbs c ON c.id = e.climb_id
     WHERE e.ride_id = ? AND e.duration_s IS NOT NULL
       AND (SELECT COUNT(DISTINCT ride_id) FROM climb_efforts o WHERE o.climb_id = c.id) > 1
     ORDER BY e.from_m`
  ).all(rideId);
}

/** The climbs of every ride, each with the average time over all rides up there. */
export function usualClimbTimes(
  db: DB
): Map<string, Array<{ id: number; name: string | null; minutes: number }>> {
  const rows = stmt(
    db,
    `SELECT DISTINCT e.ride_id, c.id, c.name, u.minutes
     FROM climb_efforts e JOIN climbs c ON c.id = e.climb_id
     JOIN (SELECT climb_id, AVG(duration_s) / 60 AS minutes FROM climb_efforts
           WHERE duration_s IS NOT NULL GROUP BY climb_id) u ON u.climb_id = c.id`
  ).all() as Array<{ ride_id: string; id: number; name: string | null; minutes: number }>;
  const byRide = new Map<string, Array<{ id: number; name: string | null; minutes: number }>>();
  for (const { ride_id, ...climb } of rows) {
    const list = byRide.get(ride_id);
    if (list) list.push(climb);
    else byRide.set(ride_id, [climb]);
  }
  return byRide;
}

/** Listed climbs without a name, with their foot and top. */
export function climbsNeedingName(db: DB): Array<{ id: number; foot: LatLng; top: LatLng }> {
  const rows = stmt(
    db,
    `SELECT id, line FROM climbs WHERE name IS NULL
       AND (SELECT COUNT(DISTINCT ride_id) FROM climb_efforts WHERE climb_id = id) > 1`
  ).all() as ClimbLine[];
  return rows.map((r) => {
    const line = decodePolyline(r.line);
    return { id: r.id, foot: line[0]!, top: line[line.length - 1]! };
  });
}

export function setClimbName(db: DB, id: number, name: string, source: 'geo' | 'user'): boolean {
  return (
    stmt(db, `UPDATE climbs SET name = ?, name_source = ? WHERE id = ?`).run(name, source, id)
      .changes > 0
  );
}
