import type { RouteSummary } from '../../api';
import type { RouteSurface } from '../../domain';

export type FavoriteKind = 'all' | RouteSurface;

export interface FavoriteGroup {
  stars: number;
  routes: RouteSummary[];
}

/**
 * The user's favourites: rated routes, grouped by stars (most first) and most recently
 * ridden first within a group. `kind` keeps only gravel or road routes; `query` matches the name.
 */
export function favoriteGroups(
  routes: readonly RouteSummary[],
  kind: FavoriteKind = 'all',
  query = ''
): FavoriteGroup[] {
  const q = query.trim().toLowerCase();
  const byStars = new Map<number, RouteSummary[]>();
  for (const route of routes) {
    if (!route.stars) continue;
    if (kind !== 'all' && route.surface !== kind) continue;
    if (q && !(route.name ?? '').toLowerCase().includes(q)) continue;
    const list = byStars.get(route.stars) ?? [];
    list.push(route);
    byStars.set(route.stars, list);
  }
  return [...byStars.entries()]
    .sort(([a], [b]) => b - a)
    .map(([stars, group]) => ({
      stars,
      routes: group.sort((a, b) => (b.last_ridden ?? '').localeCompare(a.last_ridden ?? '')),
    }));
}

export function countFavorites(routes: readonly RouteSummary[] | undefined): number {
  return (routes ?? []).filter((r) => r.stars).length;
}
