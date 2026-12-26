import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type L from 'leaflet';
import { useCallback, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { CircleMarker, MapContainer, Popup, TileLayer, useMapEvents } from 'react-leaflet';
import type { Selection, ViewSettings } from '../../App';
import {
  deleteSpot,
  errorMessage,
  getAllTracks,
  getClimb,
  getDeviation,
  getHeatmapData,
  getMapBounds,
  getRide,
  getRideLine,
  getRidesNearPoint,
  getRoute,
  getRouteTracks,
  getSpots,
  getYears,
  type BikeFilter,
  type LatLngTuple,
  type Ride,
} from '../../api';
import type { PreviewTarget } from '../../preview';
import { qk } from '../../queryKeys';
import { useToast } from '../Toast';
import { discoveredUntil, monthRange } from '../years/discovery';
import { AutoFit } from './AutoFit';
import { BASE_MAPS } from './basemaps';
import { POINT_COLORS } from './colors';
import HeatmapLayer from './HeatmapLayer';
import {
  AllTracksLayer,
  DeviationLayer,
  MapPanes,
  PreviewLayer,
  RouteLayer,
  SelectedRideLayer,
} from './layers';
import { Legends } from './Legends';
import { MapStyleControl, ZoomControls } from './MapControls';
import { CLICK_TOLERANCE_PX, lineBounds, pixelsToMeters } from './mapUtils';
import { PANES } from './panes';
import RideDetailPanel from './RideDetailPanel';
import { SpotsLayer } from './SpotsLayer';
import TrackInfoPopup from './TrackInfoPopup';

interface Props {
  selection: Selection;
  /** Sidebar row under the cursor; its line is drawn without moving the map. */
  preview: PreviewTarget | null;
  bikeFilter: BikeFilter;
  view: ViewSettings;
  onViewChange(patch: Partial<ViewSettings>): void;
  onSelectRide(rideId: string | null, routeId?: string | null): void;
  onShowRoute(routeId: string, rideId?: string | null): void;
  /** Drawn and kept in view, also while one of its rides is selected. */
  climbId: number | null;
  onShowClimb(climbId: number): void;
  /** Show the roads known by a month (null = the latest) instead of the heatmap. */
  showDiscovery: boolean;
  discoveryUntil: number | null;
  onClearSelection(): void;
}

interface RidesPopup {
  position: LatLngTuple;
  snapM: number;
  rides: Ride[];
}

const DEFAULT_CENTER: LatLngTuple = [49.23, 7.03];
const FIT: L.FitBoundsOptions = { paddingTopLeft: [40, 40], paddingBottomRight: [40, 72] };
/** Keeps a selected ride clear of its detail panel on the right. */
const FIT_BESIDE_PANEL: L.FitBoundsOptions = { ...FIT, paddingBottomRight: [364, 72] };
const NARROW_MAP_PX = 760;
const POINT_STYLE = { color: POINT_COLORS.casing, weight: 2, fillOpacity: 1 };

export default function MapView({
  selection,
  preview,
  bikeFilter,
  view,
  onViewChange,
  onSelectRide,
  onShowRoute,
  climbId,
  onShowClimb,
  showDiscovery,
  discoveryUntil,
  onClearSelection,
}: Props) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [map, setMap] = useState<L.Map | null>(null);
  const [popup, setPopup] = useState<RidesPopup | null>(null);
  /** Track point under the cursor in the elevation profile (belongs to one ride). */
  const [hoverPoint, setHoverPoint] = useState<{ rideId: string; index: number } | null>(null);
  const baseMap = BASE_MAPS[view.baseMap] ?? BASE_MAPS.dark;
  const tone = baseMap.tone;
  /** View + popup to return to after previewing a ride from the "rides here" popup. */
  const saved = useRef<{ center: L.LatLng; zoom: number; popup: RidesPopup | null } | null>(null);

  const { data: bounds } = useQuery({
    queryKey: qk.bounds(bikeFilter),
    queryFn: () => getMapBounds(bikeFilter),
  });
  const { data: heat } = useQuery({
    queryKey: qk.heatmap(bikeFilter),
    queryFn: () => getHeatmapData(bikeFilter),
    enabled: view.showHeatmap && !showDiscovery,
  });
  const { data: years } = useQuery({
    queryKey: qk.years(bikeFilter),
    queryFn: () => getYears(bikeFilter),
    enabled: showDiscovery,
  });
  const discovery = years?.discovery;
  const discoveryMonth = discoveryUntil ?? (years && monthRange(years.years)?.[1]) ?? null;
  const discovered = useMemo(
    () =>
      discovery && discoveryMonth !== null ? discoveredUntil(discovery, discoveryMonth) : null,
    [discovery, discoveryMonth]
  );
  const heatPoints = showDiscovery ? discovered : view.showHeatmap ? heat : null;
  const { data: allTracks } = useQuery({
    queryKey: qk.allTracks(bikeFilter),
    queryFn: () => getAllTracks(bikeFilter),
    enabled: view.showAllTracks,
  });
  const { data: spots } = useQuery({ queryKey: qk.spots(), queryFn: getSpots });
  const removeSpot = useMutation({
    mutationFn: deleteSpot,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: qk.spots() }),
    onError: (e) => toast.show(errorMessage(e), 'error'),
  });
  const { data: ride } = useQuery({
    queryKey: qk.ride(selection.rideId),
    queryFn: () => getRide(selection.rideId!),
    enabled: !!selection.rideId,
  });
  const { data: route } = useQuery({
    queryKey: qk.route(selection.routeId),
    queryFn: () => getRoute(selection.routeId!),
    enabled: !!selection.routeId,
  });
  const { data: routeTracks } = useQuery({
    queryKey: qk.routeTracks(selection.routeId),
    queryFn: () => getRouteTracks(selection.routeId!),
    enabled: !!selection.routeId,
  });
  const showDeviation =
    !!selection.routeId &&
    !!ride &&
    ride.route_id === selection.routeId &&
    route?.reference_ride_id !== ride.id;
  const { data: deviation } = useQuery({
    queryKey: qk.deviation(selection.rideId),
    queryFn: () => getDeviation(selection.rideId!),
    enabled: showDeviation,
  });

  // Nothing to preview when the hovered row is already what the map shows.
  const previewRouteId =
    preview?.kind === 'route' && preview.id !== selection.routeId ? preview.id : null;
  const previewRideId =
    preview?.kind === 'ride' && preview.id !== selection.rideId ? preview.id : null;
  // Same key as a selected route, so clicking a hovered route opens instantly.
  const { data: previewRoute } = useQuery({
    queryKey: qk.route(previewRouteId),
    queryFn: () => getRoute(previewRouteId!),
    enabled: !!previewRouteId,
  });
  const { data: previewRideLine } = useQuery({
    queryKey: qk.rideLine(previewRideId),
    queryFn: () => getRideLine(previewRideId!),
    enabled: !!previewRideId,
  });
  const { data: climb } = useQuery({
    queryKey: qk.climb(climbId),
    queryFn: () => getClimb(climbId!),
    enabled: climbId !== null,
  });
  const previewClimbId = preview?.kind === 'climb' ? Number(preview.id) : null;
  const { data: previewClimb } = useQuery({
    queryKey: qk.climb(previewClimbId),
    queryFn: () => getClimb(previewClimbId!),
    enabled: previewClimbId !== null,
  });
  const climbLine = climb?.line ?? null;
  const previewTrack = previewRouteId
    ? (previewRoute?.reference_track ?? null)
    : previewRideId
      ? (previewRideLine ?? null)
      : previewClimbId !== null
        ? (previewClimb?.line ?? null)
        : climbLine;

  const rideTrack = ride && ride.id === selection.rideId ? ride.track : null;
  const referenceTrack = route?.reference_track ?? null;

  const hoverLatLng =
    rideTrack && hoverPoint && hoverPoint.rideId === selection.rideId
      ? (rideTrack[hoverPoint.index] ?? null)
      : null;
  const allBounds: [LatLngTuple, LatLngTuple] | null = bounds
    ? [bounds.southwest, bounds.northeast]
    : null;

  const narrow = (map?.getContainer().clientWidth ?? 0) < NARROW_MAP_PX;
  const fit = useMemo(() => {
    if (climbId !== null)
      return { key: `climb:${climbId}`, bounds: climbLine ? lineBounds(climbLine) : null };
    if (selection.rideId)
      return { key: `ride:${selection.rideId}`, bounds: rideTrack ? lineBounds(rideTrack) : null };
    if (selection.routeId) {
      return {
        key: `route:${selection.routeId}`,
        bounds: referenceTrack ? lineBounds(referenceTrack) : null,
      };
    }
    return {
      key: `all:${bikeFilter ?? ''}`,
      bounds: bounds ? ([bounds.southwest, bounds.northeast] as [LatLngTuple, LatLngTuple]) : null,
    };
  }, [
    climbId,
    climbLine,
    selection.rideId,
    selection.routeId,
    rideTrack,
    referenceTrack,
    bikeFilter,
    bounds,
  ]);

  const onMapClick = useCallback(
    async (latlng: L.LatLng, zoom: number) => {
      try {
        const snapM = pixelsToMeters(CLICK_TOLERANCE_PX, latlng.lat, zoom);
        const rides = await getRidesNearPoint(latlng.lat, latlng.lng, snapM, bikeFilter);
        setPopup(rides.length > 0 ? { position: [latlng.lat, latlng.lng], snapM, rides } : null);
      } catch (e) {
        toast.show(errorMessage(e), 'error');
      }
    },
    [bikeFilter, toast]
  );

  const previewRide = (r: Ride) => {
    if (map) saved.current = { center: map.getCenter(), zoom: map.getZoom(), popup };
    setPopup(null);
    onSelectRide(r.id, r.route_id);
  };

  const clearSelection = () => {
    onClearSelection();
    const s = saved.current;
    saved.current = null;
    if (s && map) {
      map.setView(s.center, s.zoom);
      setPopup(s.popup);
    }
  };

  return (
    <>
      <style>{`.leaflet-tile-pane { filter: grayscale(${100 - view.mapSaturation}%); }`}</style>
      <MapContainer
        center={bounds?.center ?? DEFAULT_CENTER}
        zoom={12}
        zoomControl={false}
        className="h-full w-full"
        ref={setMap}
      >
        <TileLayer
          key={view.baseMap}
          attribution={baseMap.attribution}
          url={baseMap.url}
          maxNativeZoom={baseMap.maxNativeZoom}
          maxZoom={19}
        />
        {baseMap.labelsUrl && (
          <TileLayer
            key={`${view.baseMap}-labels`}
            url={baseMap.labelsUrl}
            maxNativeZoom={baseMap.maxNativeZoom}
            maxZoom={19}
            zIndex={2}
          />
        )}
        <AutoFit
          fitKey={fit.key}
          bounds={fit.bounds}
          options={(selection.rideId || climbId !== null) && !narrow ? FIT_BESIDE_PANEL : FIT}
        />
        <ClickHandler onClick={onMapClick} />
        <MapPanes>
          {heatPoints && (
            <HeatmapLayer
              points={heatPoints}
              intensity={view.heatmapIntensity}
              opacity={view.heatmapOpacity}
              tone={tone}
            />
          )}
          {view.showAllTracks && allTracks && (
            <AllTracksLayer tracks={allTracks} opacity={view.trackOpacity} />
          )}
          {selection.routeId && routeTracks && (
            <RouteLayer
              rides={routeTracks}
              reference={referenceTrack}
              dimmed={!!rideTrack}
              tone={tone}
            />
          )}
          {rideTrack && <SelectedRideLayer track={rideTrack} />}
          {showDeviation && deviation && <DeviationLayer deviation={deviation} />}
          {view.showSpots && spots && (
            <SpotsLayer spots={spots} onDelete={(s) => removeSpot.mutate(s.id)} />
          )}
          {previewTrack && <PreviewLayer track={previewTrack} />}
          {hoverLatLng && (
            <CircleMarker
              center={hoverLatLng}
              radius={6}
              interactive={false}
              pane={PANES.points.name}
              pathOptions={{ ...POINT_STYLE, fillColor: POINT_COLORS.cursor }}
            />
          )}
        </MapPanes>
        {popup && (
          <Popup position={popup.position} eventHandlers={{ remove: () => setPopup(null) }}>
            <TrackInfoPopup {...popup} onPreview={previewRide} />
          </Popup>
        )}
      </MapContainer>

      <ZoomControls map={map} bounds={allBounds} />
      <MapStyleControl
        view={view}
        onChange={onViewChange}
        spotCount={spots?.length}
        center={bounds?.center ?? null}
      />

      {(selection.rideId || selection.routeId) && (
        <div className="absolute bottom-6 left-1/2 z-[1000] -translate-x-1/2">
          <button
            onClick={clearSelection}
            className="inline-flex h-9 items-center gap-2 rounded-full border border-line bg-panel px-4 text-sm font-medium text-fg shadow-float transition-colors hover:bg-active"
          >
            <X aria-hidden className="size-4 text-muted" />
            Clear selection
          </button>
        </div>
      )}

      <Legends
        tone={tone}
        showHeat={view.showHeatmap || showDiscovery}
        discoveryYear={
          showDiscovery && discoveryMonth !== null ? Math.floor(discoveryMonth / 12) : null
        }
        route={
          selection.routeId && route
            ? {
                name: route.name,
                stars: route.stars,
                surface: route.surface,
                rideCount: route.ride_count,
                deviation: showDeviation ? deviation : undefined,
              }
            : undefined
        }
      />

      {ride && rideTrack && (
        <RideDetailPanel
          key={ride.id}
          ride={ride}
          showRouteAction={!!ride.route_id && ride.route_id !== selection.routeId}
          onShowRoute={(routeId) => onShowRoute(routeId, ride.id)}
          onShowClimb={onShowClimb}
          onClose={clearSelection}
          onHoverPoint={(index) =>
            setHoverPoint(index === null ? null : { rideId: ride.id, index })
          }
        />
      )}
    </>
  );
}

function ClickHandler({ onClick }: { onClick(latlng: L.LatLng, zoom: number): void }) {
  const map = useMapEvents({ click: (e) => onClick(e.latlng, map.getZoom()) });
  return null;
}
