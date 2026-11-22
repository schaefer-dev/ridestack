/** Shared bits of the bikes dialog. */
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
