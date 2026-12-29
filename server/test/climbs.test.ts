import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { CLIMBS_VERSION, scanPendingRides } from '../src/climbs/climbRepo.ts';
import { detectClimbs, findPassages, sampleTrack } from '../src/climbs/detect.ts';
import { parseFit } from '../src/parsers/fit.ts';
import { backfillSensors } from '../src/rides/backfillSensors.ts';
import type { TrackPoint } from '../src/track/codec.ts';
import { testApp } from './helpers/context.ts';
import { buildFit } from './helpers/fit.ts';
import { reversed, ride, type RideOptions, type XY } from './helpers/tracks.ts';

const STEP = 5;
/** 1 km flat, 2 km at 6 %, 1 km flat, all heading east. */
const HILL: XY[] = [
  [0, 0],
  [4000, 0],
];
const profile = (m: number) => 200 + Math.min(Math.max(m - 1000, 0), 2000) * 0.06;
const uphill = (o: RideOptions = {}) =>
  ride(HILL, { stepM: STEP, ele: (i) => profile(i * STEP), ...o });
const downhill = () => ride(reversed(HILL), { stepM: STEP, ele: (i) => profile(4000 - i * STEP) });

describe('detectClimbs', () => {
  it('finds a climb without its flat run-up and run-out', () => {
    const samples = sampleTrack(uphill());
    const climbs = detectClimbs(samples);
    expect(climbs).toHaveLength(1);
    expect(climbs[0]!.from * 25).toBeGreaterThan(850);
    expect(climbs[0]!.from * 25).toBeLessThan(1150);
    expect(climbs[0]!.to * 25).toBeGreaterThan(2850);
    expect(climbs[0]!.to * 25).toBeLessThan(3150);
    expect(climbs[0]!.gainM).toBeCloseTo(120, -1);
  });

  it('keeps a climb with a short dip together, but splits at a real descent', () => {
    const withDip = (lossM: number) =>
      ride(HILL, {
        stepM: STEP,
        ele: (i) => {
          const m = i * STEP;
          const dip = Math.min(Math.max(m - 1900, 0), 200) / 200;
          return 200 + m * 0.06 - dip * (lossM + 12);
        },
      });
    expect(detectClimbs(sampleTrack(withDip(4)))).toHaveLength(1);
    expect(detectClimbs(sampleTrack(withDip(40)))).toHaveLength(2);
  });

  it('ignores descents, bumps and rides without elevation', () => {
    expect(detectClimbs(sampleTrack(downhill()))).toEqual([]);
    const bumpy = ride(HILL, { stepM: STEP, ele: (i) => 200 + 8 * Math.sin(i / 30) });
    expect(detectClimbs(sampleTrack(bumpy))).toEqual([]);
    expect(detectClimbs(sampleTrack(uphill({ ele: () => null })))).toEqual([]);
    expect(detectClimbs([])).toEqual([]);
  });
});

describe('findPassages', () => {
  const samples = sampleTrack(uphill());
  const [climb] = detectClimbs(samples);
  const line = samples.slice(climb!.from, climb!.to + 1);
  const lengthM = (line.length - 1) * 25;

  it('times another ride up, whatever way it came', () => {
    const other = ride(
      [
        [1000 - 600, -900],
        [400, 0],
        [4000, 0],
        [4000, 800],
      ],
      { stepM: STEP, noiseM: 4, speedMps: 5 }
    );
    const passages = findPassages(sampleTrack(other), line);
    expect(passages).toHaveLength(1);
    expect(passages[0]!.durationS! / (lengthM / 5)).toBeCloseTo(1, 1);
  });

  it('counts every repeat, but neither the way down nor a detour', () => {
    const repeats = ride([...HILL, ...reversed(HILL), ...HILL], { stepM: STEP });
    expect(findPassages(sampleTrack(repeats), line)).toHaveLength(2);
    expect(findPassages(sampleTrack(downhill()), line)).toEqual([]);
    const detour = ride(
      [
        [0, 0],
        [1500, 0],
        [1500, 700],
        [2500, 700],
        [2500, 0],
        [4000, 0],
      ],
      { stepM: STEP }
    );
    expect(findPassages(sampleTrack(detour), line)).toEqual([]);
  });
});

describe('climbs API', () => {
  const DAY = 86_400_000;
  const T0 = Date.UTC(2025, 5, 1, 8);

  async function setup() {
    const t = await testApp();
    const add = (points: TrackPoint[]) => {
      const r = t.ctx.importer.import(
        {
          points,
          title: 'Hill',
          activityType: 'road_biking',
          isCycling: true,
          detectedBikeType: null,
        },
        { source: 'gpx', bikeType: 'road' }
      );
      return r.status === 'imported' ? r.ride.id : '';
    };
    const slow = add(uphill({ speedMps: 4, startMs: T0, noiseM: 3 }));
    return { ...t, add, slow };
  }

  it('lists climbs ridden more than once with best times, and ranks each ride', async () => {
    const { app, ctx, add, slow } = await setup();
    expect((await request(app).get('/api/climbs')).body).toEqual([]);
    const fast = add(uphill({ speedMps: 6, startMs: T0 + DAY, noiseM: 3, seed: 5 }));
    await ctx.routes.nameRoutes();

    const { body: list } = await request(app).get('/api/climbs');
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ ride_count: 2, name: expect.stringContaining('Place') });
    expect(list[0].best_s).toBeCloseTo(list[0].length_m / 6, -1.5);
    expect((await request(app).get('/api/climbs?bike_type=mtb')).body).toEqual([]);

    const { body: detail } = await request(app).get(`/api/climbs/${list[0].id}`);
    expect(detail.efforts.map((e: { ride_id: string }) => e.ride_id)).toEqual([fast, slow]);
    expect(detail.line.length).toBeGreaterThan(50);

    const { body: rideDetail } = await request(app).get(`/api/rides/${slow}`);
    expect(rideDetail.climbs).toMatchObject([{ id: list[0].id, place: 2, timed: 2 }]);

    await request(app).delete(`/api/rides/${fast}`);
    expect((await request(app).get('/api/climbs')).body).toEqual([]);
  });

  it('finds a ride recorded by another app, with its route and climbs', async () => {
    const { app, ctx, add, slow } = await setup();
    const fast = add(uphill({ speedMps: 6, startMs: T0 + DAY, noiseM: 3, seed: 5 }));
    ctx.db.prepare('UPDATE rides SET garmin_activity_id = 77 WHERE id = ?').run(slow);
    const get = (q: Record<string, string | number>) =>
      request(app).get('/api/rides/lookup').query(q);

    const { body } = await get({ garmin_id: 77 });
    expect(body.id).toBe(slow);
    expect(body.route.rides.map((r: { id: string }) => r.id)).toEqual([fast, slow]);
    expect(body.climbs).toMatchObject([{ place: 2, timed: 2 }]);
    expect(body.climbs[0].best_s).toBeLessThan(body.climbs[0].duration_s);

    // Another device started a little later, and its Garmin ID is not known here.
    const start = new Date(T0 + DAY + 20_000).toISOString();
    expect((await get({ garmin_id: 5, start, duration_s: 600 })).body.id).toBe(fast);
    const nextDay = new Date(T0 + 3 * DAY).toISOString();
    expect((await get({ start: nextDay, duration_s: 600 })).status).toBe(404);
    expect((await get({})).status).toBe(400);
  });

  it('shows normalized power and heart rate of new, linked and older rides', async () => {
    const { app, ctx } = await setup();
    const points = (day: number) =>
      uphill({ speedMps: 5, startMs: T0 + day * DAY, noiseM: 3, seed: day });
    const fit = (day: number, withSensors = true) =>
      parseFit(buildFit(points(day), { withSensors }));
    const opts = { source: 'garmin', bikeType: 'road' } as const;
    const efforts = async () => {
      const [climb] = (await request(app).get('/api/climbs')).body;
      const { body } = await request(app).get(`/api/climbs/${climb.id}`);
      return Object.fromEntries(
        body.efforts.map((e: { ride_id: string; normalized_power_w: number; avg_hr: number }) => [
          e.ride_id,
          [e.normalized_power_w, e.avg_hr],
        ])
      );
    };

    const fresh = ctx.importer.import(fit(1), opts);
    const linked = ctx.importer.import(fit(2, false), opts);
    const older = ctx.importer.import(fit(3, false), { ...opts, garminActivityId: 33 });
    if (fresh.status !== 'imported' || linked.status !== 'imported' || older.status !== 'imported')
      throw new Error('not imported');
    expect(await efforts()).toMatchObject({
      [fresh.ride.id]: [200, 150],
      [linked.ride.id]: [null, null],
      [older.ride.id]: [null, null],
    });

    ctx.importer.linkExternal(linked.ride, {
      provider: 'hammerhead',
      externalId: 'h2',
      activityType: null,
      bikeType: null,
      durationS: null,
      movingTimeS: null,
      sensors: fit(2).sensors,
    });
    const fitDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ridestack-fit-'));
    fs.writeFileSync(path.join(fitDir, '33.fit'), buildFit(points(3), { withSensors: true }));
    expect(await backfillSensors(ctx.db, fitDir)).toBe(1);
    expect(await backfillSensors(ctx.db, fitDir)).toBe(0);
    fs.rmSync(fitDir, { recursive: true });
    expect(await efforts()).toMatchObject({
      [linked.ride.id]: [200, 150],
      [older.ride.id]: [200, 150],
    });
  });

  it('keeps names given by the user when climbs are found again', async () => {
    const { app, ctx, add } = await setup();
    add(uphill({ speedMps: 6, startMs: T0 + DAY, noiseM: 3, seed: 5 }));
    const id = (await request(app).get('/api/climbs')).body[0].id;
    await request(app).patch(`/api/climbs/${id}`).send({ name: 'Hausberg' });
    ctx.db.prepare('UPDATE climb_scans SET version = ?').run(CLIMBS_VERSION - 1);
    expect(scanPendingRides(ctx.db)).toBe(2);
    expect(scanPendingRides(ctx.db)).toBe(0);
    expect((await request(app).get('/api/climbs')).body).toMatchObject([
      { name: 'Hausberg', ride_count: 2 },
    ]);
    expect((await request(app).get('/api/climbs/999')).status).toBe(404);
  });
});
