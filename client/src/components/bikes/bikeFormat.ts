/** Shared bits of the bike views. */
import type { BikeCategory } from '../../api';

/** Which rides count towards a bike, its colour and the default wax interval (server defaults). */
export const CATEGORY: Record<BikeCategory, { label: string; color: string; waxKm: number }> = {
  road: { label: 'Road rides', color: '#60a5fa', waxKm: 300 },
  gravel: { label: 'Gravel rides', color: '#f59e0b', waxKm: 200 },
  mtb: { label: 'MTB rides', color: '#4ade80', waxKm: 200 },
  indoor: { label: 'Indoor / Zwift rides', color: '#a78bfa', waxKm: 500 },
};

/** "2026-11-22T09:41" in local time, for datetime-local inputs. */
export function toLocalInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export const fromLocalInput = (v: string) => new Date(v).toISOString();
export const km = (v: number | null) =>
  v == null ? '–' : `${Math.round(v).toLocaleString('en-GB')} km`;
export const pct = (v: number) => `${Number(v.toFixed(2))} %`;

/** Meter colour for the share of the wax interval used up. */
export const waxTone = (share: number) =>
  share >= 1 ? 'bg-danger' : share >= 0.8 ? 'bg-warn' : 'bg-signal';
