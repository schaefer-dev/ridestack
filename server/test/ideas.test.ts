import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { pickIdeas, usualStart, windAlignment, type IdeaRoute } from '../src/ideas/score.ts';
import { createOpenMeteo } from '../src/ideas/weather.ts';
import { parseGpx } from '../src/parsers/gpx.ts';
import { testApp } from './helpers/context.ts';
import { LOOP, LOOP_PARTIAL, reversed, ride, toGpx, toLatLng, type XY } from './helpers/tracks.ts';

const NOW = Date.UTC(2026, 5, 1);
const DAY = 86_400_000;
const east: XY[] = [
  [0, 0],
  [10_000, 0],
  [0, 500],
];
const west = east.map(([x, y]): XY => [-x, y]);

const route = (over: Partial<IdeaRoute>): IdeaRoute => ({
  id: 'r',
  stars: 4,
  distanceKm: 50,
  minutes: 120,
  lastRidden: NOW - 30 * DAY,
  line: ride(east, { stepM: 50 }),
  gainM: 500,
  climbs: [],
  ...over,
});
const ids = (...args: Parameters<typeof pickIdeas>) => pickIdeas(...args).map((i) => i.id);

describe('pickIdeas', () => {
  it('keeps to the distance or time budget and returns at most three', () => {
    const routes = [
      route({ id: 'short', distanceKm: 30, minutes: 80 }),
      route({ id: 'fits' }),
      route({ id: 'untimed', distanceKm: 100, minutes: null }),
    ];
    expect(ids(routes, { km: 50 }, null, NOW)).toEqual(['fits']);
    expect(ids(routes, { minutes: 75 }, null, NOW)).toEqual(['short']);
    const many = Array.from({ length: 6 }, (_, i) => route({ id: `m${i}` }));
    expect(ids(many, { km: 50 }, null, NOW)).toHaveLength(3);
  });

  it('prefers more stars, then routes not ridden lately', () => {
    const routes = [
      route({ id: 'recent', lastRidden: NOW - 2 * DAY }),
      route({ id: 'old', lastRidden: NOW - 200 * DAY }),
      route({ id: 'best', stars: 6, lastRidden: NOW - 100 * DAY }),
    ];
    expect(ids(routes, { km: 50 }, null, NOW)).toEqual(['best', 'old', 'recent']);
  });

  it('prefers headwind on the way out, whichever way round the loop is ridden', () => {
    const line = ride(east, { stepM: 50 });
    expect(windAlignment(line, 90)).toBeCloseTo(1, 1);
    expect(windAlignment(ride(reversed(east), { stepM: 50 }), 90)).toBeCloseTo(1, 1);
    expect(windAlignment(line, 270)).toBeCloseTo(-1, 1);
    const routes = [route({ id: 'west', line: ride(west, { stepM: 50 }) }), route({ id: 'east' })];
    const wind = { speedKmh: 25, fromDeg: 90 };
    expect(ids(routes, { km: 50 }, wind, NOW)).toEqual(['east', 'west']);
    expect(pickIdeas(routes, { km: 50 }, wind, NOW).map((i) => i.reasons[0])).toEqual([
      'headwind out, tailwind home',
      'headwind on the way home',
    ]);
    // A breeze is not worth mentioning.
    expect(pickIdeas(routes, { km: 50 }, { speedKmh: 5, fromDeg: 90 }, NOW)[0]!.reasons).toEqual(
      []
    );
  });

  it('puts unrated routes after all rated ones', () => {
    const routes = [
      route({ id: 'unrated', stars: null, lastRidden: null }),
      route({ id: 'rated', stars: 1, lastRidden: NOW - DAY }),
    ];
    expect(ids(routes, { km: 50 }, null, NOW)).toEqual(['rated', 'unrated']);
  });

  it('prefers flat routes for easy rides', () => {
    const routes = [route({ id: 'hilly', gainM: 800 }), route({ id: 'flat', gainM: 150 })];
    expect(ids(routes, { km: 50 }, null, NOW, { flat: true })).toEqual(['flat', 'hilly']);
    const unknown = [route({ id: 'unknown', gainM: null }), route({ id: 'x', gainM: 300 })];
    expect(ids(unknown, { km: 50 }, null, NOW, { flat: true })).toEqual(['x', 'unknown']);
  });

  it('prefers routes with a climb long enough for the intervals', () => {
    const climb = (id: number, minutes: number) => ({ id, name: `Climb ${id}`, minutes });
    const routes = [
      route({ id: 'none' }),
      route({ id: 'short', climbs: [climb(1, 3)] }),
      route({ id: 'long', climbs: [climb(2, 20)] }),
      route({ id: 'suits', climbs: [climb(1, 3), climb(3, 9), climb(4, 6)] }),
    ];
    const ideas = pickIdeas(routes, { km: 50 }, null, NOW, { climbMinutes: 5 });
    expect(ideas[0]).toMatchObject({ id: 'suits', climb: { id: 4 } });
    expect(ideas.slice(1).map((i) => i.climb)).toEqual([null, null]);
  });

  it('finds where most rides start', () => {
    const home = toLatLng([0, 0]);
    const holiday = toLatLng([90_000, 0]);
    expect(usualStart([holiday, home, toLatLng([200, 0])])).toEqual(home);
    expect(usualStart([])).toBeNull();
  });
});

describe('wind', () => {
  it('asks once per half hour with a rounded position and survives failures', async () => {
    const urls: string[] = [];
    let ok = true;
    let now = 0;
    const fetchFn = (async (url: URL) => {
      urls.push(String(url));
      if (!ok) throw new Error('offline');
      return Response.json({ current: { wind_speed_10m: 18.2, wind_direction_10m: 240 } });
    }) as unknown as typeof fetch;
    const wind = createOpenMeteo('https://weather.test', fetchFn, () => now);
    expect(await wind(49.2345, 7.0123)).toEqual({ speedKmh: 18.2, fromDeg: 240 });
    await wind(49.2399, 7.0199);
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain('latitude=49.2&longitude=7.0');
    ok = false;
    now = 31 * 60_000;
    expect(await wind(49.2345, 7.0123)).toBeNull();
  });
});

describe('ideas API and GPX export', () => {
  async function setup() {
    const t = await testApp({ wind: async () => ({ speedKmh: 20.4, fromDeg: 90 }) });
    const add = (w: XY[], day: number) => {
      const gpx = toGpx(ride(w, { noiseM: 3, seed: day + 1, startMs: NOW - day * DAY }), {});
      const r = t.ctx.importer.import(parseGpx(gpx), { source: 'gpx', bikeType: 'gravel' });
      return r.status === 'imported' ? r.ride.route_id! : '';
    };
    return { ...t, loop: add(LOOP, 1), partial: add(LOOP_PARTIAL, 5) };
  }

  it('suggests rated routes only, for the chosen bike', async () => {
    const { app, loop } = await setup();
    const get = (q: string) => request(app).get(`/api/ideas?${q}`);
    expect((await get('km=20')).body.ideas).toEqual([]);
    await request(app).patch(`/api/routes/${loop}`).send({ stars: 5 });
    const { body } = await get('km=20&bike_type=gravel');
    expect(body.wind).toEqual({ speed_kmh: 20, from_deg: 90 });
    expect(body.ideas).toHaveLength(1);
    expect(body.ideas[0]).toMatchObject({ route: { id: loop, stars: 5 }, minutes: 48 });
    expect((await get('km=20&bike_type=road')).body.ideas).toEqual([]);
    expect(body.ideas[0]).toMatchObject({ climb: null });
    const all = (await get('km=24&unrated=true')).body.ideas;
    expect(all.map((i: { route: { stars: number | null } }) => i.route.stars)).toEqual([5, null]);
    expect((await get('km=20&flat=true')).body.ideas).toHaveLength(1);
    expect((await get('km=20&flat=true&climb_minutes=5')).status).toBe(400);
    expect((await get('km=20&minutes=60')).status).toBe(400);
    expect((await get('')).status).toBe(400);
  });

  it('exports a route as GPX with its rating in the name and no timestamps', async () => {
    const { app, loop } = await setup();
    await request(app)
      .patch(`/api/routes/${loop}`)
      .send({ name: 'Wald & Wiese', stars: 5, surface: 'gravel' });
    const res = await request(app).get(`/api/routes/${loop}/gpx`).buffer(true).parse(asText);
    expect(res.headers['content-type']).toContain('application/gpx+xml');
    expect(res.headers['content-disposition']).toContain('5SG Wald & Wiese.gpx');
    expect(res.body).not.toContain('<time>');
    const parsed = parseGpx(res.body as string);
    expect(parsed.title).toBe('5SG Wald & Wiese');
    expect(parsed.points[0]!.ele).toBe(300);
    expect((await request(app).get('/api/routes/nope/gpx')).status).toBe(404);
  });
});

function asText(res: request.Response, done: (e: Error | null, body: string) => void) {
  let text = '';
  const stream = res as unknown as NodeJS.ReadableStream;
  stream.on('data', (c: Buffer) => (text += c.toString()));
  stream.on('end', () => done(null, text));
}
