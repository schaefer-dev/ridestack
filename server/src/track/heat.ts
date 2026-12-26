/**
 * Heatmap payload: how often each ~50 m grid cell was ridden. Repeated roads collapse into one
 * weighted point, which keeps the response small however many rides share them.
 */
import { cellOf } from '../geo/cells.ts';
import type { LatLng } from '../geo/geo.ts';

export const HEAT_SCALE = 1e5;

/**
 * Flat integers, three per cell: latitude and longitude (×1e5, as the difference to the previous
 * cell) and the number of points. A cell's point is the mean of its points, so lines stay smooth.
 */
export function aggregateHeat(lines: Iterable<readonly LatLng[]>): number[] {
  const cells = new Map<number, { lat: number; lng: number; n: number }>();
  for (const line of lines) {
    for (const p of line) {
      const key = cellOf(p.lat, p.lng);
      const c = cells.get(key);
      if (c) {
        c.lat += p.lat;
        c.lng += p.lng;
        c.n++;
      } else cells.set(key, { lat: p.lat, lng: p.lng, n: 1 });
    }
  }
  const out: number[] = [];
  let prevLat = 0;
  let prevLng = 0;
  for (const [, c] of [...cells].sort((a, b) => a[0] - b[0])) {
    const lat = Math.round((c.lat / c.n) * HEAT_SCALE);
    const lng = Math.round((c.lng / c.n) * HEAT_SCALE);
    out.push(lat - prevLat, lng - prevLng, c.n);
    prevLat = lat;
    prevLng = lng;
  }
  return out;
}
