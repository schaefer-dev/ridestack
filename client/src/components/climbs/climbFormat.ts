import { formatKm } from '../../format';

interface ClimbShape {
  name: string | null;
  length_m: number;
  gain_m: number;
}

export function climbName(climb: ClimbShape): string {
  return climb.name ?? `Climb of ${formatKm(climb.length_m / 1000)}`;
}

/** Average gradient: "5.4%". */
export function climbGrade(climb: ClimbShape): string {
  return `${((climb.gain_m / climb.length_m) * 100).toFixed(1)}%`;
}
