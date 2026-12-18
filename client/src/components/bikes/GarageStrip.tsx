import { useQuery } from '@tanstack/react-query';
import { Bike as BikeIcon } from 'lucide-react';
import { getBikes } from '../../api';
import { qk } from '../../queryKeys';
import { cx } from '../ui/cx';
import { CategoryDot } from './BikesView';

const km = (v: number | null) => (v == null ? '–' : `${Math.round(v).toLocaleString('en-GB')} km`);

/** Always-visible wear summary of the active bikes; clicking opens the Bikes tab. */
export default function GarageStrip({ onOpen }: { onOpen(): void }) {
  const { data: bikes } = useQuery({ queryKey: qk.bikes(), queryFn: getBikes });
  if (!bikes) return null;
  const active = bikes.filter((b) => !b.retired_at);
  if (active.length === 0) {
    return (
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full items-center gap-2 rounded-md border border-dashed border-line px-2.5 py-1.5 text-xs text-muted transition-colors hover:bg-raised hover:text-fg"
      >
        <BikeIcon aria-hidden className="size-3.5" />
        Add a bike to track wax &amp; chain wear
      </button>
    );
  }
  return (
    <div role="group" aria-label="Garage" className="space-y-0.5">
      {active.map((bike) => {
        const { wax, chain } = bike.status;
        const share = wax.share ?? 0;
        const tone = share >= 1 ? 'bg-danger' : share >= 0.8 ? 'bg-warn' : 'bg-signal';
        const due = bike.open_tasks.length;
        const label =
          `${bike.name}: wax ${wax.km == null ? 'no wax logged' : `${km(wax.km)} of ${km(wax.interval_km)}`}` +
          `, chain ${km(chain.km)}` +
          (due > 0 ? `, ${due} open reminder${due === 1 ? '' : 's'}` : '');
        return (
          <button
            key={bike.id}
            type="button"
            onClick={onOpen}
            aria-label={label}
            title={label}
            className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-xs transition-colors hover:bg-raised"
          >
            <CategoryDot category={bike.category} />
            <span className="min-w-0 flex-1 truncate font-medium text-fg">{bike.name}</span>
            {due > 0 && (
              <span className="tnum shrink-0 rounded-full bg-warn/20 px-1.5 text-2xs font-semibold text-warn">
                {due}
              </span>
            )}
            <span className="flex shrink-0 items-center gap-1.5">
              <span aria-hidden className="relative h-1 w-10 overflow-hidden rounded-full bg-line">
                <span
                  className={cx('absolute inset-y-0 left-0 rounded-full', tone)}
                  style={{ width: `${Math.min(share, 1) * 100}%` }}
                />
              </span>
              <span className="tnum w-14 text-right text-2xs text-muted">
                {wax.km == null ? 'no wax' : `${Math.round(wax.km)}/${Math.round(wax.interval_km)}`}
              </span>
            </span>
            <span className="tnum shrink-0 text-2xs text-faint">
              {chain.km == null ? 'chain –' : `chain ${Math.round(chain.km)} km`}
            </span>
          </button>
        );
      })}
    </div>
  );
}
