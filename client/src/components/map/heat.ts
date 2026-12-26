import type { HeatPoint } from '../../api';
import { HEAT_RAMP } from '../../domain';
import type { MapTone } from './basemaps';

/** Deeper variant of the brand ramp: the pale low end would vanish on light maps. */
const LIGHT_RAMP = ['#0891b2', '#65a30d', '#ca8a04', '#ea580c', '#dc2626'] as const;

export function heatRamp(tone: MapTone): readonly string[] {
  return tone === 'dark' ? HEAT_RAMP : LIGHT_RAMP;
}

/**
 * leaflet.heat settings for the intensity slider (10..100) and map tone.
 *
 * leaflet.heat uses a pixel's density both as its opacity and as its position on the gradient.
 * Roads ridden once sit at `minOpacity`, so that is the main lever for keeping them visible, and
 * the gradient starts at `minOpacity` so they get the ramp's first colour instead of a mid tone.
 */
export function heatOptions(intensity: number, tone: MapTone) {
  const t = Math.min(Math.max(intensity, 10), 100) / 100;
  const minOpacity = 0.15 + t * 0.35;
  const ramp = heatRamp(tone);
  const span = 1 - minOpacity;
  const gradient: Record<number, string> = { 0: ramp[0]! };
  [0, 0.3, 0.55, 0.8, 1].forEach((p, i) => {
    gradient[Math.round((minOpacity + p * span) * 1000) / 1000] = ramp[i]!;
  });
  return {
    minOpacity,
    gradient,
    max: 1.5 - t * 1.2,
    pointIntensity: 0.3 + t * 0.7,
  };
}

/**
 * Settings that depend on the zoom. Radius/blur grow so lines stay continuous. leaflet.heat
 * doubles every point's weight per zoom level up to `maxZoom`; close up that would turn every road
 * red, so the weight stays the same from zoom 14 on.
 */
export function heatZoomOptions(zoom: number) {
  return { ...heatRadius(zoom), maxZoom: Math.max(18, zoom + 4) };
}

function heatRadius(zoom: number) {
  if (zoom >= 17) return { radius: 28, blur: 20 };
  if (zoom >= 16) return { radius: 17, blur: 13 };
  if (zoom >= 15) return { radius: 10, blur: 8 };
  if (zoom >= 14) return { radius: 8, blur: 7 };
  return { radius: 5, blur: 5 };
}

/** From this zoom on the ~50 m between two points is wider than a point (see `fillGaps`). */
export const GAP_ZOOM = 15;

// Same grid as server/src/geo/cells.ts, which the points come from.
const CELL_LAT = 0.00045;
const CELL_LNG = 0.0007;
const COLS = 2 ** 20;
/** Adds a point between neighbouring ones, so lines don't turn into beads. */
export function fillGaps(points: readonly HeatPoint[]): HeatPoint[] {
  const cells = new Map<number, HeatPoint>();
  for (const p of points)
    cells.set(Math.floor(p[0] / CELL_LAT) * COLS + Math.floor(p[1] / CELL_LNG), p);
  const out = [...points];
  const join = (a: HeatPoint, b: HeatPoint | undefined) => {
    if (b) out.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.min(a[2], b[2])]);
  };
  for (const [key, a] of cells) {
    join(a, cells.get(key + 1));
    join(a, cells.get(key + COLS));
    // Diagonally only where the line doesn't already go through a cell in between.
    if (cells.has(key + COLS)) continue;
    if (!cells.has(key + 1)) join(a, cells.get(key + COLS + 1));
    if (!cells.has(key - 1)) join(a, cells.get(key + COLS - 1));
  }
  return out;
}
