import { useQuery } from '@tanstack/react-query';
import { CalendarDays, ChevronLeft } from 'lucide-react';
import { useMemo } from 'react';
import { getYears, type BikeFilter, type YearSummary } from '../../api';
import { rideTitle } from '../../domain';
import { formatDate, formatKm } from '../../format';
import { qk } from '../../queryKeys';
import { Button } from '../ui/Button';
import { ToggleChip } from '../ui/fields';
import { Figure } from '../ui/Metrics';
import { EmptyState, SkeletonRows } from '../ui/states';
import { monthLabel, monthRange } from './discovery';

const number = (v: number) => Math.round(v).toLocaleString('en-GB');

/**
 * A year of riding: totals, kilometres per month and the roads that were new. The month slider
 * drives the map, which shows the roads known by then.
 */
export default function YearsTab({
  bikeFilter,
  until,
  onUntilChange,
  onBack,
  onSelectRide,
}: {
  bikeFilter: BikeFilter;
  /** Month shown on the map (year · 12 + month); null = the latest. */
  until: number | null;
  onUntilChange(month: number): void;
  onBack(): void;
  onSelectRide(rideId: string): void;
}) {
  const { data, isLoading, isError } = useQuery({
    queryKey: qk.years(bikeFilter),
    queryFn: () => getYears(bikeFilter),
  });
  const range = useMemo(() => (data ? monthRange(data.years) : null), [data]);
  const month = range && Math.min(range[1], Math.max(range[0], until ?? range[1]));
  const shownYear = month === null ? null : Math.floor(month / 12);
  const year = data?.years.find((y) => y.year === shownYear) ?? null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="space-y-2.5 border-b border-line p-3">
        <Button
          variant="ghost"
          size="sm"
          onClick={onBack}
          icon={<ChevronLeft aria-hidden className="size-4" />}
          className="-my-1 -ml-1"
        >
          Routes
        </Button>
        {data && (
          <div role="group" aria-label="Year" className="flex flex-wrap gap-1">
            {data.years.map((y) => (
              <ToggleChip
                key={y.year}
                pressed={y.year === shownYear}
                onClick={() => onUntilChange(y.year * 12 + 11)}
              >
                {y.year}
              </ToggleChip>
            ))}
          </div>
        )}
      </div>
      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        {isLoading && <SkeletonRows rows={4} />}
        {isError && <EmptyState tone="danger">Could not load the years.</EmptyState>}
        {data?.years.length === 0 && (
          <EmptyState icon={<CalendarDays />}>No outdoor rides yet.</EmptyState>
        )}
        {range && month !== null && (
          <section aria-label="Discovery">
            <h3 className="text-sm font-medium text-fg">
              Roads known by <span className="tnum">{monthLabel(month)}</span>
            </h3>
            <input
              type="range"
              aria-label="Month on the map"
              aria-valuetext={monthLabel(month)}
              min={range[0]}
              max={range[1]}
              value={month}
              onChange={(e) => onUntilChange(Number(e.target.value))}
              className="mt-2 h-1 w-full cursor-pointer"
            />
            <div className="tnum mt-1 flex justify-between text-2xs text-faint">
              <span>{monthLabel(range[0])}</span>
              <span>{monthLabel(range[1])}</span>
            </div>
          </section>
        )}
        {year && <YearReview year={year} onSelectRide={onSelectRide} />}
        {!year && shownYear !== null && (
          <p className="text-sm text-muted">No rides in {shownYear}.</p>
        )}
      </div>
    </div>
  );
}

function YearReview({
  year,
  onSelectRide,
}: {
  year: YearSummary;
  onSelectRide(rideId: string): void;
}) {
  return (
    <>
      <section aria-label={`Year ${year.year}`} className="space-y-3">
        <h2 className="tnum text-2xl font-semibold tracking-tight">{year.year}</h2>
        <dl className="grid grid-cols-4 gap-2">
          <Figure label="Distance" value={`${number(year.km)} km`} />
          <Figure label="Climb" value={`${number(year.climbed_m)} m`} />
          <Figure label="Rides" value={String(year.rides)} />
          <Figure label="New roads" value={`${number(year.new_km)} km`} />
        </dl>
      </section>
      <MonthChart year={year} />
      <button
        type="button"
        onClick={() => onSelectRide(year.longest.id)}
        className="w-full rounded-md border border-line bg-raised/40 px-3 py-2.5 text-left transition-colors hover:bg-raised"
      >
        <span className="block text-xs text-muted">Longest ride</span>
        <span className="mt-0.5 flex items-baseline gap-3 text-sm">
          <span className="min-w-0 flex-1 truncate font-medium text-fg">
            {rideTitle(year.longest)}
          </span>
          <span className="tnum shrink-0 text-xs text-muted">{formatDate(year.longest.date)}</span>
          <span className="tnum shrink-0 font-semibold text-fg">
            {formatKm(year.longest.km, 0)}
          </span>
        </span>
      </button>
    </>
  );
}

/** Kilometres per month, the part on new roads in colour. */
function MonthChart({ year }: { year: YearSummary }) {
  const max = Math.max(1, ...year.months.map((m) => m.km));
  return (
    <figure>
      <figcaption className="flex items-center gap-3 text-xs text-muted">
        <span className="flex-1">Kilometres per month</span>
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="size-2 rounded-full bg-signal" />
          on new roads
        </span>
      </figcaption>
      <ol className="mt-3 flex h-32 items-stretch gap-1">
        {year.months.map((m, i) => {
          // Rides are measured by the device and new roads by the line, so cap the share.
          const fresh = m.km > 0 ? Math.min(1, m.new_km / m.km) : 0;
          const label = `${monthLabel(year.year * 12 + i)}: ${number(m.km)} km, ${number(Math.min(m.new_km, m.km))} km on new roads`;
          return (
            <li key={i} title={label} className="flex min-w-0 flex-1 flex-col items-center">
              <span className="sr-only">{label}</span>
              <span aria-hidden className="tnum h-4 text-2xs text-faint">
                {m.km > 0 ? Math.round(m.km) : ''}
              </span>
              <span aria-hidden className="flex w-full flex-1 flex-col justify-end">
                <span
                  className="flex w-full flex-col overflow-hidden rounded-t-sm bg-line-strong"
                  style={{ height: `${(m.km / max) * 100}%` }}
                >
                  <span className="bg-signal" style={{ height: `${fresh * 100}%` }} />
                </span>
              </span>
              <span aria-hidden className="mt-1 text-2xs text-faint">
                {monthLabel(i).charAt(0)}
              </span>
            </li>
          );
        })}
      </ol>
    </figure>
  );
}
