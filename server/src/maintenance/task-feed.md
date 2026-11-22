# Task feed (protocol v1)

Ridestack publishes its chain maintenance reminders (wax, measure, replace chain) as a small
JSON feed. A todo app polls it, mirrors each task as a todo and reports completions back. The todo
app needs no knowledge of bikes or chains. Ridestack is the source of truth.

Ridestack has no login, so expose it only on your home network or VPN.

## `GET /api/tasks/feed`

```json
{
  "version": 1,
  "source": "ridestack",
  "generatedAt": "2026-11-22T10:00:00.000Z",
  "tasks": [
    {
      "id": "wax-2-17",
      "title": "Wax chain – Gravel bike",
      "notes": "165 km of 200 km ridden since the last wax (2026-11-10).",
      "url": "http://raspberrypi.local:5173/#bikes",
      "status": "open",
      "deadline": "2026-11-24",
      "priority": "medium",
      "createdAt": "2026-11-21T18:02:11.000Z",
      "closedAt": null
    }
  ]
}
```

- `id`: stable and unique. The same reminder always has the same id. A new reminder of the same
  kind for the same bike gets a new id.
- `status`: `open`, `done` (the service was logged, in Ridestack or through the feed) or
  `obsolete` (no longer needed, e.g. the interval was raised). A task can go back to `open`, for
  example when the event that completed it is deleted as a mistake.
- Closed tasks stay in the feed for 30 days, so mirrors can close their copies.
- `deadline` (local calendar date, `YYYY-MM-DD`) and `priority` (`low`, `medium`, `high`) are
  optional. Ridestack sets them on wax and replace-chain tasks: due 3 days after the task opened,
  medium priority. The deadline is fixed when the task opens and does not move on later polls.
- `url` is optional (only if `RIDESTACK_PUBLIC_URL` is set).
- Clients must reject any other `version`.

## `POST /api/tasks/:id/complete`

```json
{ "completedAt": "2026-11-22T09:41:00.000Z", "notes": "…the todo's notes…" }
```

- Logs the service at `completedAt` (clamped to now), not at the time the request arrives, so a
  completion queued while Ridestack was unreachable is still correct.
- Idempotent: repeating it, or completing a task that is already `done`, logs nothing new.
  Completing an `obsolete` task still logs the service, because it was done in reality.
- For "Measure chain wear" tasks, a number the user added to the notes (`0.4`, `0,4`, `0.4 %`) is
  the checker reading. Lines of the original notes and links are ignored. No number means
  "checked, fine". A reading at or above the bike's limit opens a "Replace chain" task.
- Responses: `200 {id, status, closedAt}`, `404` for an unknown id, `400` for invalid input.

## Client rules (as implemented by Morrow)

1. A new `open` task becomes a todo once, with an id derived from the task id, plus its deadline
   and priority if given. Title, notes, deadline and priority are never overwritten afterwards.
2. A todo completed locally is reported with `POST …/complete`. The report is retried until it
   succeeds, which is safe because the call is idempotent.
3. A todo cancelled or deleted locally only dismisses the reminder. Nothing is reported and the
   todo is not recreated.
4. When the feed changes a task's status, the mirror follows: `done` completes the todo,
   `obsolete` cancels it, `open` reopens it.
