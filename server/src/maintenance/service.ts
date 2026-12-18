/**
 * Chain maintenance persistence: bikes, events and the reminders (tasks) derived from them.
 *
 * Tasks are refreshed whenever they are read (bikes list, task feed): desired tasks are opened (or
 * reopened), open tasks that are no longer desired are closed as `done` (a newer event reset their
 * counter) or `obsolete` (e.g. the interval was raised). Ridestack is the source of truth; todo
 * apps mirror tasks by id and report completions through `completeTask`, which is idempotent.
 */
import type { DB } from '../db/connection.ts';
import { stmt } from '../db/stmt.ts';
import { ConflictError, NotFoundError } from '../errors.ts';
import {
  DEFAULT_MEASURE_INTERVAL_KM,
  DEFAULT_REPLACE_AT_PCT,
  DEFAULT_WAX_INTERVAL_KM,
  EVENT_FOR_TASK,
  RESETS,
  TASK_URGENCY,
  extractReading,
  planBike,
  sortEvents,
  userNote,
  type Bike,
  type BikeCategory,
  type BikePlan,
  type BikeStatus,
  type EventKind,
  type MaintenanceEvent,
  type TaskKind,
  type TaskPriority,
  type Usage,
} from './planner.ts';

export interface MaintenanceTask {
  id: string;
  bike_id: number;
  kind: TaskKind;
  anchor_event_id: number;
  title: string;
  notes: string;
  status: 'open' | 'done' | 'obsolete';
  created_at: string;
  closed_at: string | null;
  event_id: number | null;
}

export interface BikeView extends Bike {
  status: BikeStatus;
  /** Rides without a bike type since the last wax: not counted, worth assigning. */
  unassigned_rides: number;
  open_tasks: MaintenanceTask[];
  events: MaintenanceEvent[];
}

/** Closed tasks stay in the feed this long, so mirrors can close their copies. */
export const FEED_CLOSED_RETENTION_DAYS = 30;

const ride_time = `COALESCE(start_time, date || 'T12:00:00.000Z')`;
const END = '9999-12-31T23:59:59.999Z';

export function usageFor(db: DB, category: BikeCategory): Usage {
  if (category === 'indoor') {
    return (from, to = END) =>
      (
        stmt(
          db,
          `SELECT COALESCE(SUM(distance_km), 0) AS km FROM rides
           WHERE indoor = 1 AND ${ride_time} > ? AND ${ride_time} <= ?`
        ).get(from, to) as { km: number }
      ).km;
  }
  return (from, to = END) =>
    (
      stmt(
        db,
        `SELECT COALESCE(SUM(distance_km), 0) AS km FROM rides
         WHERE bike_type = ? AND ${ride_time} > ? AND ${ride_time} <= ?`
      ).get(category, from, to) as { km: number }
    ).km;
}

function unassignedSince(db: DB, bike: Bike, since: string | null): number {
  if (bike.category === 'indoor' || since === null) return 0;
  return (
    stmt(
      db,
      `SELECT COUNT(*) AS n FROM rides WHERE bike_type IS NULL AND indoor = 0 AND ${ride_time} > ?`
    ).get(since) as { n: number }
  ).n;
}

export function listBikeRows(db: DB): Bike[] {
  return stmt(db, `SELECT * FROM bikes ORDER BY retired_at IS NOT NULL, id`).all() as Bike[];
}

function getBike(db: DB, id: number): Bike {
  const bike = stmt(db, `SELECT * FROM bikes WHERE id = ?`).get(id) as Bike | undefined;
  if (!bike) throw new NotFoundError('Bike not found');
  return bike;
}

function eventsOf(db: DB, bikeId: number): MaintenanceEvent[] {
  return stmt(db, `SELECT * FROM maintenance_events WHERE bike_id = ?`).all(
    bikeId
  ) as MaintenanceEvent[];
}

function getTask(db: DB, id: string): MaintenanceTask | undefined {
  return stmt(db, `SELECT * FROM maintenance_tasks WHERE id = ?`).get(id) as
    MaintenanceTask | undefined;
}

/** The event that reset a task's counter after its anchor (the one logged for it preferred). */
function completingEvent(
  task: MaintenanceTask,
  sorted: readonly MaintenanceEvent[]
): MaintenanceEvent | null {
  const own = sorted.find((e) => e.task_id === task.id);
  if (own) return own;
  const anchorAt = sorted.findIndex((e) => e.id === task.anchor_event_id);
  if (anchorAt < 0) return null;
  return sorted.slice(anchorAt + 1).find((e) => RESETS[task.kind].includes(e.kind)) ?? null;
}

/** Brings maintenance_tasks in line with the current bikes, events and rides. */
export function refreshTasks(db: DB, now = new Date()): Map<number, BikePlan> {
  const plans = new Map<number, BikePlan>();
  const nowIso = now.toISOString();
  db.transaction(() => {
    for (const bike of listBikeRows(db)) {
      const events = eventsOf(db, bike.id);
      const plan = planBike(bike, events, usageFor(db, bike.category));
      plans.set(bike.id, plan);
      const desired = new Set(plan.tasks.map((t) => t.id));
      for (const t of plan.tasks) {
        const existing = getTask(db, t.id);
        if (!existing) {
          stmt(
            db,
            `INSERT INTO maintenance_tasks (id, bike_id, kind, anchor_event_id, title, notes, status, created_at)
             VALUES (?, ?, ?, ?, ?, ?, 'open', ?)`
          ).run(t.id, bike.id, t.kind, t.anchor_event_id, t.title, t.notes, nowIso);
        } else if (existing.status !== 'open') {
          stmt(
            db,
            `UPDATE maintenance_tasks SET status = 'open', closed_at = NULL, event_id = NULL WHERE id = ?`
          ).run(t.id);
        }
      }
      const open = stmt(
        db,
        `SELECT * FROM maintenance_tasks WHERE bike_id = ? AND status = 'open'`
      ).all(bike.id) as MaintenanceTask[];
      const sorted = sortEvents(events);
      for (const task of open) {
        if (desired.has(task.id)) continue;
        const done = completingEvent(task, sorted);
        stmt(
          db,
          `UPDATE maintenance_tasks SET status = ?, closed_at = ?, event_id = ? WHERE id = ?`
        ).run(done ? 'done' : 'obsolete', nowIso, done?.id ?? null, task.id);
      }
    }
  })();
  return plans;
}

export function listBikes(db: DB, now = new Date()): BikeView[] {
  const plans = refreshTasks(db, now);
  return listBikeRows(db).map((bike) => {
    const status = plans.get(bike.id)!.status;
    return {
      ...bike,
      status,
      unassigned_rides: unassignedSince(db, bike, status.wax.since),
      open_tasks: stmt(
        db,
        `SELECT * FROM maintenance_tasks WHERE bike_id = ? AND status = 'open' ORDER BY created_at, id`
      ).all(bike.id) as MaintenanceTask[],
      events: sortEvents(eventsOf(db, bike.id)).reverse(),
    };
  });
}

export function getBikeView(db: DB, id: number, now = new Date()): BikeView {
  const view = listBikes(db, now).find((b) => b.id === id);
  if (!view) throw new NotFoundError('Bike not found');
  return view;
}

export interface BikeInput {
  name: string;
  category: BikeCategory;
  wax_interval_km?: number;
  measure_interval_km?: number;
  replace_at_pct?: number;
  /** Initial state: when the chain was last waxed / installed (ISO). */
  waxed_at?: string;
  chain_installed_at?: string;
}

function assertCategoryFree(db: DB, category: BikeCategory, exceptId: number | null): void {
  const other = stmt(
    db,
    `SELECT id, name FROM bikes WHERE category = ? AND retired_at IS NULL AND id IS NOT ?`
  ).get(category, exceptId) as { id: number; name: string } | undefined;
  if (other) {
    throw new ConflictError(`"${other.name}" already gets the ${category} rides; retire it first`);
  }
}

export function createBike(db: DB, input: BikeInput, now = new Date()): number {
  return db.transaction(() => {
    assertCategoryFree(db, input.category, null);
    const id = Number(
      stmt(
        db,
        `INSERT INTO bikes (name, category, wax_interval_km, measure_interval_km, replace_at_pct, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(
        input.name,
        input.category,
        input.wax_interval_km ?? DEFAULT_WAX_INTERVAL_KM[input.category],
        input.measure_interval_km ?? DEFAULT_MEASURE_INTERVAL_KM,
        input.replace_at_pct ?? DEFAULT_REPLACE_AT_PCT,
        now.toISOString()
      ).lastInsertRowid
    );
    if (input.chain_installed_at) insertEvent(db, id, 'chain_replaced', input.chain_installed_at);
    if (input.waxed_at) insertEvent(db, id, 'wax', input.waxed_at);
    return id;
  })();
}

export interface BikePatch {
  name?: string;
  category?: BikeCategory;
  wax_interval_km?: number;
  measure_interval_km?: number;
  replace_at_pct?: number;
  retired?: boolean;
}

export function updateBike(db: DB, id: number, patch: BikePatch, now = new Date()): void {
  db.transaction(() => {
    const bike = getBike(db, id);
    const retired = patch.retired === undefined ? bike.retired_at !== null : patch.retired;
    const category = patch.category ?? bike.category;
    if (!retired) assertCategoryFree(db, category, id);
    stmt(
      db,
      `UPDATE bikes SET name = ?, category = ?, wax_interval_km = ?, measure_interval_km = ?,
         replace_at_pct = ?, retired_at = ? WHERE id = ?`
    ).run(
      patch.name ?? bike.name,
      category,
      patch.wax_interval_km ?? bike.wax_interval_km,
      patch.measure_interval_km ?? bike.measure_interval_km,
      patch.replace_at_pct ?? bike.replace_at_pct,
      retired ? (bike.retired_at ?? now.toISOString()) : null,
      id
    );
  })();
}

function insertEvent(
  db: DB,
  bikeId: number,
  kind: EventKind,
  at: string,
  opts: { valuePct?: number | null; note?: string | null; taskId?: string | null } = {}
): number {
  return Number(
    stmt(
      db,
      `INSERT INTO maintenance_events (bike_id, kind, at, value_pct, note, task_id)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(
      bikeId,
      kind,
      new Date(at).toISOString(),
      kind === 'measure' ? (opts.valuePct ?? null) : null,
      opts.note ?? null,
      opts.taskId ?? null
    ).lastInsertRowid
  );
}

export interface EventInput {
  kind: EventKind;
  at: string;
  value_pct?: number | null;
  note?: string | null;
}

export function addEvent(db: DB, bikeId: number, input: EventInput): number {
  getBike(db, bikeId);
  return insertEvent(db, bikeId, input.kind, input.at, {
    valuePct: input.value_pct,
    note: input.note,
  });
}

/** Undo a mistake; a reminder that this event completed opens again on the next refresh. */
export function deleteEvent(db: DB, bikeId: number, eventId: number): void {
  const r = stmt(db, `DELETE FROM maintenance_events WHERE id = ? AND bike_id = ?`).run(
    eventId,
    bikeId
  );
  if (r.changes === 0) throw new NotFoundError('Event not found');
}

/**
 * A todo app reports a reminder as done. Logs the matching event once (at `completedAt`, so rides
 * after the real service are never lost); repeating the call, or completing a reminder that was
 * already closed by an event logged in Ridestack, changes nothing.
 */
export function completeTask(
  db: DB,
  id: string,
  input: { completedAt: string; notes?: string },
  now = new Date()
): MaintenanceTask {
  db.transaction(() => {
    const task = getTask(db, id);
    if (!task) throw new NotFoundError('Task not found');
    if (task.status === 'done') return;
    if (stmt(db, `SELECT 1 FROM maintenance_events WHERE task_id = ?`).get(id)) return;
    const anchor = stmt(db, `SELECT at FROM maintenance_events WHERE id = ?`).get(
      task.anchor_event_id
    ) as { at: string } | undefined;
    let at = new Date(Math.min(Date.parse(input.completedAt), now.getTime())).toISOString();
    // Never before the anchor: the new event must reset the counter it completes.
    if (anchor && at < anchor.at) at = anchor.at;
    const notes = input.notes ?? '';
    const eventId = insertEvent(db, task.bike_id, EVENT_FOR_TASK[task.kind], at, {
      valuePct: task.kind === 'measure' ? extractReading(notes, task.notes) : null,
      note: userNote(notes, task.notes),
      taskId: id,
    });
    stmt(
      db,
      `UPDATE maintenance_tasks SET status = 'done', closed_at = ?, event_id = ? WHERE id = ?`
    ).run(now.toISOString(), eventId, id);
  })();
  refreshTasks(db, now);
  return getTask(db, id)!;
}

export interface FeedTask {
  id: string;
  title: string;
  notes: string;
  url?: string;
  status: MaintenanceTask['status'];
  /** Local calendar date (YYYY-MM-DD) the todo is due. */
  deadline?: string;
  priority?: TaskPriority;
  createdAt: string;
  closedAt: string | null;
}

/** Task feed protocol v1 (server/src/maintenance/task-feed.md): open tasks plus recently closed ones. */
export function taskFeed(
  db: DB,
  publicUrl: string | null,
  now = new Date(),
  timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
) {
  const localDate = new Intl.DateTimeFormat('en-CA', { timeZone }); // en-CA = YYYY-MM-DD
  refreshTasks(db, now);
  const cutoff = new Date(now.getTime() - FEED_CLOSED_RETENTION_DAYS * 86_400_000).toISOString();
  const rows = stmt(
    db,
    `SELECT * FROM maintenance_tasks WHERE status = 'open' OR closed_at >= ? ORDER BY created_at, id`
  ).all(cutoff) as MaintenanceTask[];
  const url = publicUrl ? `${publicUrl.replace(/\/+$/, '')}/#bikes` : undefined;
  return {
    version: 1 as const,
    source: 'ridestack',
    generatedAt: now.toISOString(),
    tasks: rows.map((t): FeedTask => ({
      id: t.id,
      title: t.title,
      notes: t.notes,
      ...(url ? { url } : {}),
      status: t.status,
      ...urgency(t, localDate),
      createdAt: t.created_at,
      closedAt: t.closed_at,
    })),
  };
}

/** Deadline (fixed: days after the task opened) and priority for the todo, if its kind has them. */
function urgency(
  t: MaintenanceTask,
  localDate: Intl.DateTimeFormat
): { deadline?: string; priority?: TaskPriority } {
  const u = TASK_URGENCY[t.kind];
  if (!u) return {};
  const due = new Date(Date.parse(t.created_at) + u.deadlineDays * 86_400_000);
  return { deadline: localDate.format(due), priority: u.priority };
}
