/** Marked spots: one point with one tag ("mud", "great view"), for planning later rides. */
import { Router } from 'express';
import { z } from 'zod';
import type { AppContext } from '../app.ts';
import { SPOT_TAGS } from '../domain.ts';
import { NotFoundError } from '../errors.ts';
import { snapToRidden } from '../rides/repo.ts';
import { parse } from './http.ts';

const idParam = z.object({ id: z.coerce.number().int().positive() });
const createBody = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  tag: z.enum(SPOT_TAGS),
  note: z.string().trim().max(500).nullable().optional(),
  /** Moves the spot onto the closest ridden road within this distance (taps are imprecise). */
  snap_m: z.number().min(0).max(2500).default(0),
});

const COLUMNS = 'id, lat, lng, tag, note, created_at';

export function spotsRouter(ctx: AppContext): Router {
  const { db } = ctx;
  const router = Router();

  router.get('/', (_req, res) => {
    res.json(db.prepare(`SELECT ${COLUMNS} FROM spots ORDER BY id`).all());
  });

  router.post('/', (req, res) => {
    const b = parse(createBody, req.body);
    const at = (b.snap_m > 0 && snapToRidden(db, b.lat, b.lng, b.snap_m)) || b;
    const { lastInsertRowid } = db
      .prepare(`INSERT INTO spots (lat, lng, tag, note, created_at) VALUES (?, ?, ?, ?, ?)`)
      .run(at.lat, at.lng, b.tag, b.note || null, new Date().toISOString());
    res
      .status(201)
      .json(db.prepare(`SELECT ${COLUMNS} FROM spots WHERE id = ?`).get(lastInsertRowid));
  });

  router.delete('/:id', (req, res) => {
    const { id } = parse(idParam, req.params);
    const { changes } = db.prepare(`DELETE FROM spots WHERE id = ?`).run(id);
    if (changes === 0) throw new NotFoundError('Spot not found');
    res.json({ success: true });
  });

  return router;
}
