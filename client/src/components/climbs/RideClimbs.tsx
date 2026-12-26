import { Mountain } from 'lucide-react';
import type { RideClimb } from '../../api';
import { formatClock, formatKm } from '../../format';
import { cx } from '../ui/cx';
import { climbGrade, climbName } from './climbFormat';

/** The climbs of a ride with its time on each and how that compares to the other times. */
export function RideClimbs({
  climbs,
  onOpen,
  large = false,
}: {
  climbs: RideClimb[];
  /** Opens a climb; without it the rows are plain text. */
  onOpen?(climbId: number): void;
  large?: boolean;
}) {
  if (climbs.length === 0) return null;
  return (
    <section aria-label="Climbs of this ride">
      <h3 className={cx('flex items-center gap-1.5 text-muted', large ? 'text-sm' : 'text-xs')}>
        <Mountain aria-hidden className="size-3.5" />
        {climbs.length === 1 ? '1 climb' : `${climbs.length} climbs`}
      </h3>
      <ul className={cx('mt-1', large ? 'text-sm' : 'max-h-36 overflow-y-auto text-xs')}>
        {climbs.map((c) => {
          const row = (
            <>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-fg">{climbName(c)}</span>
                <span className="tnum block text-2xs text-faint">
                  {formatKm(c.length_m / 1000)} at {climbGrade(c)}
                </span>
              </span>
              <span className="tnum shrink-0 text-right">
                <span className="block font-semibold text-fg">{formatClock(c.duration_s)}</span>
                <span
                  className={cx('block text-2xs', c.place === 1 ? 'text-heat-3' : 'text-faint')}
                >
                  {c.place === 1 ? `best of ${c.timed}` : `${c.place}. of ${c.timed}`}
                </span>
              </span>
            </>
          );
          const className = cx('flex w-full items-center gap-3 text-left', large ? 'py-2' : 'py-1');
          return (
            <li key={`${c.id}:${c.from_m}`}>
              {onOpen ? (
                <button
                  type="button"
                  onClick={() => onOpen(c.id)}
                  className={cx(className, '-mx-1.5 rounded-sm px-1.5 hover:bg-raised')}
                >
                  {row}
                </button>
              ) : (
                <div className={className}>{row}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
