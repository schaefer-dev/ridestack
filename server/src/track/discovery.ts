/**
 * Which roads were new on which ride. GPS lines of the same road differ by a few metres, so a
 * point only counts as new when no earlier ride came through its grid cell or a neighbouring one.
 */
import { cellNeighbourhood, cellOf } from '../geo/cells.ts';
import type { LatLng } from '../geo/geo.ts';
import { HEAT_SCALE } from './heat.ts';

export interface DatedLine {
  /** Months since year 0 (see `monthIndex`). */
  month: number;
  line: readonly LatLng[];
}

/** "2025-06-…" → 2025 · 12 + 5. */
export function monthIndex(date: string): number {
  return Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
}

/** Points on new roads per ride; `rides` must be in riding order. */
export function newPoints(rides: Iterable<DatedLine>): Array<{ month: number; points: LatLng[] }> {
  const known = new Set<number>();
  const out = [];
  for (const { month, line } of rides) {
    const isNew = new Map<number, boolean>();
    const points: LatLng[] = [];
    for (const p of line) {
      const cell = cellOf(p.lat, p.lng);
      let fresh = isNew.get(cell);
      if (fresh === undefined) {
        fresh = !known.has(cell) && !cellNeighbourhood(p.lat, p.lng).some((c) => known.has(c));
        isNew.set(cell, fresh);
      }
      if (fresh) points.push(p);
    }
    for (const cell of isNew.keys()) known.add(cell);
    out.push({ month, points });
  }
  return out;
}

/**
 * Payload like the heatmap's: flat integers, three per point: latitude and longitude (×1e5, as
 * the difference to the previous point) and the month it was first ridden.
 */
export function encodeDiscovery(rides: ReturnType<typeof newPoints>): number[] {
  const out: number[] = [];
  let prevLat = 0;
  let prevLng = 0;
  for (const { month, points } of rides) {
    for (let i = 0; i < points.length; i += 2) {
      const lat = Math.round(points[i]!.lat * HEAT_SCALE);
      const lng = Math.round(points[i]!.lng * HEAT_SCALE);
      out.push(lat - prevLat, lng - prevLng, month);
      prevLat = lat;
      prevLng = lng;
    }
  }
  return out;
}
