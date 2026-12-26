/** Riding year by year, and which roads were new when. Outdoor rides only. */
import { Router } from 'express';
import { z } from 'zod';
import type { AppContext } from '../app.ts';
import { bikeTypeClause } from '../domain.ts';
import { decodePolyline } from '../track/codec.ts';
import { encodeDiscovery, monthIndex, newPoints } from '../track/discovery.ts';
import { RESAMPLE_SPACING_M } from '../track/geometry.ts';
import { bikeTypeFilter, parse } from './http.ts';

interface RideRow {
  id: string;
  title: string | null;
  date: string;
  km: number;
  climbed: number;
  resampled: Buffer;
}

interface Year {
  year: number;
  rides: number;
  km: number;
  climbed_m: number;
  new_km: number;
  /** January to December. */
  months: Array<{ km: number; new_km: number }>;
  longest: { id: string; title: string | null; date: string; km: number };
}

const round1 = (v: number) => Math.round(v * 10) / 10;

export function yearsRouter(ctx: AppContext): Router {
  const { db } = ctx;
  const router = Router();

  /** Years newest first, and the points on new roads (see encodeDiscovery). */
  router.get('/', (req, res) => {
    const { bike_type } = parse(z.object({ bike_type: bikeTypeFilter }), req.query);
    const bike = bikeTypeClause('r.bike_type', bike_type, 'r.indoor');
    const rides = db
      .prepare(
        `SELECT r.id, r.title, COALESCE(r.date, substr(r.start_time, 1, 10)) AS date,
           COALESCE(r.distance_km, 0) AS km, COALESCE(r.elevation_gain_m, 0) AS climbed, g.resampled
         FROM rides r JOIN ride_geometry g ON g.ride_id = r.id
         WHERE COALESCE(r.date, r.start_time) IS NOT NULL ${bike.sql ? `AND ${bike.sql}` : ''}
         ORDER BY COALESCE(r.start_time, r.date), r.id`
      )
      .all(...bike.params) as RideRow[];
    const discovered = newPoints(
      rides.map((r) => ({ month: monthIndex(r.date), line: decodePolyline(r.resampled) }))
    );

    const years = new Map<number, Year>();
    rides.forEach((r, i) => {
      const { month, points } = discovered[i]!;
      const year = Math.floor(month / 12);
      const newKm = (points.length * RESAMPLE_SPACING_M) / 1000;
      const longest = { id: r.id, title: r.title, date: r.date, km: r.km };
      const y = years.get(year) ?? {
        year,
        rides: 0,
        km: 0,
        climbed_m: 0,
        new_km: 0,
        months: Array.from({ length: 12 }, () => ({ km: 0, new_km: 0 })),
        longest,
      };
      years.set(year, y);
      y.rides++;
      y.km += r.km;
      y.climbed_m += r.climbed;
      y.new_km += newKm;
      y.months[month % 12]!.km += r.km;
      y.months[month % 12]!.new_km += newKm;
      if (r.km > y.longest.km) y.longest = longest;
    });
    res.json({
      years: [...years.values()].reverse().map((y) => ({
        ...y,
        km: round1(y.km),
        climbed_m: Math.round(y.climbed_m),
        new_km: round1(y.new_km),
        months: y.months.map((m) => ({ km: round1(m.km), new_km: round1(m.new_km) })),
      })),
      discovery: encodeDiscovery(discovered),
    });
  });

  return router;
}
