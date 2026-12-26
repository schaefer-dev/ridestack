import type { QueryClient } from '@tanstack/react-query';
import type { BikeFilter, IdeaParams } from './api';

/** All React Query keys in one place, so invalidation can't miss one. */
export const qk = {
  rides: (bike: BikeFilter) => ['rides', bike] as const,
  ride: (id: string | null) => ['ride', id] as const,
  rideLine: (id: string | null) => ['rideLine', id] as const,
  deviation: (id: string | null) => ['deviation', id] as const,
  routes: (bike: BikeFilter) => ['routes', bike] as const,
  route: (id: string | null) => ['route', id] as const,
  routeTracks: (id: string | null) => ['routeTracks', id] as const,
  spots: () => ['spots'] as const,
  heatmap: (bike: BikeFilter) => ['heatmap', bike] as const,
  bounds: (bike: BikeFilter) => ['bounds', bike] as const,
  allTracks: (bike: BikeFilter) => ['allTracks', bike] as const,
  stats: () => ['stats'] as const,
  syncStatus: () => ['syncStatus'] as const,
  suggestions: (includeWeak: boolean) => ['suggestions', includeWeak] as const,
  bikes: () => ['bikes'] as const,
  years: (bike: BikeFilter) => ['years', bike] as const,
  climbs: (bike: BikeFilter) => ['climbs', bike] as const,
  climb: (id: number | null) => ['climb', id] as const,
  ideas: (params: IdeaParams) => ['ideas', params] as const,
};

/** After rides were added, changed or removed: everything derived from rides is stale. */
export function invalidateRideData(queryClient: QueryClient): Promise<void> {
  const prefixes = [
    'rides',
    'ride',
    'rideLine',
    'deviation',
    'routes',
    'route',
    'routeTracks',
    'heatmap',
    'bounds',
    'allTracks',
    'stats',
    'suggestions',
    'ideas',
    'bikes',
    'climbs',
    'years',
    'climb',
  ];
  return Promise.all(prefixes.map((p) => queryClient.invalidateQueries({ queryKey: [p] }))).then(
    () => undefined
  );
}

/** After a route was renamed, merged or a ride moved between routes. */
export function invalidateRouteData(queryClient: QueryClient): Promise<void> {
  const prefixes = [
    'rides',
    'ride',
    'deviation',
    'routes',
    'route',
    'routeTracks',
    'allTracks',
    'stats',
    'suggestions',
    'ideas',
  ];
  return Promise.all(prefixes.map((p) => queryClient.invalidateQueries({ queryKey: [p] }))).then(
    () => undefined
  );
}
