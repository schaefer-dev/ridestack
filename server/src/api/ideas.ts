/** "What to ride today": a few routes for a distance or time budget. */
import { Router } from 'express';
import { z } from 'zod';
import type { AppContext } from '../app.ts';
import { usualClimbTimes } from '../climbs/climbRepo.ts';
import { BIKE_TYPES } from '../domain.ts';
import { haversineM, type LatLng } from '../geo/geo.ts';
import { pickIdeas, usualStart, type IdeaRoute, type Terrain } from '../ideas/score.ts';
import { listRouteSummaries } from '../matching/routeRepo.ts';
import { loadShape } from '../rides/repo.ts';
import { boolString, parse } from './http.ts';

const query = z
  .object({
    km: z.coerce.number().min(5).max(500).optional(),
    minutes: z.coerce.number().min(15).max(1440).optional(),
    bike_type: z.enum(BIKE_TYPES).optional(),
    /** Also suggest ridden routes without stars, after the rated ones. */
    unrated: boolString,
    /** Prefer flat routes (easy rides) … */
    flat: boolString,
    /** … or those with a climb long enough for intervals of this length. */
    climb_minutes: z.coerce.number().min(1).max(120).optional(),
  })
  .refine((q) => (q.km === undefined) !== (q.minutes === undefined), 'Give either km or minutes')
  .refine((q) => !(q.flat && q.climb_minutes !== undefined), 'Give either flat or climb_minutes');

/** Rides that tell where the user usually starts. */
const RECENT_RIDES = 100;
const MAX_START_DISTANCE_M = 10_000;

export function ideasRouter(ctx: AppContext): Router {
  const { db } = ctx;
  const router = Router();

  router.get('/', async (req, res) => {
    const q = parse(query, req.query);
    const starts = db
      .prepare(
        `SELECT g.start_lat AS lat, g.start_lng AS lng FROM rides r
         JOIN ride_geometry g ON g.ride_id = r.id
         ORDER BY COALESCE(r.start_time, r.date) DESC LIMIT ?`
      )
      .all(RECENT_RIDES) as LatLng[];
    const home = usualStart(starts);
    const minutes = new Map(
      (
        db
          .prepare(
            `SELECT route_id, AVG(COALESCE(moving_time_s, duration_s)) / 60 AS minutes
             FROM rides WHERE route_id IS NOT NULL GROUP BY route_id`
          )
          .all() as Array<{ route_id: string; minutes: number | null }>
      ).map((r) => [r.route_id, r.minutes])
    );

    const summaries = new Map(listRouteSummaries(db).map((r) => [r.id, r]));
    const climbs = q.climb_minutes !== undefined ? usualClimbTimes(db) : new Map();
    const candidates: IdeaRoute[] = [];
    for (const r of summaries.values()) {
      if ((!r.stars && !q.unrated) || !r.reference_ride_id || r.avg_distance_km === null) continue;
      const suits =
        !q.bike_type ||
        r.surface === q.bike_type ||
        (r.bike_types ?? '').split(',').includes(q.bike_type);
      if (!suits) continue;
      const line = loadShape(db, r.reference_ride_id)?.line ?? [];
      const start = line[0];
      if (!start || !home) continue;
      if (haversineM(start.lat, start.lng, home.lat, home.lng) > MAX_START_DISTANCE_M) continue;
      candidates.push({
        id: r.id,
        stars: r.stars || null,
        distanceKm: r.avg_distance_km,
        minutes: minutes.get(r.id) ?? null,
        lastRidden: r.last_ridden ? Date.parse(r.last_ridden) : null,
        line,
        gainM: r.avg_elevation_gain_m,
        climbs: climbs.get(r.reference_ride_id) ?? [],
      });
    }

    const wind = home && candidates.length > 0 ? await ctx.wind(home.lat, home.lng) : null;
    const terrain: Terrain | null = q.flat
      ? { flat: true }
      : q.climb_minutes !== undefined
        ? { climbMinutes: q.climb_minutes }
        : null;
    const budget = q.km !== undefined ? { km: q.km } : { minutes: q.minutes! };
    res.json({
      wind: wind && { speed_kmh: Math.round(wind.speedKmh), from_deg: Math.round(wind.fromDeg) },
      ideas: pickIdeas(candidates, budget, wind, Date.now(), terrain).map((i) => ({
        route: summaries.get(i.id),
        minutes: minutes.get(i.id) != null ? Math.round(minutes.get(i.id)!) : null,
        reasons: i.reasons,
        headwind: i.headwind,
        climb: i.climb && { ...i.climb, minutes: Math.round(i.climb.minutes) },
      })),
    });
  });

  return router;
}
