import { describe, expect, it } from 'vitest';
import {
  decodeSensors,
  encodeSensors,
  summarizeSensors,
  type SensorSample,
} from '../src/track/sensors.ts';

const T0 = Date.UTC(2025, 5, 1, 8);
const series = (n: number, at: (i: number) => Partial<SensorSample>): SensorSample[] =>
  Array.from({ length: n }, (_, i) => ({ time: T0 + i * 1000, power: null, hr: null, ...at(i) }));
const summary = (s: SensorSample[], fromS = 0, toS = 1e6) =>
  summarizeSensors(s, T0 + fromS * 1000, T0 + toS * 1000);

describe('sensor data', () => {
  it('survives encoding, including missing values and 0 W', () => {
    const samples = series(3, (i) => [{ power: 0, hr: 140 }, { power: 812 }, { hr: 141 }][i]!);
    const { blob, t0 } = encodeSensors(samples);
    expect(decodeSensors(blob, t0)).toEqual(samples);
    expect(decodeSensors(encodeSensors([]).blob, null)).toEqual([]);
  });

  it('only looks at the given part', () => {
    const s = series(600, (i) =>
      i >= 200 && i <= 400 ? { power: 300, hr: 170 } : { power: 100, hr: 120 }
    );
    expect(summary(s, 200, 400)).toEqual({ normalizedPowerW: 300, avgHr: 170 });
  });

  it('weights hard efforts more than the average does', () => {
    const s = series(600, (i) => ({ power: i < 300 ? 100 : 300 }));
    const np = summary(s).normalizedPowerW!;
    // Plain average 200 W; fourth-power mean of 100 and 300 W is 253 W.
    expect(np).toBeGreaterThan(245);
    expect(np).toBeLessThan(255);
  });

  it('bridges short gaps, leaves out pauses and dropped-out sensors', () => {
    const sparse = series(100, () => ({ power: 200, hr: 150 })).filter((_, i) => i % 4 === 0);
    expect(summary(sparse)).toEqual({ normalizedPowerW: 200, avgHr: 150 });
    const paused = series(700, (i) => ({ power: 200, hr: i < 50 ? 160 : 140 })).filter(
      (_, i) => i < 50 || i >= 650
    );
    expect(summary(paused)).toEqual({ normalizedPowerW: 200, avgHr: 150 });
    const dropout = series(100, (i) => ({ power: i < 40 ? 200 : null, hr: 150 }));
    expect(summary(dropout)).toEqual({ normalizedPowerW: null, avgHr: 150 });
    expect(summary(series(20, () => ({ power: 200 })))).toEqual({
      normalizedPowerW: null,
      avgHr: null,
    });
  });
});
