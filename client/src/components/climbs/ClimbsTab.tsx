import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, Mountain, Pencil } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  errorMessage,
  getClimb,
  getClimbs,
  renameClimb,
  type BikeFilter,
  type ClimbDetail,
  type ClimbSummary,
} from '../../api';
import { rideTitle } from '../../domain';
import {
  formatClock,
  formatDate,
  formatElevation,
  formatHeartRate,
  formatKm,
  formatPower,
  formatRelative,
  formatSpeed,
} from '../../format';
import { usePreviewHandlers } from '../../preview';
import { qk } from '../../queryKeys';
import { useToast } from '../Toast';
import { BikeDot, RideCount } from '../ui/badges';
import { Button } from '../ui/Button';
import { cx } from '../ui/cx';
import { inputClass, SearchInput, Select } from '../ui/fields';
import { Figure, Metrics } from '../ui/Metrics';
import { EmptyState, SkeletonRows } from '../ui/states';
import { climbGrade, climbName } from './climbFormat';

const SORTS = {
  rides: { label: 'Most ridden', by: (c: ClimbSummary) => c.ride_count },
  gain: { label: 'Most elevation', by: (c: ClimbSummary) => c.gain_m },
  grade: { label: 'Steepest', by: (c: ClimbSummary) => c.gain_m / c.length_m },
  length: { label: 'Longest', by: (c: ClimbSummary) => c.length_m },
} as const;
type ClimbSort = keyof typeof SORTS;

/** Climbs found in the rides; a selected one shows every time up it, across all routes. */
export default function ClimbsTab({
  bikeFilter,
  climbId,
  selectedRideId,
  onBack,
  onSelectClimb,
  onSelectRide,
}: {
  bikeFilter: BikeFilter;
  climbId: number | null;
  selectedRideId: string | null;
  onBack(): void;
  onSelectClimb(climbId: number | null): void;
  onSelectRide(rideId: string | null): void;
}) {
  const {
    data: climbs,
    isLoading,
    isError,
  } = useQuery({ queryKey: qk.climbs(bikeFilter), queryFn: () => getClimbs(bikeFilter) });
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<ClimbSort>('rides');
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (climbs ?? [])
      .filter((c) => !q || (c.name ?? '').toLowerCase().includes(q))
      .sort((a, b) => SORTS[sort].by(b) - SORTS[sort].by(a));
  }, [climbs, search, sort]);
  const maxCount = Math.max(1, ...(climbs ?? []).map((c) => c.ride_count));

  return (
    <>
      <div hidden={climbId !== null} className="flex min-h-0 flex-1 flex-col">
        <div className="space-y-2.5 border-b border-line p-3">
          <BackButton label="Routes" onClick={onBack} />
          <div className="flex gap-2">
            <SearchInput
              placeholder="Search climbs…"
              aria-label="Search climbs"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="min-w-0 flex-1"
            />
            <Select
              aria-label="Sort climbs"
              value={sort}
              onChange={(e) => setSort(e.target.value as ClimbSort)}
              className="w-36"
            >
              {(Object.keys(SORTS) as ClimbSort[]).map((k) => (
                <option key={k} value={k}>
                  {SORTS[k].label}
                </option>
              ))}
            </Select>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-1.5">
          {isLoading && <SkeletonRows />}
          {isError && <EmptyState tone="danger">Could not load climbs.</EmptyState>}
          {climbs && visible.length === 0 && (
            <EmptyState icon={<Mountain />}>
              {climbs.length === 0
                ? 'No climbs yet. They appear once you have ridden one twice.'
                : 'No climbs match the search.'}
            </EmptyState>
          )}
          {visible.map((c) => (
            <ClimbRow
              key={c.id}
              climb={c}
              maxCount={maxCount}
              onSelect={() => onSelectClimb(c.id)}
            />
          ))}
        </div>
      </div>
      {climbId !== null && (
        <ClimbDetailView
          key={climbId}
          climbId={climbId}
          selectedRideId={selectedRideId}
          onBack={() => onSelectClimb(null)}
          onSelectRide={onSelectRide}
        />
      )}
    </>
  );
}

function BackButton({ label, onClick }: { label: string; onClick(): void }) {
  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={onClick}
      icon={<ChevronLeft aria-hidden className="size-4" />}
      className="-my-1 -ml-1"
    >
      {label}
    </Button>
  );
}

function ClimbRow({
  climb,
  maxCount,
  onSelect,
}: {
  climb: ClimbSummary;
  maxCount: number;
  onSelect(): void;
}) {
  const preview = usePreviewHandlers({ kind: 'climb', id: String(climb.id) });
  return (
    <button
      {...preview}
      onClick={onSelect}
      className="w-full rounded-md px-3 py-2.5 text-left transition-colors hover:bg-raised"
    >
      <span className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-fg">
          {climbName(climb)}
        </span>
        <RideCount count={climb.ride_count} max={maxCount} />
      </span>
      <Metrics
        className="mt-1"
        items={[
          formatKm(climb.length_m / 1000),
          formatElevation(climb.gain_m),
          climbGrade(climb),
          climb.best_s !== null && `best ${formatClock(climb.best_s)}`,
        ]}
      />
    </button>
  );
}

function ClimbDetailView({
  climbId,
  selectedRideId,
  onBack,
  onSelectRide,
}: {
  climbId: number;
  selectedRideId: string | null;
  onBack(): void;
  onSelectRide(rideId: string | null): void;
}) {
  const {
    data: climb,
    isLoading,
    isError,
  } = useQuery({ queryKey: qk.climb(climbId), queryFn: () => getClimb(climbId) });
  const best = climb?.efforts[0]?.duration_s ?? null;
  return (
    <section aria-label="Climb details" className="animate-slide-in flex min-h-0 flex-1 flex-col">
      <div className="space-y-3 border-b border-line p-3 pb-4">
        <BackButton label="Climbs" onClick={onBack} />
        {climb && (
          <>
            <ClimbTitle climb={climb} />
            <dl className="grid grid-cols-4 gap-2">
              <Figure label="Length" value={formatKm(climb.length_m / 1000)} />
              <Figure label="Climb" value={formatElevation(climb.gain_m)} />
              <Figure label="Gradient" value={climbGrade(climb)} />
              <Figure label="Best" value={formatClock(climb.best_s)} />
            </dl>
          </>
        )}
      </div>
      <div className="flex px-4 pt-3 pb-1 text-xs text-faint">
        <span className="flex-1">Times, fastest first</span>
        {climb && <span>last {formatRelative(climb.last_ridden)}</span>}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
        {isLoading && <SkeletonRows rows={4} />}
        {isError && <EmptyState tone="danger">This climb could not be loaded.</EmptyState>}
        <ol className="space-y-px">
          {climb?.efforts.map((e, i) => {
            const selected = e.ride_id === selectedRideId;
            return (
              <li key={`${e.ride_id}:${e.from_m}`}>
                <button
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onSelectRide(selected ? null : e.ride_id)}
                  className={cx(
                    'tnum flex w-full items-center gap-3 rounded-md px-3 py-1.5 text-left text-xs transition-colors',
                    selected ? 'bg-active' : 'hover:bg-raised'
                  )}
                >
                  <span className="w-5 shrink-0 text-right text-faint">{i + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2 text-fg">
                      <BikeDot type={e.bike_type} />
                      {formatDate(e.date)}
                    </span>
                    <span className="block truncate text-faint">{rideTitle(e)}</span>
                  </span>
                  {(e.normalized_power_w !== null || e.avg_hr !== null) && (
                    <span className="shrink-0 text-right">
                      <span className="block text-sm text-fg">
                        <span className="text-2xs text-faint">NP</span>{' '}
                        {formatPower(e.normalized_power_w)}
                      </span>
                      <span className="block text-faint">
                        <span className="text-2xs">avg</span> {formatHeartRate(e.avg_hr)}
                      </span>
                    </span>
                  )}
                  <span className="w-16 shrink-0 text-right">
                    <span
                      className={cx(
                        'block text-sm font-semibold',
                        i === 0 && best !== null ? 'text-heat-3' : 'text-fg'
                      )}
                    >
                      {formatClock(e.duration_s)}
                    </span>
                    <span className="block text-faint">
                      {formatSpeed(climb.length_m / 1000, e.duration_s) || 'no times'}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}

function ClimbTitle({ climb }: { climb: ClimbDetail }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState<string | null>(null);
  const rename = useMutation({
    mutationFn: (n: string) => renameClimb(climb.id, n),
    onSuccess: (updated) => {
      setName(null);
      queryClient.setQueryData(qk.climb(climb.id), updated);
      void queryClient.invalidateQueries({ queryKey: ['ride'] });
      return queryClient.invalidateQueries({ queryKey: ['climbs'] });
    },
    onError: (e) => toast.show(errorMessage(e), 'error'),
  });
  if (name === null)
    return (
      <div className="flex items-start gap-2">
        <h2 className="min-w-0 flex-1 text-xl font-semibold tracking-tight">{climbName(climb)}</h2>
        <Button
          size="sm"
          icon={<Pencil aria-hidden className="size-3.5" />}
          onClick={() => setName(climb.name ?? '')}
        >
          Rename
        </Button>
      </div>
    );
  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) rename.mutate(name.trim());
      }}
    >
      <input
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && setName(null)}
        className={cx(inputClass, 'min-w-0 flex-1')}
        aria-label="Climb name"
      />
      <Button type="submit" variant="primary" size="sm" className="h-8">
        Save
      </Button>
    </form>
  );
}
