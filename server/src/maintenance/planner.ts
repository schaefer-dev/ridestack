/**
 * Chain maintenance model (pure): drip-wax life and chain wear per bike.
 *
 * - Wax: km since the last wax (or chain replacement: a new chain is prepped and waxed). A reminder
 *   opens at 80 % of the bike's wax interval.
 * - Measure: km since the last checker reading (or chain replacement) ≥ the measure interval.
 * - Replace: the latest reading on the current chain is ≥ the bike's limit (e.g. 0.5 %).
 *
 * Every reminder is anchored on the event that started its counter, so its id is stable
 * (`wax-<bike>-<event>`) until that counter is reset by a newer event.
 */

export const BIKE_CATEGORIES = ['road', 'gravel', 'mtb', 'indoor'] as const;
export type BikeCategory = (typeof BIKE_CATEGORIES)[number];

/** Silca Super Secret drip wax; indoor stays clean, gravel wears it off quickly. */
export const DEFAULT_WAX_INTERVAL_KM: Record<BikeCategory, number> = {
  road: 300,
  gravel: 200,
  mtb: 200,
  indoor: 500,
};
export const DEFAULT_MEASURE_INTERVAL_KM = 1000;
export const DEFAULT_REPLACE_AT_PCT = 0.5;
/** Share of the wax interval after which the wax reminder opens. */
export const WAX_REMINDER_SHARE = 0.8;

export type TaskPriority = 'low' | 'medium' | 'high';
/** Due date (days after the reminder opened) and priority the todo gets; none = no deadline. */
export const TASK_URGENCY: Partial<
  Record<TaskKind, { deadlineDays: number; priority: TaskPriority }>
> = {
  wax: { deadlineDays: 3, priority: 'medium' },
  replace: { deadlineDays: 3, priority: 'medium' },
};

export const EVENT_KINDS = ['wax', 'measure', 'chain_replaced'] as const;
export type EventKind = (typeof EVENT_KINDS)[number];
export type TaskKind = 'wax' | 'measure' | 'replace';

export interface Bike {
  id: number;
  name: string;
  category: BikeCategory;
  wax_interval_km: number;
  measure_interval_km: number;
  replace_at_pct: number;
  retired_at: string | null;
  created_at: string;
}

export interface MaintenanceEvent {
  id: number;
  bike_id: number;
  kind: EventKind;
  /** ISO timestamp; rides starting after it count towards the next service. */
  at: string;
  /** Checker reading in % (measure only); null = checked, fine. */
  value_pct: number | null;
  note: string | null;
  task_id: string | null;
  created_at: string;
}

/** Km ridden on the bike with a start time in (fromIso, toIso]. */
export type Usage = (fromIso: string, toIso?: string) => number;

export interface DesiredTask {
  id: string;
  kind: TaskKind;
  anchor_event_id: number;
  title: string;
  notes: string;
}

export interface BikeStatus {
  wax: { since: string | null; km: number | null; share: number | null; interval_km: number };
  chain: {
    installed_at: string | null;
    km: number | null;
    last_reading: { at: string; value_pct: number } | null;
    km_since_measure: number | null;
    /** Linear projection from the last reading; null without a reading > 0. */
    remaining_km_estimate: number | null;
  };
}

export interface BikePlan {
  status: BikeStatus;
  tasks: DesiredTask[];
}

/** Events oldest first; same timestamp → insertion order. */
export function sortEvents(events: readonly MaintenanceEvent[]): MaintenanceEvent[] {
  return [...events].sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id);
}

function latest(
  sorted: readonly MaintenanceEvent[],
  kinds: readonly EventKind[]
): MaintenanceEvent | null {
  for (let i = sorted.length - 1; i >= 0; i--)
    if (kinds.includes(sorted[i]!.kind)) return sorted[i]!;
  return null;
}

/** Event kinds that reset each reminder's counter (and so complete it). */
export const RESETS: Record<TaskKind, readonly EventKind[]> = {
  wax: ['wax', 'chain_replaced'],
  measure: ['measure', 'chain_replaced'],
  replace: ['chain_replaced'],
};

/** What completing a reminder logs. */
export const EVENT_FOR_TASK: Record<TaskKind, EventKind> = {
  wax: 'wax',
  measure: 'measure',
  replace: 'chain_replaced',
};

const km = (v: number) => `${Math.round(v)} km`;
const day = (iso: string) => iso.slice(0, 10);
export const pct = (v: number) => `${Number(v.toFixed(2))} %`;

export function planBike(bike: Bike, events: readonly MaintenanceEvent[], usage: Usage): BikePlan {
  const sorted = sortEvents(events);
  const waxAnchor = latest(sorted, RESETS.wax);
  const install = latest(sorted, ['chain_replaced']);
  const measureAnchor = latest(sorted, RESETS.measure);
  const onChain = install ? sorted.slice(sorted.indexOf(install) + 1) : sorted;
  const lastMeasure = latest(onChain, ['measure']);
  const lastReading = [...onChain]
    .reverse()
    .find((e) => e.kind === 'measure' && e.value_pct !== null);

  const waxKm = waxAnchor ? usage(waxAnchor.at) : null;
  const chainKm = install ? usage(install.at) : null;
  const sinceMeasure = measureAnchor ? usage(measureAnchor.at) : null;

  let remaining: number | null = null;
  if (install && chainKm !== null && lastReading && lastReading.value_pct! > 0) {
    const kmAtReading = usage(install.at, lastReading.at);
    if (kmAtReading > 0) {
      const lifeKm = (bike.replace_at_pct / lastReading.value_pct!) * kmAtReading;
      remaining = Math.max(0, lifeKm - chainKm);
    }
  }

  const status: BikeStatus = {
    wax: {
      since: waxAnchor?.at ?? null,
      km: waxKm,
      share: waxKm === null ? null : waxKm / bike.wax_interval_km,
      interval_km: bike.wax_interval_km,
    },
    chain: {
      installed_at: install?.at ?? null,
      km: chainKm,
      last_reading: lastReading ? { at: lastReading.at, value_pct: lastReading.value_pct! } : null,
      km_since_measure: sinceMeasure,
      remaining_km_estimate: remaining,
    },
  };

  const tasks: DesiredTask[] = [];
  if (bike.retired_at) return { status, tasks };
  const task = (kind: TaskKind, anchor: MaintenanceEvent, title: string, notes: string) =>
    tasks.push({
      id: `${kind}-${bike.id}-${anchor.id}`,
      kind,
      anchor_event_id: anchor.id,
      title: `${title} – ${bike.name}`,
      notes,
    });

  if (waxAnchor && waxKm !== null && waxKm >= WAX_REMINDER_SHARE * bike.wax_interval_km) {
    task(
      'wax',
      waxAnchor,
      'Wax chain',
      `${km(waxKm)} of ${km(bike.wax_interval_km)} ridden since the last wax (${day(waxAnchor.at)}).`
    );
  }
  if (measureAnchor && sinceMeasure !== null && sinceMeasure >= bike.measure_interval_km) {
    task(
      'measure',
      measureAnchor,
      'Measure chain wear',
      `${km(sinceMeasure)} since the last ${measureAnchor.kind === 'measure' ? 'check' : 'chain change'}.\n` +
        'Write the checker reading in percent on a new line before completing. ' +
        'Leave it out if the chain is fine.'
    );
  }
  if (lastMeasure?.value_pct != null && lastMeasure.value_pct >= bike.replace_at_pct) {
    task(
      'replace',
      lastMeasure,
      `Replace chain (${pct(lastMeasure.value_pct)})`,
      `Checker reading ${pct(lastMeasure.value_pct)} on ${day(lastMeasure.at)}, limit ${pct(bike.replace_at_pct)}.\n` +
        'Complete this when the new (waxed) chain is installed.'
    );
  }
  return { status, tasks };
}

/**
 * The checker reading (in %) the user added to a todo's notes. Lines from the original notes and
 * links are ignored, so their numbers never count. Accepts "0.4", "0,4", "0.4 %". Null = none.
 */
export function extractReading(notes: string, original: string): number | null {
  const originalLines = new Set(
    original
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
  );
  for (const raw of notes.split('\n')) {
    const line = raw.trim();
    if (!line || originalLines.has(line) || line.includes('://')) continue;
    const m = /(?:^|[^\d.,])(\d+(?:[.,]\d+)?)\s*%?/.exec(` ${line}`);
    if (!m) continue;
    const value = Number(m[1]!.replace(',', '.'));
    if (Number.isFinite(value) && value >= 0 && value <= 2) return value;
  }
  return null;
}

/** The user's own text from the notes (original lines and links removed), or null. */
export function userNote(notes: string, original: string): string | null {
  const originalLines = new Set(original.split('\n').map((l) => l.trim()));
  const text = notes
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !originalLines.has(l) && !l.includes('://'))
    .join('\n')
    .slice(0, 500);
  return text || null;
}
