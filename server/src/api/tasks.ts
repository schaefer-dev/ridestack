/**
 * Task feed (protocol v1, server/src/maintenance/task-feed.md) for todo apps that mirror maintenance reminders.
 * Polled by the todo app; completions come back here and are idempotent.
 */
import { Router } from 'express';
import { z } from 'zod';
import type { AppContext } from '../app.ts';
import { completeTask, taskFeed } from '../maintenance/service.ts';
import { parse } from './http.ts';

const idParam = z.object({ id: z.string().min(1).max(100) });
const completeBody = z.object({
  completedAt: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'must be an ISO date/time'),
  notes: z.string().max(10_000).optional(),
});

export function tasksRouter(ctx: AppContext): Router {
  const router = Router();

  router.get('/feed', (_req, res) => {
    res.json(taskFeed(ctx.db, ctx.publicUrl, new Date(), ctx.timeZone));
  });

  router.post('/:id/complete', (req, res) => {
    const { id } = parse(idParam, req.params);
    const t = completeTask(ctx.db, id, parse(completeBody, req.body));
    res.json({ id: t.id, status: t.status, closedAt: t.closed_at });
  });

  return router;
}
