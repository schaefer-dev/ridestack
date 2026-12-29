import axios from 'axios';
import type { BikeFilter, BikeType, RouteSurface } from './domain';

const http = axios.create({ baseURL: '/api' });

export type LatLngTuple = [number, number];
export type { BikeFilter } from './domain';

export interface Ride {
  id: string;
  title: string | null;
  date: string | null;
  start_time: string | null;
  bike_type: BikeType | null;
  bike_type_source: 'auto' | 'user' | null;
  distance_km: number | null;
  elevation_gain_m: number | null;
  duration_s: number | null;
  moving_time_s: number | null;
  /** From the FIT session; null without a power meter (or for GPX). */
  avg_power_w: number | null;
  normalized_power_w: number | null;
  notes: string | null;
  source: 'gpx' | 'garmin' | 'hammerhead';
  activity_type: string | null;
  garmin_activity_id: number | null;
  hammerhead_activity_id: string | null;
  route_id: string | null;
  route_name?: string | null;
  route_stars?: number | null;
  route_surface?: RouteSurface | null;
  /** Planned Hammerhead route the user accepted for this ride's route group. */
  planned_route_name?: string | null;
  route_similarity: number | null;
  route_direction: 'forward' | 'reverse' | null;
  route_assignment: 'auto' | 'manual' | null;
  /** 1 for Garmin indoor/virtual rides (no track, elevation or route), 0 for outdoor rides. */
  indoor: number;
  created_at: string;
}

export interface Spot {
  id: number;
  lat: number;
  lng: number;
  tag: string;
  note: string | null;
  created_at: string;
}

export interface RouteRating {
  stars?: number | null;
  surface?: RouteSurface | null;
}

export interface RideDetail extends Ride {
  track: LatLngTuple[];
  elevation: Array<number | null>;
  devices: Array<Record<string, string | number | null>>;
  climbs: RideClimb[];
}

export interface RouteSummary {
  id: string;
  name: string | null;
  name_source: 'title' | 'geo' | 'fallback' | 'user' | null;
  reference_ride_id: string | null;
  stars: number | null;
  surface: RouteSurface | null;
  ride_count: number;
  first_ridden: string | null;
  last_ridden: string | null;
  avg_distance_km: number | null;
  avg_elevation_gain_m: number | null;
  bike_types: string | null;
  length_m: number | null;
  planned_route_name: string | null;
}

export interface RouteDetail extends RouteSummary {
  reference_track: LatLngTuple[] | null;
  rides: Ride[];
}

export interface Deviation {
  routeId: string | null;
  referenceRideId: string | null;
  detours: LatLngTuple[][];
  skipped: LatLngTuple[][];
  detourLengthM: number;
  skippedLengthM: number;
}

export interface MapTrack {
  id: string;
  title: string | null;
  bike_type: BikeType | null;
  date: string | null;
  distance_km: number | null;
  route_id: string | null;
  track: LatLngTuple[];
}

export interface Bounds {
  southwest: LatLngTuple;
  northeast: LatLngTuple;
  center: LatLngTuple;
}

export interface Stats {
  /** Outdoor rides; indoor ones are only counted in `by_type`. */
  rides: {
    total: number;
    total_distance_km: number;
    total_elevation_m: number;
    by_type: Record<BikeType | 'indoor' | 'unassigned', number>;
  };
  routes: { total: number; repeated: number };
}

export interface SyncRun {
  id: number;
  started_at: string;
  finished_at: string | null;
  mode: 'incremental' | 'backfill';
  status: 'running' | 'success' | 'error';
  imported: number;
  linked: number;
  skipped: number;
  failed: number;
  error: string | null;
}

export type SyncProvider = 'garmin' | 'hammerhead';

export interface ProviderSyncStatus {
  configured: boolean;
  running: boolean;
  next_run_at: string | null;
  last_run: SyncRun | null;
  last_success_at: string | null;
  recent_runs: SyncRun[];
  activities: Partial<Record<'imported' | 'linked' | 'skipped' | 'failed', number>>;
}

export interface SyncStatus {
  garmin: ProviderSyncStatus;
  hammerhead: ProviderSyncStatus & { connected: boolean; connected_at: string | null };
}

export interface FilePreview {
  filename: string;
  title: string | null;
  date: string | null;
  distance_km: number;
  activityType: string;
  isCycling: boolean;
  detectedBikeType: BikeType | null;
  isDuplicate: boolean;
  duplicateOf: string | null;
  pointCount: number;
}

export interface ImportResult {
  imported: Ride[];
  skipped: Array<{ file: string; reason: string }>;
  errors: Array<{ file: string; error: string }>;
  summary: { total: number; success: number; skipped: number; failed: number };
}

/** No filter = all bikes; otherwise the shown types, comma-separated. */
const bikeParams = (filter: BikeFilter) => (filter ? { bike_type: filter.join(',') } : {});

/** Error text from an API failure, for toasts. */
export function errorMessage(error: unknown): string {
  if (axios.isAxiosError(error))
    return (error.response?.data as { error?: string })?.error ?? error.message;
  return error instanceof Error ? error.message : String(error);
}

// ---- rides ------------------------------------------------------------------------------------

export const getRides = async (bikeType: BikeFilter) =>
  (await http.get<Ride[]>('/rides', { params: bikeParams(bikeType) })).data;

export const getRide = async (id: string) => (await http.get<RideDetail>(`/rides/${id}`)).data;

export const updateRide = async (
  id: string,
  updates: { title?: string; notes?: string | null; bike_type?: BikeType | null }
) => (await http.patch<Ride>(`/rides/${id}`, updates)).data;

export const deleteRide = async (id: string) => (await http.delete(`/rides/${id}`)).data;

/** Rides through the ridden road closest to a tap, looking at most `snapM` metres away. */
export const getRidesNearPoint = async (
  lat: number,
  lng: number,
  snapM: number,
  bikeType: BikeFilter
) =>
  (
    await http.get<Ride[]>('/rides/near-point', {
      params: { lat, lng, snap_m: Math.round(snapM), ...bikeParams(bikeType) },
    })
  ).data;

/** The ride's simplified display line (light; for hover previews). */
export const getRideLine = async (id: string) =>
  (await http.get<{ track: LatLngTuple[] }>(`/rides/${id}/line`)).data.track;

export const getDeviation = async (rideId: string) =>
  (await http.get<Deviation>(`/rides/${rideId}/deviation`)).data;

export const moveRideToRoute = async (rideId: string, routeId: string | null) =>
  (await http.put<{ route_id: string }>(`/rides/${rideId}/route`, { route_id: routeId })).data;

/** The server accepts at most 100 files per request; larger selections are sent in batches. */
const UPLOAD_BATCH = 50;

function batches<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export async function previewRides(files: File[]) {
  const previews: FilePreview[] = [];
  const errors: Array<{ filename: string; error: string }> = [];
  for (const batch of batches(files, UPLOAD_BATCH)) {
    const form = new FormData();
    for (const f of batch) form.append('files', f);
    const { data } = await http.post<{ previews: FilePreview[]; errors: typeof errors }>(
      '/rides/preview',
      form
    );
    previews.push(...data.previews);
    errors.push(...data.errors);
  }
  return { previews, errors };
}

export async function importRides(
  files: File[],
  fallbackBikeType: BikeType | '',
  options: { skipNonCycling: boolean; useDetectedBikeType: boolean },
  onProgress?: (done: number, total: number) => void
): Promise<ImportResult> {
  const total: ImportResult = {
    imported: [],
    skipped: [],
    errors: [],
    summary: { total: 0, success: 0, skipped: 0, failed: 0 },
  };
  let done = 0;
  for (const batch of batches(files, UPLOAD_BATCH)) {
    const form = new FormData();
    for (const f of batch) form.append('files', f);
    form.append('bike_type', fallbackBikeType);
    form.append('skip_non_cycling', String(options.skipNonCycling));
    form.append('use_detected_bike_type', String(options.useDetectedBikeType));
    const { data } = await http.post<ImportResult>('/rides', form);
    total.imported.push(...data.imported);
    total.skipped.push(...data.skipped);
    total.errors.push(...data.errors);
    for (const k of ['total', 'success', 'skipped', 'failed'] as const)
      total.summary[k] += data.summary[k];
    done += batch.length;
    onProgress?.(done, files.length);
  }
  return total;
}

// ---- routes -----------------------------------------------------------------------------------

export const getRoutes = async (bikeType: BikeFilter) =>
  (await http.get<RouteSummary[]>('/routes', { params: bikeParams(bikeType) })).data;

export const getRoute = async (id: string) => (await http.get<RouteDetail>(`/routes/${id}`)).data;

export const getRouteTracks = async (id: string) =>
  (
    await http.get<Array<{ id: string; date: string | null; track: LatLngTuple[] }>>(
      `/routes/${id}/tracks`
    )
  ).data;

export const renameRoute = async (id: string, name: string) =>
  (await http.patch<RouteSummary>(`/routes/${id}`, { name })).data;

export const rateRoute = async (id: string, rating: RouteRating) =>
  (await http.patch<RouteSummary>(`/routes/${id}`, rating)).data;

export const mergeRoutes = async (sourceId: string, intoId: string) =>
  (await http.post<RouteSummary>(`/routes/${sourceId}/merge`, { into: intoId })).data;

export const routeGpxUrl = (id: string) => `/api/routes/${id}/gpx`;

export const getRouteGpx = async (id: string) =>
  (await http.get<Blob>(`/routes/${id}/gpx`, { responseType: 'blob' })).data;

// ---- ride ideas -------------------------------------------------------------------------------

export interface Idea {
  route: RouteSummary;
  /** Typical moving time; null when no ride recorded one. */
  minutes: number | null;
  reasons: string[];
}

export interface Ideas {
  wind: { speed_kmh: number; from_deg: number } | null;
  ideas: Idea[];
}

export type IdeaParams = { km?: number; minutes?: number; bike_type?: BikeType };

export const getIdeas = async (params: IdeaParams) =>
  (await http.get<Ideas>('/ideas', { params })).data;

// ---- climbs -----------------------------------------------------------------------------------

export interface ClimbSummary {
  id: number;
  name: string | null;
  length_m: number;
  gain_m: number;
  ride_count: number;
  best_s: number | null;
  last_ridden: string | null;
}

export interface ClimbEffort {
  ride_id: string;
  /** Where on the ride it started; a ride can go up more than once. */
  from_m: number;
  duration_s: number | null;
  /** NULL without a power meter / heart rate strap. */
  normalized_power_w: number | null;
  avg_hr: number | null;
  title: string | null;
  bike_type: BikeType | null;
  date: string | null;
}

export interface ClimbDetail extends ClimbSummary {
  line: LatLngTuple[];
  /** Fastest first. */
  efforts: ClimbEffort[];
}

export interface RideClimb {
  id: number;
  name: string | null;
  length_m: number;
  gain_m: number;
  from_m: number;
  duration_s: number;
  /** Place of this time among all `timed` ones on the climb. */
  place: number;
  timed: number;
  best_s: number;
}

export const getClimbs = async (bikeType: BikeFilter) =>
  (await http.get<ClimbSummary[]>('/climbs', { params: bikeParams(bikeType) })).data;

export const getClimb = async (id: number) => (await http.get<ClimbDetail>(`/climbs/${id}`)).data;

export const renameClimb = async (id: number, name: string) =>
  (await http.patch<ClimbDetail>(`/climbs/${id}`, { name })).data;

// ---- spots ------------------------------------------------------------------------------------

export const getSpots = async () => (await http.get<Spot[]>('/spots')).data;

export const createSpot = async (spot: { lat: number; lng: number; tag: string; snap_m: number }) =>
  (await http.post<Spot>('/spots', spot)).data;

export const deleteSpot = async (id: number) => (await http.delete(`/spots/${id}`)).data;

// ---- map data ---------------------------------------------------------------------------------

/** [lat, lng, times ridden] per grid cell. */
export type HeatPoint = [number, number, number];

/** [lat, lng, month first ridden (year · 12 + month)] of a point on a then new road. */
export type DiscoveryPoint = HeatPoint;

/** Undoes the delta encoding of server/src/track/heat.ts and discovery.ts. */
export function decodeHeat(flat: readonly number[]): HeatPoint[] {
  const out: HeatPoint[] = [];
  let lat = 0;
  let lng = 0;
  for (let i = 0; i + 2 < flat.length; i += 3) {
    lat += flat[i]!;
    lng += flat[i + 1]!;
    out.push([lat / 1e5, lng / 1e5, flat[i + 2]!]);
  }
  return out;
}

export const getHeatmapData = async (bikeType: BikeFilter) =>
  decodeHeat((await http.get<number[]>('/heatmap', { params: bikeParams(bikeType) })).data);

export const getMapBounds = async (bikeType: BikeFilter) =>
  (await http.get<Bounds | null>('/heatmap/bounds', { params: bikeParams(bikeType) })).data;

export const getAllTracks = async (bikeType: BikeFilter) =>
  (await http.get<MapTrack[]>('/heatmap/tracks', { params: bikeParams(bikeType) })).data;

export const getStats = async () => (await http.get<Stats>('/heatmap/stats')).data;

// ---- years ------------------------------------------------------------------------------------

export interface YearSummary {
  year: number;
  rides: number;
  km: number;
  climbed_m: number;
  /** Kilometres on roads not ridden before. */
  new_km: number;
  /** January to December. */
  months: Array<{ km: number; new_km: number }>;
  longest: { id: string; title: string | null; date: string; km: number };
}

export interface Years {
  /** Newest first. */
  years: YearSummary[];
  /** In riding order. */
  discovery: DiscoveryPoint[];
}

export const getYears = async (bikeType: BikeFilter): Promise<Years> => {
  const { data } = await http.get<{ years: YearSummary[]; discovery: number[] }>('/years', {
    params: bikeParams(bikeType),
  });
  return { years: data.years, discovery: decodeHeat(data.discovery) };
};

// ---- sync -------------------------------------------------------------------------------------

export const getSyncStatus = async () => (await http.get<SyncStatus>('/sync/status')).data;

export const startSync = async (
  provider: SyncProvider,
  mode: 'incremental' | 'backfill' = 'incremental'
) => (await http.post<{ started: boolean }>(`/sync/${provider}`, { mode })).data;

/** Browser navigation target that starts the Hammerhead OAuth flow. */
export const HAMMERHEAD_CONNECT_URL = '/api/hammerhead/connect';

// ---- planned-route suggestions ------------------------------------------------------------------

export interface SuggestionCandidate {
  planned_route_id: string;
  name: string;
  distance_km: number;
  gain_m: number | null;
  created_at: string | null;
  score: number;
  strength: 'strong' | 'weak';
  distance_diff: number;
  lag_days: number | null;
  reasons: string[];
  other_groups: number;
}

export interface SuggestionGroup {
  route: {
    id: string;
    name: string | null;
    name_source: string | null;
    ride_count: number;
    distance_km: number;
    elevation_gain_m: number | null;
    first_ridden: string | null;
    last_ridden: string | null;
  };
  candidates: SuggestionCandidate[];
}

export interface Suggestions {
  /** `rated`: planned routes named "1S"…"6S" (only those are suggested). */
  planned_routes: { count: number; rated: number; synced_at: string | null; error: string | null };
  counts: { strong: number; weak: number };
  groups: SuggestionGroup[];
}

export const getSuggestions = async (includeWeak: boolean) =>
  (await http.get<Suggestions>('/suggestions', { params: { include_weak: includeWeak } })).data;

export const refreshPlannedRoutes = async () =>
  (await http.post<{ total: number; added: number; deleted: number }>('/suggestions/refresh')).data;

export const acceptSuggestion = async (routeId: string, c: SuggestionCandidate) =>
  (
    await http.post<{ route_id: string; name: string }>('/suggestions/accept', {
      route_id: routeId,
      planned_route_id: c.planned_route_id,
      score: c.score,
    })
  ).data;

export const rejectSuggestion = async (routeId: string, c: SuggestionCandidate) =>
  (
    await http.post('/suggestions/reject', {
      route_id: routeId,
      planned_route_id: c.planned_route_id,
      score: c.score,
    })
  ).data;

export const unlinkPlannedRoute = async (routeId: string) =>
  (await http.delete(`/suggestions/links/${routeId}`)).data;

// ---- bikes / chain maintenance ------------------------------------------------------------

export const BIKE_CATEGORIES = ['road', 'gravel', 'mtb', 'indoor'] as const;
export type BikeCategory = (typeof BIKE_CATEGORIES)[number];
export type MaintenanceEventKind = 'wax' | 'measure' | 'chain_replaced';

export interface MaintenanceEvent {
  id: number;
  bike_id: number;
  kind: MaintenanceEventKind;
  at: string;
  /** Checker reading in %; null = checked, fine. */
  value_pct: number | null;
  note: string | null;
  /** Set when the event was logged by completing a todo (task feed). */
  task_id: string | null;
  created_at: string;
}

export interface MaintenanceTask {
  id: string;
  bike_id: number;
  kind: 'wax' | 'measure' | 'replace';
  title: string;
  notes: string;
  status: 'open' | 'done' | 'obsolete';
  created_at: string;
  closed_at: string | null;
}

export interface Bike {
  id: number;
  name: string;
  category: BikeCategory;
  wax_interval_km: number;
  measure_interval_km: number;
  replace_at_pct: number;
  retired_at: string | null;
  created_at: string;
  status: {
    wax: { since: string | null; km: number | null; share: number | null; interval_km: number };
    chain: {
      installed_at: string | null;
      km: number | null;
      last_reading: { at: string; value_pct: number } | null;
      km_since_measure: number | null;
      remaining_km_estimate: number | null;
    };
  };
  unassigned_rides: number;
  open_tasks: MaintenanceTask[];
  /** Newest first. */
  events: MaintenanceEvent[];
}

export interface BikeInput {
  name: string;
  category: BikeCategory;
  wax_interval_km?: number;
  measure_interval_km?: number;
  replace_at_pct?: number;
  waxed_at?: string;
  chain_installed_at?: string;
}

export type BikePatch = Partial<Omit<BikeInput, 'waxed_at' | 'chain_installed_at'>> & {
  retired?: boolean;
};

export const getBikes = async () => (await http.get<Bike[]>('/bikes')).data;

export const createBike = async (input: BikeInput) => (await http.post<Bike>('/bikes', input)).data;

export const updateBike = async (id: number, patch: BikePatch) =>
  (await http.patch<Bike>(`/bikes/${id}`, patch)).data;

export const logMaintenance = async (
  bikeId: number,
  event: { kind: MaintenanceEventKind; at: string; value_pct?: number | null; note?: string | null }
) => (await http.post<Bike>(`/bikes/${bikeId}/events`, event)).data;

export const deleteMaintenance = async (bikeId: number, eventId: number) =>
  (await http.delete<Bike>(`/bikes/${bikeId}/events/${eventId}`)).data;
