import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bike, Pencil, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  deleteRide,
  errorMessage,
  getRides,
  getRoutes,
  updateRide,
  type BikeFilter,
  type Ride,
} from '../../api';
import { rideTitle, ridesFilter, type BikeType } from '../../domain';
import {
  formatDate,
  formatDuration,
  formatElevation,
  formatKm,
  formatSpeed,
  formatTime,
} from '../../format';
import { usePreviewHandlers } from '../../preview';
import { invalidateRideData, qk } from '../../queryKeys';
import { useToast } from '../Toast';
import { BikeChip, BikeDot, BikeSelect, RideCount, RouteName } from '../ui/badges';
import { useConfirm } from '../ui/Confirm';
import { cx } from '../ui/cx';
import { inputClass, SearchInput, ToggleChip } from '../ui/fields';
import { Menu } from '../ui/Menu';
import { Metrics } from '../ui/Metrics';
import { EmptyState, SkeletonRows } from '../ui/states';
import { EMPTY_METRIC_FILTER, matchesMetrics, type MetricFilter } from './metricFilter';

interface Props {
  bikeFilter: BikeFilter;
  /** Distance / elevation bounds from the sidebar's filter panel. */
  metricFilter?: MetricFilter;
  /** Indoor rides are a separate list, offered when there are any. */
  indoorCount?: number;
  selectedRideId: string | null;
  onSelectRide(rideId: string | null): void;
  onShowRoute(routeId: string): void;
}

export default function RidesTab({
  bikeFilter,
  metricFilter = EMPTY_METRIC_FILTER,
  indoorCount = 0,
  selectedRideId,
  onSelectRide,
  onShowRoute,
}: Props) {
  const [indoor, setIndoor] = useState(false);
  const filter = ridesFilter(bikeFilter, indoor);
  const {
    data: rides,
    isLoading,
    isError,
  } = useQuery({ queryKey: qk.rides(filter), queryFn: () => getRides(filter) });
  // Shares the cache with the Routes tab; used to show how often a ride's route was ridden.
  const { data: routes } = useQuery({ queryKey: qk.routes(null), queryFn: () => getRoutes(null) });
  const routeCounts = useMemo(
    () => new Map((routes ?? []).map((r) => [r.id, r.ride_count])),
    [routes]
  );
  const maxCount = useMemo(() => Math.max(1, ...(routes ?? []).map((r) => r.ride_count)), [routes]);

  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (rides ?? []).filter(
      (r) =>
        (!q ||
          (r.title ?? '').toLowerCase().includes(q) ||
          (r.route_name ?? '').toLowerCase().includes(q)) &&
        matchesMetrics(r.distance_km, r.elevation_gain_m, metricFilter)
    );
  }, [rides, search, metricFilter]);

  const refs = useRef<Record<string, HTMLDivElement | null>>({});
  useEffect(() => {
    if (selectedRideId)
      refs.current[selectedRideId]?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [selectedRideId]);

  return (
    <>
      <div className="space-y-2 border-b border-line p-3">
        <SearchInput
          placeholder="Search rides or routes…"
          aria-label="Search rides or routes"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="-ml-1 flex items-center gap-1 empty:hidden">
          {indoorCount > 0 && (
            <>
              <ToggleChip pressed={!indoor} onClick={() => setIndoor(false)}>
                Outdoor
              </ToggleChip>
              <ToggleChip pressed={indoor} onClick={() => setIndoor(true)}>
                <BikeDot type="indoor" />
                Indoor <span className="tnum text-faint">{indoorCount}</span>
              </ToggleChip>
            </>
          )}
          {rides && filtered.length !== rides.length && (
            <span className="tnum ml-auto text-xs text-faint">
              {filtered.length} of {rides.length}
            </span>
          )}
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-1.5">
        {isLoading && <SkeletonRows />}
        {isError && (
          <EmptyState tone="danger">Could not load rides. Is the server running?</EmptyState>
        )}
        {rides && filtered.length === 0 && (
          <EmptyState icon={<Bike />}>
            {rides.length === 0
              ? 'No rides yet. Import GPX or FIT files, or connect Garmin or Hammerhead under Sources.'
              : 'No rides match the filters.'}
          </EmptyState>
        )}
        {filtered.map((ride) => (
          <div key={ride.id} ref={(el) => void (refs.current[ride.id] = el)}>
            <RideCard
              ride={ride}
              routeCount={ride.route_id ? (routeCounts.get(ride.route_id) ?? 1) : 0}
              maxCount={maxCount}
              selected={selectedRideId === ride.id}
              onSelect={() => onSelectRide(selectedRideId === ride.id ? null : ride.id)}
              onShowRoute={onShowRoute}
              onDeleted={() => selectedRideId === ride.id && onSelectRide(null)}
            />
          </div>
        ))}
      </div>
    </>
  );
}

function RideCard({
  ride,
  routeCount,
  maxCount,
  selected,
  onSelect,
  onShowRoute,
  onDeleted,
}: {
  ride: Ride;
  routeCount: number;
  maxCount: number;
  selected: boolean;
  onSelect(): void;
  onShowRoute(routeId: string): void;
  onDeleted(): void;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(ride.title ?? '');
  const indoor = ride.indoor === 1;
  const preview = usePreviewHandlers(indoor ? null : { kind: 'ride', id: ride.id });

  const update = useMutation({
    mutationFn: (patch: { title?: string; bike_type?: BikeType | null }) =>
      updateRide(ride.id, patch),
    onSuccess: () => invalidateRideData(queryClient),
    onError: (e) => toast.show(errorMessage(e), 'error'),
  });
  const remove = useMutation({
    mutationFn: () => deleteRide(ride.id),
    onSuccess: () => {
      onDeleted();
      toast.show('Ride deleted', 'success');
      return invalidateRideData(queryClient);
    },
    onError: (e) => toast.show(errorMessage(e), 'error'),
  });

  const saveTitle = () => {
    const t = title.trim();
    if (t && t !== ride.title) update.mutate({ title: t });
    setEditing(false);
  };

  const askDelete = async () => {
    const ok = await confirm({
      title: `Delete "${ride.title ?? 'this ride'}"?`,
      message: indoor
        ? 'It is removed from the rides list.'
        : 'It is removed from the map and from its route.',
      confirmLabel: 'Delete ride',
      danger: true,
    });
    if (ok) remove.mutate();
  };

  return (
    // The whole card selects the ride on click; the title button makes it keyboard reachable.
    <div
      {...preview}
      onClick={editing ? undefined : onSelect}
      className={cx(
        'group relative cursor-pointer rounded-md py-2.5 pr-1.5 pl-3 transition-colors',
        selected ? 'bg-active' : 'hover:bg-raised'
      )}
    >
      {selected && (
        <span aria-hidden className="absolute top-2 bottom-2 left-0 w-0.5 rounded-full bg-signal" />
      )}
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          {editing ? (
            <input
              autoFocus
              value={title}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') saveTitle();
                if (e.key === 'Escape') setEditing(false);
              }}
              onBlur={() => setEditing(false)}
              className={cx(inputClass, 'h-7 w-full')}
              aria-label="Ride title"
            />
          ) : (
            <button
              type="button"
              aria-pressed={selected}
              className="block w-full truncate text-left text-sm font-medium text-fg"
            >
              {rideTitle(ride)}
            </button>
          )}
          <div className="tnum text-xs text-faint">
            {formatDate(ride.date ?? ride.start_time, { weekday: true })}{' '}
            {formatTime(ride.start_time)}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
          {indoor ? (
            <BikeChip type="indoor" />
          ) : (
            <BikeSelect value={ride.bike_type} onChange={(v) => update.mutate({ bike_type: v })} />
          )}
          <Menu
            label="Ride actions"
            className="opacity-60 group-hover:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100"
            items={[
              {
                label: 'Rename',
                icon: <Pencil />,
                onSelect: () => {
                  setTitle(ride.title ?? '');
                  setEditing(true);
                },
              },
              { label: 'Delete', icon: <Trash2 />, danger: true, onSelect: () => void askDelete() },
            ]}
          />
        </div>
      </div>
      {ride.planned_route_name && (
        <div className="truncate text-xs text-signal/80">Planned: {ride.planned_route_name}</div>
      )}
      <div className="mt-1 flex items-center gap-3 pr-1.5">
        <Metrics
          className="shrink-0"
          items={[
            formatKm(ride.distance_km),
            indoor ? false : formatElevation(ride.elevation_gain_m),
            formatDuration(ride.moving_time_s ?? ride.duration_s),
            indoor ? formatSpeed(ride.distance_km, ride.duration_s) : false,
          ]}
        />
        {ride.route_id && routeCount > 1 && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onShowRoute(ride.route_id!);
            }}
            className="-my-0.5 ml-auto flex min-w-0 items-center gap-1.5 rounded-sm px-1 py-0.5 text-xs text-muted hover:bg-panel hover:text-fg"
            title={`Part of route "${ride.route_name}" (ridden ${routeCount}×)`}
          >
            <RouteName
              name={ride.route_name ?? 'route'}
              stars={ride.route_stars}
              surface={ride.route_surface}
              className="min-w-0"
            />
            <RideCount count={routeCount} max={maxCount} />
          </button>
        )}
      </div>
    </div>
  );
}
