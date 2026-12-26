/** Climbs found in the rides, with the times up them. */
import { Router } from 'express';
import { z } from 'zod';
import type { AppContext } from '../app.ts';
import * as climbs from '../climbs/climbRepo.ts';
import { NotFoundError } from '../errors.ts';
import { bikeTypeFilter, parse } from './http.ts';

const idParam = z.object({ id: z.coerce.number().int().positive() });
const listQuery = z.object({ bike_type: bikeTypeFilter });
const updateBody = z.object({ name: z.string().trim().min(1).max(120) });

export function climbsRouter(ctx: AppContext): Router {
  const { db } = ctx;
  const router = Router();

  const detail = (id: number) => {
    const climb = climbs.getClimb(db, id);
    if (!climb) throw new NotFoundError('Climb not found');
    return {
      ...climb,
      line: climb.line.map((p) => [p.lat, p.lng]),
      efforts: climbs.listEfforts(db, id),
    };
  };

  router.get('/', (req, res) => {
    res.json(climbs.listClimbs(db, parse(listQuery, req.query).bike_type));
  });

  router.get('/:id', (req, res) => {
    res.json(detail(parse(idParam, req.params).id));
  });

  router.patch('/:id', (req, res) => {
    const { id } = parse(idParam, req.params);
    const { name } = parse(updateBody, req.body);
    if (!climbs.setClimbName(db, id, name, 'user')) throw new NotFoundError('Climb not found');
    res.json(detail(id));
  });

  return router;
}
