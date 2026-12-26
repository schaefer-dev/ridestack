import type { DiscoveryPoint, HeatPoint, YearSummary } from '../../api';

const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');

/** 2025 · 12 + 5 → "Jun 2025". */
export function monthLabel(month: number): string {
  return `${MONTHS[month % 12]} ${Math.floor(month / 12)}`;
}

/** Weights at the two ends of the heat ramp. */
const KNOWN = 1;
const NEW = 60;

/** The roads known by the end of a month, with the ones new in that year standing out. */
export function discoveredUntil(points: readonly DiscoveryPoint[], until: number): HeatPoint[] {
  const yearStart = until - (until % 12);
  const out: HeatPoint[] = [];
  for (const [lat, lng, month] of points)
    if (month <= until) out.push([lat, lng, month >= yearStart ? NEW : KNOWN]);
  return out;
}

/** First and last month with rides (`years` newest first); null without any. */
export function monthRange(years: readonly YearSummary[]): [number, number] | null {
  const months = years.flatMap((y) =>
    y.months.flatMap((m, i) => (m.km > 0 ? [y.year * 12 + i] : []))
  );
  return months.length > 0 ? [Math.min(...months), Math.max(...months)] : null;
}
