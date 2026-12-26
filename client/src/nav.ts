import { useCallback, useMemo, useSyncExternalStore } from 'react';

export const TABS = ['routes', 'rides', 'bikes'] as const;
const EXTRA_VIEWS = ['ideas', 'suggestions'] as const;
/** The tabs plus views opened from the route list: ride ideas and the review of names. */
export type AppTab = (typeof TABS)[number] | (typeof EXTRA_VIEWS)[number];

/** The tab a view belongs to. */
export function parentTab(view: AppTab): (typeof TABS)[number] {
  return TABS.find((t) => t === view) ?? 'routes';
}

export function isTab(value: string): value is AppTab {
  return [...TABS, ...EXTRA_VIEWS].some((t) => t === value);
}

/** What the URL describes; `tab` is null when the URL names none. */
export interface AppLocation {
  tab: AppTab | null;
  routeId: string | null;
  rideId: string | null;
}

/** Reads "#/routes?route=…&ride=…". "#bikes" (links in older todos) works too. */
export function parseLocation(hash: string): AppLocation {
  const [path = '', query = ''] = hash.replace(/^#\/?/, '').split('?');
  const params = new URLSearchParams(query);
  return {
    tab: isTab(path) ? path : null,
    routeId: params.get('route'),
    rideId: params.get('ride'),
  };
}

export function formatLocation({ tab, routeId, rideId }: AppLocation): string {
  const params = new URLSearchParams();
  if (routeId) params.set('route', routeId);
  if (rideId) params.set('ride', rideId);
  const query = params.toString();
  return `#/${tab ?? ''}${query ? `?${query}` : ''}`;
}

const listeners = new Set<() => void>();

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  window.addEventListener('popstate', onChange);
  window.addEventListener('hashchange', onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener('popstate', onChange);
    window.removeEventListener('hashchange', onChange);
  };
}

/** The view as part of the URL, so back, reload and links work. */
export function useAppLocation(): [
  AppLocation,
  (next: AppLocation, opts?: { replace?: boolean }) => void,
] {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  const location = useMemo(() => parseLocation(hash), [hash]);
  const navigate = useCallback((next: AppLocation, opts: { replace?: boolean } = {}) => {
    const url = formatLocation(next);
    if (url === window.location.hash) return;
    if (opts.replace) window.history.replaceState(null, '', url);
    else window.history.pushState(null, '', url);
    for (const notify of listeners) notify();
  }, []);
  return [location, navigate];
}
