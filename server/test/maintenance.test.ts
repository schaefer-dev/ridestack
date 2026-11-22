import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { DB } from '../src/db/connection.ts';
import { recordIndoorRide } from '../src/garmin/sync.ts';
import {
  extractReading,
  planBike,
  userNote,
  type Bike,
  type MaintenanceEvent,
} from '../src/maintenance/planner.ts';
import { completeTask, listBikes, taskFeed } from '../src/maintenance/service.ts';
import { testApp, testDb } from './helpers/context.ts';

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 9, 1, 8);
const iso = (day: number, hour = 0) => new Date(T0 + day * DAY + hour * 3_600_000).toISOString();

let rideSeq = 0;
function addRide(db: DB, bikeType: string | null, day: number, km: number) {
  db.prepare(
    `INSERT INTO rides (id, title, date, start_time, bike_type, distance_km) VALUES (?, ?, ?, ?, ?, ?)`
  ).run(`r${++rideSeq}`, 'Ride', iso(day).slice(0, 10), iso(day, 1), bikeType, km);
}

// ---- planner (pure) -------------------------------------------------------------------------

const bike: Bike = {
  id: 1,
  name: 'Road bike',
  category: 'road',
  wax_interval_km: 300,
  measure_interval_km: 1000,
  replace_at_pct: 0.5,
  retired_at: null,
  created_at: iso(0),
};
let eventSeq = 0;
const ev = (kind: MaintenanceEvent['kind'], day: number, value: number | null = null) =>
  ({
    id: ++eventSeq,
    bike_id: 1,
    kind,
    at: iso(day),
    value_pct: value,
    note: null,
    task_id: null,
    created_at: iso(day),
  }) satisfies MaintenanceEvent;

/** Usage from a list of [day, km] rides. */
const usageOf =
  (rides: Array<[number, number]>) =>
  (from: string, to = '9999') =>
    rides.filter(([d]) => iso(d, 1) > from && iso(d, 1) <= to).reduce((sum, [, km]) => sum + km, 0);

describe('maintenance planner', () => {
  it('opens the wax reminder at 80 % of the interval', () => {
    const wax = ev('wax', 0);
    const below = planBike(
      bike,
      [wax],
      usageOf([
        [1, 120],
        [2, 119],
      ])
    );
    expect(below.tasks).toEqual([]);
    expect(below.status.wax).toMatchObject({ km: 239, interval_km: 300 });

    const at = planBike(
      bike,
      [wax],
      usageOf([
        [1, 120],
        [2, 120],
      ])
    );
    expect(at.tasks).toEqual([
      expect.objectContaining({
        id: `wax-1-${wax.id}`,
        kind: 'wax',
        title: 'Wax chain – Road bike',
        notes: expect.stringContaining('240 km of 300 km'),
      }),
    ]);
  });

  it('only counts rides after the wax, and a new chain resets wax and wear', () => {
    const rides = usageOf([
      [1, 500],
      [3, 100],
      [5, 50],
    ]);
    const events = [ev('chain_replaced', 0), ev('wax', 0), ev('chain_replaced', 4)];
    const plan = planBike(bike, events, rides);
    expect(plan.status.wax.km).toBe(50);
    expect(plan.status.chain).toMatchObject({ km: 50, km_since_measure: 50, last_reading: null });
    expect(plan.tasks).toEqual([]);
  });

  it('asks to measure every 1000 km and to replace at the limit', () => {
    const install = ev('chain_replaced', 0);
    const rides = usageOf([
      [1, 600],
      [2, 450],
      [4, 100],
    ]);
    expect(planBike(bike, [install, ev('wax', 3)], rides).tasks.map((t) => t.kind)).toEqual([
      'measure',
    ]);

    const fine = ev('measure', 3, 0.25);
    const afterFine = planBike(bike, [install, fine, ev('wax', 3)], rides);
    expect(afterFine.tasks).toEqual([]);
    // 0.25 % after 1050 km → 0.5 % after 2100 km; 1150 km on the chain → 950 km left.
    expect(afterFine.status.chain.remaining_km_estimate).toBeCloseTo(950);

    const worn = ev('measure', 5, 0.55);
    const replace = planBike(bike, [install, fine, worn], rides).tasks.filter(
      (t) => t.kind !== 'wax'
    );
    expect(replace).toEqual([
      expect.objectContaining({
        id: `replace-1-${worn.id}`,
        title: 'Replace chain (0.55 %) – Road bike',
      }),
    ]);
  });

  it('creates nothing for a retired bike or one without a known wax date', () => {
    const rides = usageOf([[1, 5000]]);
    expect(planBike({ ...bike, retired_at: iso(2) }, [ev('wax', 0)], rides).tasks).toEqual([]);
    expect(planBike(bike, [], rides)).toMatchObject({
      tasks: [],
      status: { wax: { km: null }, chain: { km: null } },
    });
  });

  it('reads the checker value the user added to the notes, not numbers of the original', () => {
    const original = '1043 km since the last check (2026-11-01).\nWrite the reading in percent.';
    expect(extractReading(`${original}\n0,4 %`, original)).toBe(0.4);
    expect(extractReading(`measured 0.55\n${original}`, original)).toBe(0.55);
    expect(extractReading(original, original)).toBeNull();
    expect(extractReading(`${original}\nhttp://pi.local:5173/#bikes`, original)).toBeNull();
    expect(extractReading('looks fine, 12 links checked', '')).toBeNull();
    expect(userNote(`${original}\nall good`, original)).toBe('all good');
    expect(userNote(original, original)).toBeNull();
  });
});

// ---- service + API --------------------------------------------------------------------------

describe('bikes and task feed', () => {
  it('creates bikes with category defaults and rejects a second active bike per category', async () => {
    const { app } = await testApp();
    const created = await request(app)
      .post('/api/bikes')
      .send({
        name: 'Gravel bike',
        category: 'gravel',
        waxed_at: iso(0),
        chain_installed_at: iso(0),
      })
      .expect(201);
    expect(created.body).toMatchObject({
      name: 'Gravel bike',
      wax_interval_km: 200,
      measure_interval_km: 1000,
      replace_at_pct: 0.5,
      status: { wax: { km: 0 }, chain: { km: 0 } },
    });
    expect(created.body.events.map((e: MaintenanceEvent) => e.kind)).toEqual([
      'wax',
      'chain_replaced',
    ]);

    await request(app).post('/api/bikes').send({ name: 'Other', category: 'gravel' }).expect(409);
    await request(app).post('/api/bikes').send({ name: 'X', category: 'boat' }).expect(400);
    await request(app).patch(`/api/bikes/${created.body.id}`).send({ retired: true }).expect(200);
    await request(app)
      .post('/api/bikes')
      .send({ name: 'New gravel', category: 'gravel' })
      .expect(201);
  });

  it('mirrors the wax reminder through the feed and logs a completion exactly once', async () => {
    const { app, ctx } = await testApp({ publicUrl: 'http://pi.local:5173/' });
    const { body: b } = await request(app)
      .post('/api/bikes')
      .send({ name: 'Road bike', category: 'road', waxed_at: iso(0) })
      .expect(201);
    addRide(ctx.db, 'road', 1, 150);
    addRide(ctx.db, 'gravel', 2, 500); // other bike
    expect((await request(app).get('/api/tasks/feed')).body.tasks).toEqual([]);

    addRide(ctx.db, 'road', 3, 100);
    addRide(ctx.db, null, 3, 30); // unassigned: not counted, but reported
    const feed = (await request(app).get('/api/tasks/feed').expect(200)).body;
    expect(feed).toMatchObject({ version: 1, source: 'ridestack' });
    expect(feed.tasks).toEqual([
      {
        id: `wax-${b.id}-${b.events[0].id}`,
        title: 'Wax chain – Road bike',
        notes: expect.stringContaining('250 km of 300 km'),
        url: 'http://pi.local:5173/#bikes',
        status: 'open',
        deadline: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        priority: 'medium',
        createdAt: expect.any(String),
        closedAt: null,
      },
    ]);
    const [bikeView] = (await request(app).get('/api/bikes')).body;
    expect(bikeView.unassigned_rides).toBe(1);
    expect(bikeView.open_tasks).toHaveLength(1);

    const id = feed.tasks[0].id;
    const completedAt = iso(4);
    for (let i = 0; i < 2; i++) {
      const r = await request(app)
        .post(`/api/tasks/${id}/complete`)
        .send({ completedAt })
        .expect(200);
      expect(r.body).toMatchObject({ id, status: 'done' });
    }
    const after = (await request(app).get('/api/bikes')).body[0];
    expect(after.events.filter((e: MaintenanceEvent) => e.kind === 'wax')).toHaveLength(2);
    expect(after.events[0]).toMatchObject({ kind: 'wax', at: completedAt, task_id: id });
    expect(after.status.wax.km).toBe(0);
    expect(after.open_tasks).toEqual([]);
    // Closed tasks stay in the feed so the todo app can close its copy.
    expect((await request(app).get('/api/tasks/feed')).body.tasks).toEqual([
      expect.objectContaining({ id, status: 'done' }),
    ]);
    await request(app).post('/api/tasks/nope/complete').send({ completedAt }).expect(404);
    await request(app).post(`/api/tasks/${id}/complete`).send({ completedAt: 'x' }).expect(400);
  });

  it('closes a reminder when the service is logged in Ridestack and reopens it on undo', async () => {
    const { app, ctx } = await testApp();
    const { body: b } = await request(app)
      .post('/api/bikes')
      .send({ name: 'Road bike', category: 'road', waxed_at: iso(0) })
      .expect(201);
    addRide(ctx.db, 'road', 1, 280);
    const [task] = (await request(app).get('/api/tasks/feed')).body.tasks;

    const logged = await request(app)
      .post(`/api/bikes/${b.id}/events`)
      .send({ kind: 'wax', at: iso(2) })
      .expect(201);
    const feed = (await request(app).get('/api/tasks/feed')).body.tasks;
    expect(feed).toEqual([expect.objectContaining({ id: task.id, status: 'done' })]);

    // A completion arriving later (todo app was offline) does not log a second wax.
    await request(app)
      .post(`/api/tasks/${task.id}/complete`)
      .send({ completedAt: iso(2) });
    expect(logged.body.events).toHaveLength(2);
    expect((await request(app).get('/api/bikes')).body[0].events).toHaveLength(2);

    const waxId = logged.body.events[0].id;
    await request(app).delete(`/api/bikes/${b.id}/events/${waxId}`).expect(200);
    expect((await request(app).get('/api/tasks/feed')).body.tasks).toEqual([
      expect.objectContaining({ id: task.id, status: 'open', closedAt: null }),
    ]);
    await request(app).delete(`/api/bikes/${b.id}/events/${waxId}`).expect(404);
  });

  it('marks reminders obsolete when they no longer apply', async () => {
    const { app, ctx } = await testApp();
    const { body: b } = await request(app)
      .post('/api/bikes')
      .send({ name: 'Road bike', category: 'road', waxed_at: iso(0) })
      .expect(201);
    addRide(ctx.db, 'road', 1, 250);
    expect((await request(app).get('/api/tasks/feed')).body.tasks[0].status).toBe('open');
    await request(app).patch(`/api/bikes/${b.id}`).send({ wax_interval_km: 600 }).expect(200);
    const [task] = (await request(app).get('/api/tasks/feed')).body.tasks;
    expect(task.status).toBe('obsolete');
    // Completing it anyway (done in reality) still logs the wax.
    await request(app)
      .post(`/api/tasks/${task.id}/complete`)
      .send({ completedAt: iso(2) });
    expect((await request(app).get('/api/bikes')).body[0].status.wax.km).toBe(0);
  });

  it('turns a measurement typed into the todo into a reading, and a worn chain into a replace task', async () => {
    const db = await testDb();
    const now = new Date(T0 + 30 * DAY);
    const { createBike } = await import('../src/maintenance/service.ts');
    createBike(db, {
      name: 'Road bike',
      category: 'road',
      waxed_at: iso(0),
      chain_installed_at: iso(0),
    });
    addRide(db, 'road', 1, 1000);
    db.prepare(`INSERT INTO maintenance_events (bike_id, kind, at) VALUES (1, 'wax', ?)`).run(
      iso(2)
    );
    const measure = taskFeed(db, null, now).tasks.find((t) => t.id.startsWith('measure'))!;

    completeTask(db, measure.id, { completedAt: iso(3), notes: `${measure.notes}\n0.6` }, now);
    const [view] = listBikes(db, now);
    expect(view!.status.chain.last_reading).toEqual({ at: iso(3), value_pct: 0.6 });
    expect(view!.open_tasks.map((t) => t.title)).toEqual(['Replace chain (0.6 %) – Road bike']);

    completeTask(db, view!.open_tasks[0]!.id, { completedAt: iso(4) }, now);
    const [replaced] = listBikes(db, now);
    expect(replaced!.status.chain).toMatchObject({
      installed_at: iso(4),
      km: 0,
      last_reading: null,
    });
    expect(replaced!.status.wax.since).toBe(iso(4));
  });

  it('counts Garmin indoor rides towards the indoor bike', async () => {
    const db = await testDb();
    const { createBike } = await import('../src/maintenance/service.ts');
    createBike(db, { name: 'Zwift bike', category: 'indoor', waxed_at: iso(0) });
    const indoor = (id: number, day: number, meters: number) =>
      recordIndoorRide(db, {
        activityId: id,
        activityName: 'Indoor Cycling',
        startTimeGMT: iso(day, 1).replace('T', ' ').slice(0, 19),
        activityType: { typeKey: 'virtual_ride' },
        distance: meters,
        elapsedDuration: 3600,
      });
    indoor(1, -1, 30_000); // before the wax
    indoor(2, 1, 35_000);
    indoor(2, 1, 35_000); // recorded twice: upsert
    indoor(3, 2, 25_000);
    addRide(db, 'road', 1, 100);
    expect(listBikes(db)[0]!.status.wax.km).toBeCloseTo(60);
  });

  it('gives wax and replace todos a deadline 3 local days out and medium priority', async () => {
    const db = await testDb();
    const { createBike } = await import('../src/maintenance/service.ts');
    createBike(db, {
      name: 'Road bike',
      category: 'road',
      waxed_at: iso(0),
      chain_installed_at: iso(0),
    });
    addRide(db, 'road', 1, 1200);
    // 23:30 UTC on 20 Nov is already 21 Nov in Berlin.
    const now = new Date('2026-11-20T23:30:00.000Z');
    const tasks = taskFeed(db, null, now, 'Europe/Berlin').tasks;
    expect(tasks.map((t) => [t.id.split('-')[0], t.deadline, t.priority])).toEqual([
      ['measure', undefined, undefined],
      ['wax', '2026-11-24', 'medium'],
    ]);
    // Fixed at creation: a later poll keeps the same deadline.
    const later = taskFeed(db, null, new Date('2026-11-23T08:00:00.000Z'), 'Europe/Berlin');
    expect(later.tasks.find((t) => t.id.startsWith('wax'))!.deadline).toBe('2026-11-24');
  });
});
