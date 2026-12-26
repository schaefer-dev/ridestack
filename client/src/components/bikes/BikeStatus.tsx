import type { Bike, BikeCategory } from '../../api';
import { formatRelative } from '../../format';
import { cx } from '../ui/cx';
import { Figure } from '../ui/Metrics';
import { CATEGORY, km, pct, waxTone } from './bikeFormat';

export function CategoryDot({ category }: { category: BikeCategory }) {
  return (
    <span
      aria-hidden
      className="inline-block size-2 shrink-0 rounded-full"
      style={{ backgroundColor: CATEGORY[category].color }}
    />
  );
}

/** Wax and chain wear of a bike with its open reminders. */
export function BikeStatus({ bike }: { bike: Bike }) {
  const { wax, chain } = bike.status;
  const share = wax.share ?? 0;
  return (
    <>
      <div className="mt-3">
        <div className="flex items-baseline justify-between gap-2 text-xs">
          <span className="shrink-0 text-muted">Wax</span>
          <span className="tnum min-w-0 text-right text-muted">
            {wax.km == null ? (
              'no wax logged yet'
            ) : (
              <>
                <span className="font-semibold text-fg">{km(wax.km)}</span> of {km(wax.interval_km)}{' '}
                · waxed {formatRelative(wax.since)}
              </>
            )}
          </span>
        </div>
        <div
          role="meter"
          aria-label={`Wax used on ${bike.name}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(share * 100)}
          className="mt-1 h-1.5 overflow-hidden rounded-full bg-line"
        >
          <div
            className={cx('h-full', waxTone(share))}
            style={{ width: `${Math.min(share, 1) * 100}%` }}
          />
        </div>
      </div>

      <dl className="mt-3 grid grid-cols-3 gap-2">
        <Figure label="Chain" value={km(chain.km)} />
        <Figure
          label="Last reading"
          value={chain.last_reading ? pct(chain.last_reading.value_pct) : '–'}
        />
        <Figure
          label="Est. left"
          value={chain.remaining_km_estimate == null ? '–' : `≈ ${km(chain.remaining_km_estimate)}`}
        />
      </dl>

      {bike.open_tasks.length > 0 && (
        <ul className="mt-3 space-y-1">
          {bike.open_tasks.map((t) => (
            <li key={t.id} className="flex items-center gap-2 text-sm text-warn">
              <span aria-hidden className="size-1.5 rounded-full bg-warn" />
              <span className="min-w-0">{t.title.replace(` – ${bike.name}`, '')}</span>
            </li>
          ))}
        </ul>
      )}
      {bike.unassigned_rides > 0 && (
        <p className="mt-2 text-xs text-faint">
          {bike.unassigned_rides} ride{bike.unassigned_rides === 1 ? '' : 's'} without a bike type
          since the last wax {bike.unassigned_rides === 1 ? 'is' : 'are'} not counted.
        </p>
      )}
    </>
  );
}
