import { useQuery } from '@tanstack/react-query';
import { Route as RouteIcon, Star } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import type { Selection } from '../../App';
import { getRoutes, type BikeFilter } from '../../api';
import { qk } from '../../queryKeys';
import { usePersistentState } from '../../usePersistentState';
import { Select, SearchInput, Switch, ToggleChip } from '../ui/fields';
import { EmptyState, SkeletonRows } from '../ui/states';
import FavoriteList from './FavoriteList';
import { countFavorites, favoriteGroups, type FavoriteKind } from './favorites';
import { EMPTY_METRIC_FILTER, matchesMetrics, type MetricFilter } from './metricFilter';
import RouteDetail from './RouteDetail';
import { RouteRow } from './RouteRow';
import { SORT_LABELS, sortRoutes, type SortKey } from './routeSort';

const KINDS: Array<{ value: FavoriteKind; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'gravel', label: 'Gravel' },
  { value: 'road', label: 'Road' },
];

interface Props {
  bikeFilter: BikeFilter;
  /** Distance / elevation bounds from the sidebar's filter panel (matched on route averages). */
  metricFilter?: MetricFilter;
  selection: Selection;
  /** Shown above the list, e.g. that there are names to review. */
  hint?: ReactNode;
  onSelectRoute(routeId: string | null): void;
  onSelectRide(rideId: string | null, routeId?: string | null): void;
}

/**
 * Route list, or only the rated routes grouped by stars; a selected route opens as a detail view.
 * The list stays mounted (hidden) meanwhile, so search, sort and scroll position survive the
 * round trip.
 */
export default function RoutesTab({
  bikeFilter,
  metricFilter = EMPTY_METRIC_FILTER,
  selection,
  hint,
  onSelectRoute,
  onSelectRide,
}: Props) {
  const {
    data: routes,
    isLoading,
    isError,
  } = useQuery({
    queryKey: qk.routes(bikeFilter),
    queryFn: () => getRoutes(bikeFilter),
  });
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<SortKey>('last');
  const [repeatedOnly, setRepeatedOnly] = useState(false);
  const [favoritesOnly, setFavoritesOnly] = usePersistentState('favorites-only', false);
  const [kind, setKind] = useState<FavoriteKind>('all');

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = (routes ?? []).filter(
      (r) =>
        (!q || (r.name ?? '').toLowerCase().includes(q)) &&
        (!repeatedOnly || r.ride_count > 1) &&
        matchesMetrics(r.avg_distance_km, r.avg_elevation_gain_m, metricFilter)
    );
    return sortRoutes(filtered, sort);
  }, [routes, search, sort, repeatedOnly, metricFilter]);
  const favorites = useMemo(
    () =>
      favoriteGroups(
        (routes ?? []).filter((r) =>
          matchesMetrics(r.avg_distance_km, r.avg_elevation_gain_m, metricFilter)
        ),
        kind,
        search
      ),
    [routes, kind, search, metricFilter]
  );
  const shown = favoritesOnly ? favorites.length : visible.length;
  const maxCount = useMemo(() => Math.max(1, ...(routes ?? []).map((r) => r.ride_count)), [routes]);

  const detailId = selection.routeId;
  return (
    <>
      <div hidden={!!detailId} className="flex min-h-0 flex-1 flex-col">
        <div className="space-y-2 border-b border-line p-3">
          <SearchInput
            placeholder="Search routes…"
            aria-label="Search routes"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="-mx-1 flex items-center gap-1">
            <ToggleChip pressed={favoritesOnly} onClick={() => setFavoritesOnly((on) => !on)}>
              <Star aria-hidden className="size-3.5" />
              Favorites
              {routes && (
                <>
                  {' '}
                  <span className="tnum text-faint">{countFavorites(routes)}</span>
                </>
              )}
            </ToggleChip>
            {favoritesOnly && (
              <div role="group" aria-label="Filter favorites by surface" className="flex gap-1">
                {KINDS.map((k) => (
                  <ToggleChip
                    key={k.value}
                    pressed={kind === k.value}
                    onClick={() => setKind(k.value)}
                  >
                    {k.label}
                  </ToggleChip>
                ))}
              </div>
            )}
          </div>
          {!favoritesOnly && (
            <div className="flex items-center gap-3">
              <Select
                aria-label="Sort routes"
                value={sort}
                onChange={(e) => setSort(e.target.value as SortKey)}
                className="w-36"
              >
                {(Object.keys(SORT_LABELS) as SortKey[]).map((k) => (
                  <option key={k} value={k}>
                    {SORT_LABELS[k]}
                  </option>
                ))}
              </Select>
              <Switch
                label="Ridden more than once"
                checked={repeatedOnly}
                onChange={setRepeatedOnly}
                className="text-xs"
              />
            </div>
          )}
        </div>
        <div className="flex-1 overflow-y-auto p-1.5">
          {hint}
          {isLoading && <SkeletonRows />}
          {isError && (
            <EmptyState tone="danger">Could not load routes. Is the server running?</EmptyState>
          )}
          {routes && shown === 0 && (
            <EmptyState icon={favoritesOnly ? <Star /> : <RouteIcon />}>
              {routes.length === 0
                ? 'No routes yet. Routes appear once rides are imported or synced.'
                : favoritesOnly && countFavorites(routes) === 0
                  ? 'No favorites yet. Open a route and give it stars.'
                  : 'No routes match the search or filter.'}
            </EmptyState>
          )}
          {favoritesOnly ? (
            <FavoriteList
              groups={favorites}
              allRoutes={routes ?? []}
              maxCount={maxCount}
              selectedRideId={selection.rideId}
              onSelectRoute={onSelectRoute}
              onSelectRide={onSelectRide}
            />
          ) : (
            visible.map((route) => (
              <RouteRow
                key={route.id}
                route={route}
                maxCount={maxCount}
                onSelect={() => onSelectRoute(route.id)}
              />
            ))
          )}
        </div>
      </div>
      {detailId && (
        <RouteDetail
          key={detailId}
          routeId={detailId}
          summary={routes?.find((r) => r.id === detailId)}
          allRoutes={routes ?? []}
          selectedRideId={selection.rideId}
          onBack={() => onSelectRoute(null)}
          onSelectRoute={onSelectRoute}
          onSelectRide={(rideId) =>
            onSelectRide(selection.rideId === rideId ? null : rideId, detailId)
          }
        />
      )}
    </>
  );
}
