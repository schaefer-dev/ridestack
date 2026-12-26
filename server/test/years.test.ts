import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { BikeType } from '../src/domain.ts';
import { encodeDiscovery, monthIndex, newPoints } from '../src/track/discovery.ts';
import { testApp } from './helpers/context.ts';
import { LOOP, LOOP_EXTENDED, ride, type XY } from './helpers/tracks.ts';

const line = (w: XY[], seed: number) => ride(w, { stepM: 25, noiseM: 4, seed });

describe('newPoints', () => {
  it('counts a road once, however often and in whatever direction it is ridden', () => {
    const month = monthIndex('2025-06-01');
    const [first, again, extended] = newPoints([
      { month, line: line(LOOP, 1) },
      { month: month + 1, line: line([...LOOP].reverse(), 2) },
      { month: month + 2, line: line(LOOP_EXTENDED, 3) },
    ]);
    expect(first!.points.length * 25).toBeCloseTo(20_000, -3);
    expect(again!.points).toEqual([]);
    // 3 km out; the way back is no longer new, but part of the same ride.
    expect(extended!.points.length * 25).toBeGreaterThan(5500);
    expect(extended!.points.length * 25).toBeLessThan(6500);
    expect(encodeDiscovery([again!, extended!]).filter((_, i) => i % 3 === 2)[0]).toBe(month + 2);
  });
});

describe('years API', () => {
  it('sums up outdoor rides by year and month', async () => {
    const { app, ctx } = await testApp();
    expect((await request(app).get('/api/years')).body).toEqual({ years: [], discovery: [] });
    const add = (w: XY[], startMs: number, bikeType: BikeType) =>
      ctx.importer.import(
        {
          points: ride(w, { startMs, noiseM: 3, seed: startMs % 97 }),
          title: 'Ride',
          activityType: 'unknown',
          isCycling: true,
          detectedBikeType: null,
        },
        { source: 'gpx', bikeType }
      );
    add(LOOP, Date.UTC(2024, 5, 1, 8), 'road');
    add(LOOP, Date.UTC(2025, 2, 1, 8), 'road');
    add(LOOP_EXTENDED, Date.UTC(2025, 6, 1, 8), 'gravel');
    const { years } = (await request(app).get('/api/years')).body;
    expect(years.map((y: { year: number }) => y.year)).toEqual([2025, 2024]);
    expect(years[0]).toMatchObject({ rides: 2, longest: { date: '2025-07-01' } });
    expect(years[0].months[2].km).toBeCloseTo(20, 0);
    expect(years[0].months[2].new_km).toBeLessThan(0.5);
    expect(years[0].new_km).toBeCloseTo(6, 0);
    const gravel = (await request(app).get('/api/years?bike_type=gravel')).body.years;
    expect(gravel).toHaveLength(1);
    expect(gravel[0].new_km).toBeGreaterThan(20);
  });
});
