import type { Idea, Ride, RouteSummary } from '../api';
import { ideaNote } from '../components/ideas/useIdeas';
import { favoriteGroups, type FavoriteKind } from '../components/sidebar/favorites';
import {
  EMPTY_METRIC_FILTER,
  matchesMetrics,
  type MetricFilter,
} from '../components/sidebar/metricFilter';
import { sortRoutes, type SortKey } from '../components/sidebar/routeSort';
import type { PreviewTarget } from '../preview';

/**
 * One thing in a mobile list or the swipe deck. A favourite ridden only once opens as that ride
 * (like on desktop); everything else opens its route or ride page.
 */
export type Entry =
  | { kind: 'route'; key: string; route: RouteSummary; note?: string }
  | { kind: 'single'; key: string; route: RouteSummary; rideId: string }
  | { kind: 'ride'; key: string; ride: Ride };

export type MobileTab = 'ideas' | 'routes' | 'rides' | 'bikes';

export interface ListFilters {
  search: string;
  /** Routes: only rated ones, grouped by stars. */
  favoritesOnly: boolean;
  favoriteKind: FavoriteKind;
  routeSort: SortKey;
  /** Distance / elevation bounds (routes: averages). */
  metrics: MetricFilter;
  /** Rides: indoor instead of outdoor rides. */
  indoor: boolean;
}

export const DEFAULT_FILTERS: ListFilters = {
  search: '',
  favoritesOnly: true,
  favoriteKind: 'all',
  routeSort: 'last',
  metrics: EMPTY_METRIC_FILTER,
  indoor: false,
};

const withinMetrics = (routes: readonly RouteSummary[], f: ListFilters) =>
  routes.filter((r) => matchesMetrics(r.avg_distance_km, r.avg_elevation_gain_m, f.metrics));

function routeEntry(route: RouteSummary): Entry {
  return route.ride_count <= 1 && route.reference_ride_id
    ? { kind: 'single', key: route.id, route, rideId: route.reference_ride_id }
    : { kind: 'route', key: route.id, route };
}

/** Favourites grouped by stars (most first), as entries. */
export function favoriteEntryGroups(
  routes: readonly RouteSummary[],
  filters: ListFilters
): Array<{ stars: number; entries: Entry[] }> {
  return favoriteGroups(withinMetrics(routes, filters), filters.favoriteKind, filters.search).map(
    (g) => ({
      stars: g.stars,
      entries: g.routes.map(routeEntry),
    })
  );
}

export function routeEntries(routes: readonly RouteSummary[], filters: ListFilters): Entry[] {
  const q = filters.search.trim().toLowerCase();
  const matching = withinMetrics(routes, filters).filter(
    (r) => !q || [r.name, r.planned_route_name].some((s) => (s ?? '').toLowerCase().includes(q))
  );
  return sortRoutes(matching, filters.routeSort).map((route) => ({
    kind: 'route',
    key: route.id,
    route,
  }));
}

/** Rides newest first; the search matches the ride title and its route name. */
export function rideEntries(rides: readonly Ride[], filters: ListFilters): Entry[] {
  const q = filters.search.trim().toLowerCase();
  const when = (r: Ride) => r.start_time ?? r.date ?? '';
  return rides
    .filter(
      (r) =>
        (!q || [r.title, r.route_name].some((s) => (s ?? '').toLowerCase().includes(q))) &&
        matchesMetrics(r.distance_km, r.elevation_gain_m, filters.metrics)
    )
    .sort((a, b) => when(b).localeCompare(when(a)))
    .map((ride) => ({ kind: 'ride', key: ride.id, ride }));
}

export function ideaEntries(ideas: readonly Idea[] | undefined): Entry[] {
  return (ideas ?? []).map((idea) => ({
    kind: 'route',
    key: idea.route.id,
    route: idea.route,
    note: ideaNote(idea),
  }));
}

/** The entries of a tab in list order (the deck uses the same order). */
export function tabEntries(
  tab: MobileTab,
  routes: readonly RouteSummary[] | undefined,
  rides: readonly Ride[] | undefined,
  filters: ListFilters
): Entry[] {
  if (tab === 'rides') return rideEntries(rides ?? [], filters);
  if (tab === 'bikes' || tab === 'ideas') return [];
  if (!filters.favoritesOnly) return routeEntries(routes ?? [], filters);
  return favoriteEntryGroups(routes ?? [], filters).flatMap((g) => g.entries);
}

/** The line an entry draws on the map; indoor rides have no track to preview. */
export function entryPreview(entry: Entry): PreviewTarget | null {
  if (entry.kind === 'route') return { kind: 'route', id: entry.route.id };
  if (entry.kind === 'single') return { kind: 'ride', id: entry.rideId };
  if (entry.ride.indoor === 1) return null;
  return { kind: 'ride', id: entry.ride.id };
}
