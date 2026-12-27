/**
 * Power and heart rate of a ride: compact storage and figures for a part of it. Pure.
 *
 * Kept apart from the track because they are recorded without GPS too, and may come from another
 * copy of the ride than the track.
 *
 * Layout (little endian, columnar), `n` samples:
 *   int32 ms since t0 [n] | uint16 watts [n] (0xFFFF = none) | uint8 bpm [n] (0 = none)
 */
export interface SensorSample {
  /** Unix epoch milliseconds. */
  time: number;
  power: number | null;
  hr: number | null;
}

const NO_POWER = 0xffff;
const BYTES = 7;

export function encodeSensors(samples: readonly SensorSample[]): {
  blob: Buffer;
  t0: number | null;
} {
  const n = samples.length;
  const t0 = samples[0]?.time ?? null;
  const blob = Buffer.alloc(n * BYTES);
  samples.forEach((s, i) => {
    blob.writeInt32LE(s.time - t0!, i * 4);
    blob.writeUInt16LE(clamp(s.power ?? NO_POWER, NO_POWER), n * 4 + i * 2);
    blob.writeUInt8(clamp(s.hr ?? 0, 0xff), n * 6 + i);
  });
  return { blob, t0 };
}

export function decodeSensors(blob: Uint8Array, t0: number | null): SensorSample[] {
  const buf = Buffer.from(blob.buffer, blob.byteOffset, blob.byteLength);
  const n = buf.length / BYTES;
  if (!Number.isInteger(n)) throw new Error(`Corrupt sensor blob (${buf.length} bytes)`);
  return Array.from({ length: n }, (_, i) => {
    const power = buf.readUInt16LE(n * 4 + i * 2);
    return {
      time: (t0 ?? 0) + buf.readInt32LE(i * 4),
      power: power === NO_POWER ? null : power,
      hr: buf.readUInt8(n * 6 + i) || null,
    };
  });
}

/** Normalized power is built from averages over this many seconds. */
const NP_WINDOW_S = 30;
/** A value holds until the next sample, unless that is later than this: then the ride was paused. */
const MAX_HOLD_S = 10;
/** Below this share of seconds with a value, a sensor was missing or dropped out. */
const MIN_COVERAGE = 0.5;

export interface SensorSummary {
  normalizedPowerW: number | null;
  avgHr: number | null;
}

/** Normalized power and average heart rate from `fromMs` to `toMs`, leaving out pauses. */
export function summarizeSensors(
  samples: readonly SensorSample[],
  fromMs: number,
  toMs: number
): SensorSummary {
  const part = samples.filter((s) => s.time >= fromMs && s.time <= toMs);
  const power: number[] = [];
  const hr: number[] = [];
  let seconds = 0;
  part.forEach((s, i) => {
    const gap = Math.round(((part[i + 1]?.time ?? s.time + 1000) - s.time) / 1000);
    const held = gap > MAX_HOLD_S ? 1 : gap;
    seconds += held;
    for (let k = 0; k < held; k++) {
      if (s.power !== null) power.push(s.power);
      if (s.hr !== null) hr.push(s.hr);
    }
  });
  const covered = (values: number[]) =>
    values.length > 0 && values.length >= seconds * MIN_COVERAGE;
  return {
    normalizedPowerW: covered(power) ? normalizedPower(power) : null,
    avgHr: covered(hr) ? Math.round(hr.reduce((a, b) => a + b, 0) / hr.length) : null,
  };
}

/** Fourth-power mean of the 30 s rolling average of watts per second. */
function normalizedPower(watts: readonly number[]): number | null {
  if (watts.length < NP_WINDOW_S) return null;
  let window = 0;
  let sum = 0;
  watts.forEach((w, i) => {
    window += w - (watts[i - NP_WINDOW_S] ?? 0);
    if (i >= NP_WINDOW_S - 1) sum += (window / NP_WINDOW_S) ** 4;
  });
  return Math.round((sum / (watts.length - NP_WINDOW_S + 1)) ** 0.25);
}

function clamp(v: number, max: number): number {
  return Math.max(0, Math.min(max, Math.round(v)));
}
