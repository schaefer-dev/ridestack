/**
 * Climbs: finding them in a ride and timing every passage of a known one. Pure.
 *
 * Both work on samples every 25 m along the ride. A climb is a stretch that gains height faster
 * than a gentle slope would; a passage is a ride that follows the climb's line from its foot to
 * its top, whichever route it belongs to.
 */
import { distanceM, localProjection, type LatLng } from '../geo/geo.ts';
import type { TrackPoint } from '../track/codec.ts';

export const SAMPLE_M = 25;
/** Elevation is averaged over this many samples to each side. */
const SMOOTH = 3;
/** Slopes below this don't count as climbing: flat run-ups are cut off. */
const BASE_GRADE = 0.02;
/** A climb goes on over dips and flats losing less than this (relative to the base slope). */
const MAX_LOSS_M = 12;
const MIN_GAIN_M = 40;
const MIN_LENGTH_M = 500;
const MIN_GRADE = 0.03;

/** The ride must come this close to the foot and the top … */
const END_RADIUS_M = 35;
/** … follow the line between them … */
const LINE_RADIUS_M = 50;
/** … and not take a much longer or shorter way. */
const LENGTH_TOLERANCE = 0.12;

export interface Sample extends LatLng {
  ele: number | null;
  time: number | null;
}

/** Positions every `SAMPLE_M` metres with interpolated elevation and time. */
export function sampleTrack(track: readonly TrackPoint[]): Sample[] {
  const first = track[0];
  if (!first) return [];
  const mix = (a: number | null, b: number | null, t: number) =>
    a === null || b === null ? null : a + (b - a) * t;
  const out: Sample[] = [{ lat: first.lat, lng: first.lng, ele: first.ele, time: first.time }];
  let next = SAMPLE_M;
  let travelled = 0;
  for (let i = 1; i < track.length; i++) {
    const a = track[i - 1]!;
    const b = track[i]!;
    const length = distanceM(a, b);
    for (; next <= travelled + length; next += SAMPLE_M) {
      const t = (next - travelled) / length;
      out.push({
        lat: a.lat + (b.lat - a.lat) * t,
        lng: a.lng + (b.lng - a.lng) * t,
        ele: mix(a.ele, b.ele, t),
        time: mix(a.time, b.time, t),
      });
    }
    travelled += length;
  }
  return out;
}

function smoothElevation(samples: readonly Sample[]): Array<number | null> {
  return samples.map((_, i) => {
    let sum = 0;
    let n = 0;
    for (let j = Math.max(0, i - SMOOTH); j <= Math.min(samples.length - 1, i + SMOOTH); j++) {
      const { ele } = samples[j]!;
      if (ele === null) return null;
      sum += ele;
      n++;
    }
    return sum / n;
  });
}

export interface DetectedClimb {
  /** Sample indices of the foot and the top. */
  from: number;
  to: number;
  gainM: number;
}

export function detectClimbs(samples: readonly Sample[]): DetectedClimb[] {
  const ele = smoothElevation(samples);
  const out: DetectedClimb[] = [];
  let from = 0;
  let to = 0;
  // Height above the base slope; the climb runs from its lowest to its highest value.
  const height = (i: number) => (ele[i] === null ? null : ele[i]! - i * SAMPLE_M * BASE_GRADE);
  const finish = () => {
    const gainM = (ele[to] ?? 0) - (ele[from] ?? 0);
    const length = (to - from) * SAMPLE_M;
    if (gainM >= MIN_GAIN_M && length >= MIN_LENGTH_M && gainM / length >= MIN_GRADE)
      out.push({ from, to, gainM });
  };
  for (let i = 0; i < samples.length; i++) {
    const h = height(i);
    if (h === null) {
      finish();
      from = to = i + 1;
      continue;
    }
    if (h > (height(to) ?? -Infinity)) to = i;
    if (h < (height(from) ?? Infinity) || h < height(to)! - MAX_LOSS_M) {
      finish();
      from = to = i;
    }
  }
  if (from < samples.length) finish();
  return out;
}

export interface Passage {
  /** Sample indices of the foot and the top. */
  from: number;
  to: number;
  /** Unix ms at the foot; null when the ride has no timestamps. */
  startedAt: number | null;
  durationS: number | null;
}

/** Every time a ride goes up the climb with this line (points every `SAMPLE_M` metres). */
export function findPassages(samples: readonly Sample[], line: readonly LatLng[]): Passage[] {
  const foot = line[0];
  const top = line[line.length - 1];
  if (!foot || !top) return [];
  const proj = localProjection(foot.lat);
  const distSq = (a: LatLng, b: LatLng) =>
    (proj.x(a.lng) - proj.x(b.lng)) ** 2 + (proj.y(a.lat) - proj.y(b.lat)) ** 2;

  /** Closest sample of each separate visit to a point. */
  const visits = (p: LatLng): number[] => {
    const found: number[] = [];
    let best = -1;
    for (let i = 0; i <= samples.length; i++) {
      const near = i < samples.length && distSq(samples[i]!, p) <= END_RADIUS_M ** 2;
      if (near && (best < 0 || distSq(samples[i]!, p) < distSq(samples[best]!, p))) best = i;
      if (!near && best >= 0) {
        found.push(best);
        best = -1;
      }
    }
    return found;
  };

  const follows = (from: number, to: number): boolean => {
    for (let k = 2; k < line.length - 2; k += 4) {
      const at = Math.round(from + ((to - from) * k) / (line.length - 1));
      const slack = 2 + Math.ceil(line.length * LENGTH_TOLERANCE);
      let near = false;
      for (let i = Math.max(from, at - slack); i <= Math.min(to, at + slack) && !near; i++)
        near = distSq(samples[i]!, line[k]!) <= LINE_RADIUS_M ** 2;
      if (!near) return false;
    }
    return true;
  };

  /** Time at the point of the track closest to `p`, between the samples around `i`. */
  const timeAt = (i: number, p: LatLng): number | null => {
    let time = samples[i]!.time;
    let best = distSq(samples[i]!, p);
    for (const j of [i - 1, i]) {
      const a = samples[j];
      const b = samples[j + 1];
      if (!a || !b || a.time === null || b.time === null) continue;
      const dx = proj.x(b.lng) - proj.x(a.lng);
      const dy = proj.y(b.lat) - proj.y(a.lat);
      const len2 = dx * dx + dy * dy;
      if (len2 === 0) continue;
      const along =
        ((proj.x(p.lng) - proj.x(a.lng)) * dx + (proj.y(p.lat) - proj.y(a.lat)) * dy) / len2;
      const t = Math.min(1, Math.max(0, along));
      const d = distSq({ lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t }, p);
      if (d < best) {
        best = d;
        time = a.time + (b.time - a.time) * t;
      }
    }
    return time;
  };

  const steps = line.length - 1;
  const slack = 2 + steps * LENGTH_TOLERANCE;
  const tops = visits(top);
  const out: Passage[] = [];
  for (const from of visits(foot)) {
    const to = tops.find((t) => t > from && Math.abs(t - from - steps) <= slack);
    if (to === undefined || !follows(from, to)) continue;
    const start = timeAt(from, foot);
    const end = timeAt(to, top);
    const timed = start !== null && end !== null && end > start;
    out.push({
      from,
      to,
      startedAt: timed ? Math.round(start) : null,
      durationS: timed ? Math.round((end - start) / 1000) : null,
    });
  }
  return out;
}
