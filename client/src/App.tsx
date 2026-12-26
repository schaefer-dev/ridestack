import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { lazy, Suspense, useCallback, useMemo, useState } from 'react';
import type { BikeFilter } from './api';
import ImportModal from './components/ImportModal';
import Sidebar from './components/Sidebar';
import { ConfirmProvider } from './components/ui/Confirm';
import { ToastProvider } from './components/Toast';
import MapView from './components/map/MapView';
import { isTab, parentTab, useAppLocation, type AppLocation, type AppTab } from './nav';
import { PreviewProvider, usePreviewState } from './preview';
import { useUiMode } from './uiMode';
import { usePersistentState } from './usePersistentState';

/** The phone shell is its own chunk; desktop never loads it. */
const MobileApp = lazy(() => import('./mobile/MobileApp.tsx'));

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false } },
});

export type BaseMap = 'dark' | 'light' | 'osm';

export interface ViewSettings {
  baseMap: BaseMap;
  showHeatmap: boolean;
  heatmapIntensity: number;
  heatmapOpacity: number;
  showSpots: boolean;
  showAllTracks: boolean;
  trackOpacity: number;
  mapSaturation: number;
}

const DEFAULT_VIEW: ViewSettings = {
  baseMap: 'dark',
  showHeatmap: true,
  heatmapIntensity: 50,
  heatmapOpacity: 0.8,
  showSpots: true,
  showAllTracks: false,
  trackOpacity: 0.85,
  mapSaturation: 100,
};

/** What is selected: a route (group of rides), a single ride, or a ride within its route. */
export interface Selection {
  routeId: string | null;
  rideId: string | null;
}

export default function App() {
  const mode = useUiMode();
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <ConfirmProvider>
          {mode === 'mobile' ? (
            <Suspense fallback={<div className="h-dvh bg-canvas" />}>
              <MobileApp />
            </Suspense>
          ) : (
            <DesktopApp />
          )}
        </ConfirmProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}

function DesktopApp() {
  const [view, setView] = usePersistentState<ViewSettings>('view-settings', DEFAULT_VIEW);
  const [bikeFilter, setBikeFilter] = useState<BikeFilter>(null);
  const [savedTab, setSavedTab] = usePersistentState<AppTab>('sidebar-tab', 'routes');
  const [location, navigate] = useAppLocation();
  const tab = location.tab ?? (isTab(savedTab) ? savedTab : 'routes');
  const { routeId, rideId, climbId } = location;
  const selection = useMemo<Selection>(() => ({ routeId, rideId }), [routeId, rideId]);
  /** Month shown on the map while the years are open; null = the latest. */
  const [discoveryUntil, setDiscoveryUntil] = useState<number | null>(null);
  const [showImport, setShowImport] = useState(false);
  // Selecting or switching tabs hides the hovered row without a mouseleave, so clear explicitly.
  const { preview, controls: previewControls, clear: clearPreview } = usePreviewState();

  const updateView = useCallback(
    (patch: Partial<ViewSettings>) => setView((v) => ({ ...v, ...patch })),
    [setView]
  );

  const go = useCallback(
    (patch: Partial<AppLocation & { tab: AppTab }>) => {
      clearPreview();
      const next = { tab, routeId, rideId, climbId, ...patch };
      if (next.tab !== 'climbs') delete next.climbId;
      setSavedTab(parentTab(next.tab));
      // Stepping through rides is one step back, not one per ride.
      const replace = !!rideId && !!next.rideId && next.routeId === routeId && next.tab === tab;
      navigate(next, { replace });
    },
    [clearPreview, navigate, setSavedTab, tab, routeId, rideId, climbId]
  );

  /** Selecting a ride from the map or the ride list also shows its route context. */
  const selectRide = useCallback(
    (ride: string | null, route: string | null = null) =>
      go(ride === null ? { rideId: null } : { rideId: ride, routeId: route }),
    [go]
  );
  const selectRoute = useCallback(
    (route: string | null) => go({ routeId: route, rideId: null }),
    [go]
  );
  /** Opens a climb, or the list of climbs; a selected ride stays selected. */
  const showClimb = useCallback(
    (climb: number | null) => go({ tab: 'climbs', climbId: climb ?? undefined, routeId: null }),
    [go]
  );
  const changeTab = useCallback((t: AppTab) => go({ tab: t }), [go]);
  /** Opens a route in the Routes tab, optionally keeping one of its rides selected. */
  const showRoute = useCallback(
    (route: string, ride: string | null = null) =>
      go({ tab: 'routes', routeId: route, rideId: ride }),
    [go]
  );

  return (
    <div className="flex h-screen min-w-[900px] bg-canvas">
      <PreviewProvider value={previewControls}>
        <Sidebar
          tab={tab}
          onTabChange={changeTab}
          selection={selection}
          onSelectRide={selectRide}
          onSelectRoute={selectRoute}
          onShowRoute={showRoute}
          climbId={climbId ?? null}
          onSelectClimb={showClimb}
          discoveryUntil={discoveryUntil}
          onDiscoveryChange={setDiscoveryUntil}
          bikeFilter={bikeFilter}
          onBikeFilterChange={setBikeFilter}
          onImportClick={() => setShowImport(true)}
        />
      </PreviewProvider>
      <main className="relative min-w-0 flex-1">
        <MapView
          selection={selection}
          preview={preview}
          bikeFilter={bikeFilter}
          view={view}
          onViewChange={updateView}
          onSelectRide={selectRide}
          onShowRoute={showRoute}
          climbId={climbId ?? null}
          onShowClimb={showClimb}
          showDiscovery={tab === 'years'}
          discoveryUntil={discoveryUntil}
          onClearSelection={() => selectRoute(null)}
        />
      </main>
      {showImport && <ImportModal onClose={() => setShowImport(false)} />}
    </div>
  );
}
