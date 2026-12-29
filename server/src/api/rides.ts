import { Router } from 'express';
import { z } from 'zod';
import type { AppContext } from '../app.ts';
import { rideClimbs } from '../climbs/climbRepo.ts';
import { BIKE_TYPES, type BikeType } from '../domain.ts';
import { BadRequestError, NotFoundError } from '../errors.ts';
import { pathLengthM } from '../geo/geo.ts';
import { acceptedNames } from '../matching/plannedRepo.ts';
import { getRouteSummary, listRouteRows } from '../matching/routeRepo.ts';
import { parseFit } from '../parsers/fit.ts';
import { parseGpx } from '../parsers/gpx.ts';
import type { ParsedActivity } from '../parsers/parsedActivity.ts';
import * as rides from '../rides/repo.ts';
import { bikeTypeFilter, boolString, parse, upload } from './http.ts';

const idParam = z.object({ id: z.string().min(1) });

const listQuery = z.object({ bike_type: bikeTypeFilter, route_id: z.string().optional() });

const nearQuery = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  radius_m: z.coerce.number().positive().max(500).default(30),
  /** Look this far for the closest ridden road first (map taps are imprecise). */
  snap_m: z.coerce.number().min(0).max(2500).default(0),
  bike_type: bikeTypeFilter,
});

/** How other apps know a ride: by its Garmin ID, or by when it was recorded. */
const lookupQuery = z
  .object({
    garmin_id: z.coerce.number().int().positive().optional(),
    start: z.iso.datetime({ offset: true }).optional(),
    duration_s: z.coerce
      .number()
      .positive()
      .max(2 * 86_400)
      .default(60),
  })
  .refine((q) => q.garmin_id !== undefined || q.start !== undefined, 'Give garmin_id or start');
/** Recordings of the same ride by two devices share at least this much of the shorter one. */
const SAME_RIDE_OVERLAP = 0.5;

const updateBody = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    notes: z.string().max(5000).nullable().optional(),
    bike_type: z.enum(BIKE_TYPES).nullable().optional(),
  })
  .refine((b) => Object.keys(b).length > 0, 'No fields to update');

const importBody = z.object({
  /** Bike type for rides where none is detected. Empty = leave unassigned. */
  bike_type: z.enum([...BIKE_TYPES, '']).default(''),
  skip_non_cycling: boolString,
  use_detected_bike_type: boolString,
});

const routeBody = z.object({ route_id: z.string().min(1).nullable() });

function parseUpload(file: Express.Multer.File): ParsedActivity {
  return file.originalname.toLowerCase().endsWith('.fit')
    ? parseFit(new Uint8Array(file.buffer))
    : parseGpx(file.buffer.toString('utf-8'), file.originalname);
}

export function ridesRouter(ctx: AppContext): Router {
  const { db } = ctx;
  const router = Router();

  const withRouteNames = (rows: rides.RideRow[]) => {
    const routes = new Map(listRouteRows(db).map((r) => [r.id, r]));
    const planned = acceptedNames(db);
    return rows.map((r) => {
      const route = r.route_id ? routes.get(r.route_id) : undefined;
      return {
        ...r,
        route_name: route?.name ?? null,
        route_stars: route?.stars ?? null,
        route_surface: route?.surface ?? null,
        planned_route_name: route ? (planned.get(route.id) ?? null) : null,
      };
    });
  };

  router.get('/', (req, res) => {
    const q = parse(listQuery, req.query);
    res.json(withRouteNames(rides.listRides(db, { bikeTypes: q.bike_type, routeId: q.route_id })));
  });

  router.get('/near-point', (req, res) => {
    const q = parse(nearQuery, req.query);
    const filter = { bikeTypes: q.bike_type };
    const at =
      (q.snap_m > q.radius_m && rides.snapToRidden(db, q.lat, q.lng, q.snap_m, filter)) || q;
    res.json(withRouteNames(rides.ridesNear(db, at.lat, at.lng, q.radius_m, filter)));
  });

  /** A ride recorded by another app, with the earlier rides on its route and its climbs. */
  router.get('/lookup', (req, res) => {
    const q = parse(lookupQuery, req.query);
    let ride = q.garmin_id !== undefined ? rides.findByGarminId(db, q.garmin_id) : undefined;
    if (!ride && q.start !== undefined) {
      const start = Date.parse(q.start);
      const [best] = rides.findOverlapping(db, start, start + q.duration_s * 1000);
      if (best && best.overlap >= SAME_RIDE_OVERLAP) ride = best.ride;
    }
    if (!ride) throw new NotFoundError('Ride not found');
    const route = ride.route_id ? getRouteSummary(db, ride.route_id) : undefined;
    res.json({
      id: ride.id,
      route: route
        ? {
            id: route.id,
            name: route.name,
            stars: route.stars,
            surface: route.surface,
            rides: rides.listRides(db, { routeId: route.id }).map((r) => ({
              id: r.id,
              date: r.start_time ?? r.date,
              moving_time_s: r.moving_time_s ?? r.duration_s,
              normalized_power_w: r.normalized_power_w,
              direction: r.route_direction,
            })),
          }
        : null,
      climbs: rideClimbs(db, ride.id),
    });
  });

  router.post('/preview', upload.array('files'), (req, res) => {
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    if (files.length === 0) throw new BadRequestError('No files provided');
    const previews = [];
    const errors = [];
    const seenStarts = new Set<number>();
    for (const file of files) {
      try {
        const parsed = parseUpload(file);
        const start = parsed.points.find((p) => p.time !== null)?.time ?? null;
        const existing = ctx.importer.findDuplicate(parsed)?.ride;
        const duplicate = existing
          ? { title: existing.title }
          : start !== null && seenStarts.has(start)
            ? { title: '(another file in this upload)' }
            : undefined;
        if (start !== null) seenStarts.add(start);
        previews.push({
          filename: file.originalname,
          title: parsed.title,
          date: start !== null ? ctx.importer.localDate(start) : null,
          distance_km: Math.round((parsed.distanceM ?? pathLengthM(parsed.points)) / 10) / 100,
          activityType: parsed.activityType,
          isCycling: parsed.isCycling,
          detectedBikeType: parsed.detectedBikeType,
          isDuplicate: !!duplicate,
          duplicateOf: duplicate?.title ?? null,
          pointCount: parsed.points.length,
        });
      } catch (e) {
        errors.push({ filename: file.originalname, error: (e as Error).message });
      }
    }
    res.json({ previews, errors });
  });

  router.post('/', upload.array('files'), (req, res) => {
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    if (files.length === 0) throw new BadRequestError('No files provided');
    const opts = parse(importBody, req.body);
    const imported = [];
    const skipped = [];
    const errors = [];
    for (const file of files) {
      try {
        const parsed = parseUpload(file);
        if (opts.skip_non_cycling && !parsed.isCycling && parsed.activityType !== 'unknown') {
          skipped.push({
            file: file.originalname,
            reason: `Non-cycling activity (${parsed.activityType})`,
          });
          continue;
        }
        const detected = opts.use_detected_bike_type ? parsed.detectedBikeType : null;
        const bikeType: BikeType | null = detected ?? (opts.bike_type || null);
        const result = ctx.importer.import(parsed, { source: 'gpx', bikeType });
        if (result.status === 'duplicate') {
          skipped.push({
            file: file.originalname,
            reason: `Already imported as "${result.existing.title ?? 'untitled'}" (${result.existing.date ?? 'no date'})`,
          });
        } else {
          imported.push(result.ride);
        }
      } catch (e) {
        errors.push({ file: file.originalname, error: (e as Error).message });
      }
    }
    if (imported.length > 0) ctx.nameRoutesInBackground();
    res.json({
      imported,
      skipped,
      errors,
      summary: {
        total: files.length,
        success: imported.length,
        skipped: skipped.length,
        failed: errors.length,
      },
    });
  });

  router.get('/:id', (req, res) => {
    const { id } = parse(idParam, req.params);
    const ride = rides.getRide(db, id);
    if (!ride) throw new NotFoundError('Ride not found');
    const track = rides.loadTrack(db, id) ?? [];
    const [withName] = withRouteNames([ride]);
    res.json({
      ...withName,
      track: track.map((p) => [p.lat, p.lng]),
      elevation: track.map((p) => p.ele),
      devices: rides.listDevices(db, id),
      climbs: rideClimbs(db, id),
    });
  });

  const update = (req: import('express').Request, res: import('express').Response) => {
    const { id } = parse(idParam, req.params);
    const body = parse(updateBody, req.body);
    const ride = rides.getRide(db, id);
    if (!ride) throw new NotFoundError('Ride not found');
    if (ride.indoor === 1 && body.bike_type !== undefined) {
      throw new BadRequestError('Indoor rides always count towards the indoor bike');
    }
    rides.updateRide(db, id, { title: body.title, notes: body.notes, bikeType: body.bike_type });
    res.json(rides.getRide(db, id));
  };
  router.patch('/:id', update);
  router.put('/:id', update);

  router.delete('/:id', (req, res) => {
    const { id } = parse(idParam, req.params);
    const ride = rides.getRide(db, id);
    if (!ride) throw new NotFoundError('Ride not found');
    db.transaction(() => {
      rides.deleteRide(db, id);
      if (ride.route_id) ctx.routes.recenterRoute(ride.route_id);
    })();
    res.json({ success: true });
  });

  /** Simplified display line only: cheap enough for hover previews. */
  router.get('/:id/line', (req, res) => {
    const { id } = parse(idParam, req.params);
    const line = rides.loadDisplayLine(db, id);
    if (!line) throw new NotFoundError('Ride not found');
    res.json({ track: line.map((p) => [p.lat, p.lng]) });
  });

  router.get('/:id/deviation', (req, res) => {
    const { id } = parse(idParam, req.params);
    const d = ctx.routes.deviation(id);
    const toPairs = (runs: Array<Array<{ lat: number; lng: number }>>) =>
      runs.map((run) => run.map((p) => [p.lat, p.lng]));
    res.json({ ...d, detours: toPairs(d.detours), skipped: toPairs(d.skipped) });
  });

  router.put('/:id/route', (req, res) => {
    const { id } = parse(idParam, req.params);
    const { route_id } = parse(routeBody, req.body);
    const routeId = ctx.routes.moveRide(id, route_id);
    ctx.nameRoutesInBackground();
    res.json({ route_id: routeId });
  });

  return router;
}
