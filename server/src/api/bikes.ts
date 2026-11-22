/** HTTP API for bikes and their chain maintenance (wax, measurements, replacements). */
import { Router } from 'express';
import { z } from 'zod';
import type { AppContext } from '../app.ts';
import { BIKE_CATEGORIES, EVENT_KINDS } from '../maintenance/planner.ts';
import {
  addEvent,
  createBike,
  deleteEvent,
  getBikeView,
  listBikes,
  updateBike,
} from '../maintenance/service.ts';
import { parse } from './http.ts';

const isoTime = z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'must be an ISO date/time');
const idParam = z.object({ id: z.coerce.number().int().positive() });
const eventParams = idParam.extend({ eventId: z.coerce.number().int().positive() });
const km = z.number().positive().max(100_000);
const limitPct = z.number().positive().max(5);

const bikeBody = z.object({
  name: z.string().trim().min(1).max(80),
  category: z.enum(BIKE_CATEGORIES),
  wax_interval_km: km.optional(),
  measure_interval_km: km.optional(),
  replace_at_pct: limitPct.optional(),
  waxed_at: isoTime.optional(),
  chain_installed_at: isoTime.optional(),
});
const patchBody = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  category: z.enum(BIKE_CATEGORIES).optional(),
  wax_interval_km: km.optional(),
  measure_interval_km: km.optional(),
  replace_at_pct: limitPct.optional(),
  retired: z.boolean().optional(),
});
const eventBody = z.object({
  kind: z.enum(EVENT_KINDS),
  at: isoTime,
  value_pct: z.number().min(0).max(5).nullable().optional(),
  note: z.string().trim().max(500).nullable().optional(),
});

export function bikesRouter(ctx: AppContext): Router {
  const { db } = ctx;
  const router = Router();

  router.get('/', (_req, res) => {
    res.json(listBikes(db));
  });

  router.post('/', (req, res) => {
    const id = createBike(db, parse(bikeBody, req.body));
    res.status(201).json(getBikeView(db, id));
  });

  router.patch('/:id', (req, res) => {
    const { id } = parse(idParam, req.params);
    updateBike(db, id, parse(patchBody, req.body));
    res.json(getBikeView(db, id));
  });

  router.post('/:id/events', (req, res) => {
    const { id } = parse(idParam, req.params);
    addEvent(db, id, parse(eventBody, req.body));
    res.status(201).json(getBikeView(db, id));
  });

  router.delete('/:id/events/:eventId', (req, res) => {
    const { id, eventId } = parse(eventParams, req.params);
    deleteEvent(db, id, eventId);
    res.json(getBikeView(db, id));
  });

  return router;
}
