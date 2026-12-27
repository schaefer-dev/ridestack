import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ViewSettings } from '../src/App';
import type {
  Bike,
  ClimbDetail,
  Ride,
  RouteDetail,
  RouteSummary,
  Stats,
  SyncStatus,
} from '../src/api';
import { MapStyleControl } from '../src/components/map/MapControls';
import ClimbsTab from '../src/components/climbs/ClimbsTab';
import IdeasTab from '../src/components/ideas/IdeasTab';
import Sidebar from '../src/components/Sidebar';
import RidesTab from '../src/components/sidebar/RidesTab';
import RoutesTab from '../src/components/sidebar/RoutesTab';
import YearsTab from '../src/components/years/YearsTab';
import { ToastProvider } from '../src/components/Toast';
import { ConfirmProvider } from '../src/components/ui/Confirm';

vi.mock('../src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/api')>()),
  getRides: vi.fn(),
  getRoutes: vi.fn(),
  getRoute: vi.fn(),
  updateRide: vi.fn(),
  deleteRide: vi.fn(),
  mergeRoutes: vi.fn(),
  rateRoute: vi.fn(),
  moveRideToRoute: vi.fn(),
  unlinkPlannedRoute: vi.fn(),
  getStats: vi.fn(),
  getSuggestions: vi.fn(),
  getSyncStatus: vi.fn(),
  getBikes: vi.fn(),
  getIdeas: vi.fn(),
  getClimbs: vi.fn(),
  getYears: vi.fn(),
  getClimb: vi.fn(),
  renameClimb: vi.fn(),
}));
const api = await import('../src/api');

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={client}>
      <ToastProvider>
        <ConfirmProvider>{children}</ConfirmProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}

const summary = (over: Partial<RouteSummary>): RouteSummary => ({
  id: 'r1',
  name: 'Waldrunde',
  name_source: 'user',
  reference_ride_id: 'ride-1',
  stars: 5,
  surface: 'gravel',
  ride_count: 2,
  first_ridden: '2024-04-01',
  last_ridden: '2025-06-01T08:00:00.000Z',
  avg_distance_km: 64.2,
  avg_elevation_gain_m: 420,
  bike_types: 'gravel',
  length_m: 64000,
  planned_route_name: null,
  ...over,
});

const ride = (over: Partial<Ride>): Ride => ({
  id: 'ride-1',
  title: 'Waldrunde #1',
  date: '2025-06-01',
  start_time: '2025-06-01T08:00:00.000Z',
  bike_type: 'gravel',
  bike_type_source: 'auto',
  distance_km: 64.2,
  elevation_gain_m: 420,
  duration_s: 9000,
  moving_time_s: 8400,
  avg_power_w: null,
  normalized_power_w: null,
  notes: null,
  source: 'garmin',
  activity_type: 'gravel_cycling',
  garmin_activity_id: 1,
  hammerhead_activity_id: null,
  route_id: 'r1',
  route_name: 'Waldrunde',
  route_stars: 5,
  route_surface: 'gravel',
  route_similarity: 1,
  route_direction: 'forward',
  route_assignment: 'auto',
  indoor: 0,
  created_at: '2025-06-01',
  ...over,
});

const routes = [
  summary({}),
  summary({ id: 'r2', name: 'Seerunde', stars: null, surface: null, ride_count: 1 }),
];

describe('Route detail', () => {
  beforeEach(() => {
    vi.mocked(api.getRoutes).mockResolvedValue(routes);
    const detail: RouteDetail = {
      ...summary({ planned_route_name: '5SG Waldrunde lang' }),
      reference_track: [],
      rides: [ride({}), ride({ id: 'ride-2', date: '2024-05-01' })],
    };
    vi.mocked(api.getRoute).mockResolvedValue(detail);
    vi.mocked(api.mergeRoutes).mockResolvedValue(summary({ id: 'r2' }));
    vi.mocked(api.moveRideToRoute).mockResolvedValue({ route_id: 'x' });
    vi.mocked(api.unlinkPlannedRoute).mockResolvedValue({});
  });

  function setup() {
    const onSelectRoute = vi.fn();
    render(
      <RoutesTab
        bikeFilter={null}
        selection={{ routeId: 'r1', rideId: null }}
        onSelectRoute={onSelectRoute}
        onSelectRide={vi.fn()}
      />,
      { wrapper }
    );
    return onSelectRoute;
  }

  it('rates the route by click and goes back to the list', async () => {
    const onSelectRoute = setup();
    expect(await screen.findByRole('heading', { name: 'Waldrunde' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '5 stars' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: '5 stars' }));
    expect(api.rateRoute).toHaveBeenCalledWith('r1', { stars: null });
    await userEvent.click(screen.getByRole('button', { name: 'Road' }));
    expect(api.rateRoute).toHaveBeenLastCalledWith('r1', { surface: 'road' });
    await userEvent.click(screen.getByRole('button', { name: 'Routes' }));
    expect(onSelectRoute).toHaveBeenCalledWith(null);
  });

  it('merges into a route picked from the list after confirming', async () => {
    const onSelectRoute = setup();
    await userEvent.click(await screen.findByRole('button', { name: 'Merge into…' }));
    const picker = screen.getByRole('dialog', { name: 'Merge into another route' });
    await userEvent.click(within(picker).getByRole('button', { name: /Seerunde/ }));
    const confirm = screen.getByRole('dialog', { name: 'Merge routes?' });
    expect(within(confirm).getByText('Merge all 2 ride(s) into "Seerunde"?')).toBeInTheDocument();
    expect(api.mergeRoutes).not.toHaveBeenCalled();
    await userEvent.click(within(confirm).getByRole('button', { name: 'Merge' }));
    expect(api.mergeRoutes).toHaveBeenCalledWith('r1', 'r2');
    expect(onSelectRoute).toHaveBeenCalledWith('r2');
  });

  it('moves a ride to another route or to its own one from the row menu', async () => {
    setup();
    await screen.findByText('Sun, 1 Jun 2025');
    await userEvent.click(screen.getAllByRole('button', { name: 'Ride actions' })[0]!);
    await userEvent.click(screen.getByRole('menuitem', { name: 'Move to its own route' }));
    expect(api.moveRideToRoute).toHaveBeenCalledWith('ride-1', null);

    await userEvent.click(screen.getAllByRole('button', { name: 'Ride actions' })[1]!);
    await userEvent.click(screen.getByRole('menuitem', { name: 'Move to another route…' }));
    const picker = screen.getByRole('dialog', { name: 'Move ride to another route' });
    await userEvent.click(within(picker).getByRole('button', { name: /Seerunde/ }));
    expect(api.moveRideToRoute).toHaveBeenCalledWith('ride-2', 'r2');
  });

  it('unlinks the planned route label', async () => {
    setup();
    expect(await screen.findByText('Planned: 5SG Waldrunde lang')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Unlink planned' }));
    expect(api.unlinkPlannedRoute).toHaveBeenCalledWith('r1');
  });
});

describe('RidesTab', () => {
  beforeEach(() => {
    vi.mocked(api.getRides).mockResolvedValue([ride({})]);
    vi.mocked(api.getRoutes).mockResolvedValue(routes);
    vi.mocked(api.updateRide).mockResolvedValue(ride({}));
    vi.mocked(api.deleteRide).mockResolvedValue({});
  });

  function setup() {
    const onShowRoute = vi.fn();
    render(
      <RidesTab
        bikeFilter={null}
        selectedRideId={null}
        onSelectRide={vi.fn()}
        onShowRoute={onShowRoute}
      />,
      { wrapper }
    );
    return onShowRoute;
  }

  it('renames a ride from its menu', async () => {
    setup();
    await userEvent.click(await screen.findByRole('button', { name: 'Ride actions' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Rename' }));
    const input = screen.getByLabelText('Ride title');
    await userEvent.clear(input);
    await userEvent.type(input, 'Evening loop{Enter}');
    expect(api.updateRide).toHaveBeenCalledWith('ride-1', { title: 'Evening loop' });
  });

  it('deletes a ride only after confirming', async () => {
    setup();
    await userEvent.click(await screen.findByRole('button', { name: 'Ride actions' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete "Waldrunde #1"?' });
    expect(
      within(dialog).getByText('It is removed from the map and from its route.')
    ).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(api.deleteRide).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Ride actions' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete ride' }));
    expect(api.deleteRide).toHaveBeenCalledWith('ride-1');
  });

  it('changes the bike type and jumps to the route', async () => {
    const onShowRoute = setup();
    await userEvent.selectOptions(await screen.findByLabelText('Bike type'), 'road');
    expect(api.updateRide).toHaveBeenCalledWith('ride-1', { bike_type: 'road' });
    await userEvent.click(screen.getByTitle('Part of route "Waldrunde" (ridden 2×)'));
    expect(onShowRoute).toHaveBeenCalledWith('r1');
  });

  it('switches between outdoor and indoor rides', async () => {
    render(
      <RidesTab
        bikeFilter={null}
        indoorCount={3}
        selectedRideId={null}
        onSelectRide={vi.fn()}
        onShowRoute={vi.fn()}
      />,
      { wrapper }
    );
    await userEvent.click(screen.getByRole('button', { name: 'Indoor 3' }));
    expect(api.getRides).toHaveBeenLastCalledWith(['indoor']);
    await userEvent.click(screen.getByRole('button', { name: 'Outdoor' }));
    expect(await screen.findByText('Waldrunde #1')).toBeInTheDocument();
  });

  it('renders indoor rides without a bike picker or climb', async () => {
    vi.mocked(api.getRides).mockResolvedValue([
      ride({
        id: 'indoor-99',
        title: 'Zwift spin',
        indoor: 1,
        bike_type: null,
        elevation_gain_m: null,
        moving_time_s: null,
        distance_km: 30,
        duration_s: 3600,
        route_id: null,
        route_name: null,
        garmin_activity_id: 99,
      }),
    ]);
    const onSelectRide = vi.fn();
    render(
      <RidesTab
        bikeFilter={null}
        selectedRideId={null}
        onSelectRide={onSelectRide}
        onShowRoute={vi.fn()}
      />,
      { wrapper }
    );
    expect(await screen.findByText('Indoor')).toBeInTheDocument();
    expect(screen.queryByLabelText('Bike type')).not.toBeInTheDocument();
    expect(screen.getByText('30.0 km')).toBeInTheDocument();
    expect(screen.getByText('30.0 km/h')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Zwift spin' }));
    expect(onSelectRide).toHaveBeenCalledWith('indoor-99');
  });
});

describe('Favorites', () => {
  afterEach(() => localStorage.clear());
  beforeEach(() => {
    localStorage.setItem('cycling-archive:favorites-only', 'true');
    vi.mocked(api.getRoutes).mockResolvedValue([
      summary({ id: 'r1', name: 'Waldrunde', ride_count: 4 }),
      summary({ id: 'r2', name: 'Seerunde', stars: null, surface: null, ride_count: 3 }),
      summary({
        id: 'r3',
        name: 'Gipfel',
        stars: 6,
        surface: null,
        ride_count: 1,
        reference_ride_id: 'ride-9',
      }),
    ]);
    vi.mocked(api.mergeRoutes).mockResolvedValue(summary({ id: 'r1' }));
  });

  function setup(selection = { routeId: null as string | null, rideId: null as string | null }) {
    const onSelectRoute = vi.fn();
    const onSelectRide = vi.fn();
    render(
      <RoutesTab
        bikeFilter={null}
        selection={selection}
        onSelectRoute={onSelectRoute}
        onSelectRide={onSelectRide}
      />,
      { wrapper }
    );
    return { onSelectRoute, onSelectRide };
  }

  it('lists only rated routes, grouped by stars', async () => {
    setup();
    const six = await screen.findByRole('region', { name: '6 stars' });
    const five = screen.getByRole('region', { name: '5 stars' });
    expect(within(six).getByText('Gipfel')).toBeInTheDocument();
    expect(within(six).getByText(/ridden once/)).toBeInTheDocument();
    expect(within(five).getByText('Waldrunde')).toBeInTheDocument();
    expect(screen.queryByText('Seerunde')).not.toBeInTheDocument();
  });

  it('opens a repeated route, but selects the ride of a route ridden once', async () => {
    const { onSelectRoute, onSelectRide } = setup();
    await userEvent.click(await screen.findByRole('button', { name: /Waldrunde/ }));
    expect(onSelectRoute).toHaveBeenCalledWith('r1');
    await userEvent.click(screen.getByRole('button', { name: /Gipfel/ }));
    expect(onSelectRide).toHaveBeenCalledWith('ride-9');
    expect(onSelectRoute).toHaveBeenCalledTimes(1);
  });

  it('merges a route ridden once from its row menu, or opens its route page', async () => {
    const { onSelectRoute } = setup();
    await screen.findByRole('region', { name: '6 stars' });
    await userEvent.click(screen.getByRole('button', { name: 'Route actions' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Merge into another route…' }));
    const picker = screen.getByRole('dialog', { name: 'Merge into another route' });
    expect(within(picker).queryByRole('button', { name: /Gipfel/ })).not.toBeInTheDocument();
    await userEvent.click(within(picker).getByRole('button', { name: /Waldrunde/ }));
    const confirm = screen.getByRole('dialog', { name: 'Merge routes?' });
    await userEvent.click(within(confirm).getByRole('button', { name: 'Merge' }));
    expect(api.mergeRoutes).toHaveBeenCalledWith('r3', 'r1');

    await userEvent.click(screen.getByRole('button', { name: 'Route actions' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Open route page' }));
    expect(onSelectRoute).toHaveBeenCalledWith('r3');
  });

  it('filters by surface', async () => {
    setup();
    await screen.findByRole('region', { name: '6 stars' });
    await userEvent.click(screen.getByRole('button', { name: 'Road' }));
    expect(screen.getByText('No routes match the search or filter.')).toBeInTheDocument();
  });
});

describe('MapStyleControl', () => {
  const view: ViewSettings = {
    baseMap: 'dark',
    showHeatmap: true,
    heatmapIntensity: 50,
    heatmapOpacity: 0.8,
    showSpots: true,
    showAllTracks: false,
    trackOpacity: 0.85,
    mapSaturation: 100,
  };

  it('switches the base map and toggles layers', async () => {
    const onChange = vi.fn();
    render(<MapStyleControl view={view} onChange={onChange} spotCount={3} center={null} />);
    await userEvent.click(screen.getByRole('button', { name: 'Map' }));
    expect(screen.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Muted light' }));
    expect(onChange).toHaveBeenCalledWith({ baseMap: 'light' });
    await userEvent.click(screen.getByRole('switch', { name: 'Heatmap' }));
    expect(onChange).toHaveBeenCalledWith({ showHeatmap: false });
    await userEvent.click(screen.getByRole('switch', { name: /All tracks/ }));
    expect(onChange).toHaveBeenCalledWith({ showAllTracks: true });
    expect(screen.getByLabelText('Intensity')).toBeInTheDocument();
    expect(screen.getByLabelText('Map colour')).toBeInTheDocument();
  });
});

describe('Sidebar', () => {
  const stats = (unassigned: number, indoor = 0): Stats => ({
    rides: {
      total: 10,
      total_distance_km: 500,
      total_elevation_m: 4000,
      by_type: { road: 5, gravel: 3, mtb: 2 - unassigned, indoor, unassigned },
    },
    routes: { total: 4, repeated: 2 },
  });
  const sync: SyncStatus = {
    garmin: {
      configured: false,
      running: false,
      next_run_at: null,
      last_run: null,
      last_success_at: null,
      recent_runs: [],
      activities: {},
    },
    hammerhead: {
      configured: false,
      running: false,
      next_run_at: null,
      last_run: null,
      last_success_at: null,
      recent_runs: [],
      activities: {},
      connected: false,
      connected_at: null,
    },
  };

  beforeEach(() => {
    vi.mocked(api.getSuggestions).mockResolvedValue({
      planned_routes: { count: 0, rated: 0, synced_at: null, error: null },
      counts: { strong: 0, weak: 0 },
      groups: [],
    });
    vi.mocked(api.getSyncStatus).mockResolvedValue(sync);
    vi.mocked(api.getRoutes).mockResolvedValue(routes);
    vi.mocked(api.getBikes).mockResolvedValue([]);
  });

  function setup() {
    const onBikeFilterChange = vi.fn();
    const onTabChange = vi.fn();
    render(
      <Sidebar
        tab="routes"
        onTabChange={onTabChange}
        selection={{ routeId: null, rideId: null }}
        onSelectRide={vi.fn()}
        onSelectRoute={vi.fn()}
        onShowRoute={vi.fn()}
        climbId={null}
        onSelectClimb={vi.fn()}
        discoveryUntil={null}
        onDiscoveryChange={vi.fn()}
        bikeFilter={null}
        onBikeFilterChange={onBikeFilterChange}
        onImportClick={vi.fn()}
      />,
      { wrapper }
    );
    return { onBikeFilterChange, onTabChange };
  }

  it('filters the routes to favorites, showing how many there are', async () => {
    vi.mocked(api.getStats).mockResolvedValue(stats(0));
    setup();
    await userEvent.click(await screen.findByRole('button', { name: 'Favorites 1' }));
    expect(screen.getByRole('region', { name: '5 stars' })).toBeInTheDocument();
    expect(screen.queryByText('Seerunde')).not.toBeInTheDocument();
    localStorage.clear();
  });

  it('toggles bike types with counted chips, all on by default', async () => {
    vi.mocked(api.getStats).mockResolvedValue(stats(1));
    const { onBikeFilterChange } = setup();
    const gravel = await screen.findByRole('button', { name: 'Gravel 3' });
    expect(screen.queryByRole('button', { name: /All bikes/ })).not.toBeInTheDocument();
    for (const name of ['Road 5', 'Gravel 3', 'MTB 1', 'Unassigned 1'])
      expect(screen.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(gravel);
    expect(onBikeFilterChange).toHaveBeenLastCalledWith(['road', 'mtb', 'unassigned']);
    await userEvent.click(screen.getByRole('button', { name: 'Unassigned 1' }));
    expect(onBikeFilterChange).toHaveBeenLastCalledWith(['road', 'gravel', 'mtb']);
  });

  it('hides the Unassigned chip when every ride has a bike type', async () => {
    vi.mocked(api.getStats).mockResolvedValue(stats(0));
    setup();
    expect(await screen.findByRole('button', { name: 'Road 5' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Unassigned/ })).not.toBeInTheDocument();
  });

  it('filters the lists by distance and elevation from a collapsed panel', async () => {
    vi.mocked(api.getStats).mockResolvedValue(stats(0));
    vi.mocked(api.getRoutes).mockResolvedValue([
      summary({}),
      summary({ id: 'r2', name: 'Seerunde', stars: null, surface: null, avg_elevation_gain_m: 90 }),
    ]);
    setup();
    expect(await screen.findByText('Seerunde')).toBeInTheDocument();
    expect(screen.queryByLabelText('Minimum elevation')).not.toBeInTheDocument();

    const toggle = screen.getByRole('button', { name: 'Filters' });
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await userEvent.type(screen.getByLabelText('Minimum elevation'), '200');
    expect(screen.queryByText('Seerunde')).not.toBeInTheDocument();
    expect(screen.getByText('Waldrunde')).toBeInTheDocument();

    // Collapsing keeps the filter; the toggle shows it is active.
    await userEvent.click(toggle);
    expect(screen.queryByLabelText('Minimum elevation')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Filters 1' })).toBeInTheDocument();
    expect(screen.queryByText('Seerunde')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Filters 1' }));
    await userEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByText('Seerunde')).toBeInTheDocument();
  });

  it('keeps the sync details in the Sources popover', async () => {
    vi.mocked(api.getStats).mockResolvedValue(stats(0));
    setup();
    await userEvent.click(await screen.findByRole('button', { name: 'Sources' }));
    expect(await screen.findByText(/Garmin sync off/)).toBeInTheDocument();
  });

  it('offers a review of suggested names above the routes', async () => {
    vi.mocked(api.getStats).mockResolvedValue(stats(0));
    vi.mocked(api.getSuggestions).mockResolvedValue({
      planned_routes: { count: 9, rated: 4, synced_at: null, error: null },
      counts: { strong: 2, weak: 0 },
      groups: [],
    });
    const { onTabChange } = setup();
    await userEvent.click(
      await screen.findByRole('button', { name: '2 name suggestions from Hammerhead' })
    );
    expect(onTabChange).toHaveBeenCalledWith('suggestions');
  });

  it('opens the Bikes tab from the garage strip and shows due reminders on the tab', async () => {
    vi.mocked(api.getStats).mockResolvedValue(stats(0));
    const bike: Bike = {
      id: 1,
      name: 'Gravel bike',
      category: 'gravel',
      wax_interval_km: 200,
      measure_interval_km: 1000,
      replace_at_pct: 0.5,
      retired_at: null,
      created_at: '2026-11-01T10:00:00.000Z',
      status: {
        wax: { since: '2026-11-10T10:00:00.000Z', km: 170, share: 0.85, interval_km: 200 },
        chain: {
          installed_at: '2026-06-01T10:00:00.000Z',
          km: 1500,
          last_reading: null,
          km_since_measure: 500,
          remaining_km_estimate: null,
        },
      },
      unassigned_rides: 0,
      open_tasks: [
        {
          id: 'wax-1-3',
          bike_id: 1,
          kind: 'wax',
          title: 'Wax chain – Gravel bike',
          notes: '',
          status: 'open',
          created_at: '2026-11-20T10:00:00.000Z',
          closed_at: null,
        },
      ],
      events: [],
    };
    vi.mocked(api.getBikes).mockResolvedValue([bike]);
    const onTabChange = vi.fn();
    render(
      <Sidebar
        tab="routes"
        onTabChange={onTabChange}
        selection={{ routeId: null, rideId: null }}
        onSelectRide={vi.fn()}
        onSelectRoute={vi.fn()}
        onShowRoute={vi.fn()}
        climbId={null}
        onSelectClimb={vi.fn()}
        discoveryUntil={null}
        onDiscoveryChange={vi.fn()}
        bikeFilter={null}
        onBikeFilterChange={vi.fn()}
        onImportClick={vi.fn()}
      />,
      { wrapper }
    );
    expect(await screen.findByRole('tab', { name: 'Bikes 1' })).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: /Gravel bike/ }));
    expect(onTabChange).toHaveBeenCalledWith('bikes');
  });
});

describe('Ride ideas', () => {
  it('selects an idea on the map, then opens its route', async () => {
    localStorage.clear();
    vi.mocked(api.getIdeas).mockResolvedValue({
      wind: null,
      ideas: [{ route: routes[0]!, minutes: null, reasons: ['headwind on the way home'] }],
    });
    const onSelectRoute = vi.fn();
    const onShowRoute = vi.fn();
    const props = { onBack: vi.fn(), onSelectRoute, onShowRoute };
    const { rerender } = render(<IdeasTab selectedRouteId={null} {...props} />, { wrapper });
    await userEvent.click(await screen.findByRole('button', { name: /Waldrunde/ }));
    expect(onSelectRoute).toHaveBeenCalledWith('r1');
    rerender(<IdeasTab selectedRouteId="r1" {...props} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Open route' }));
    expect(onShowRoute).toHaveBeenCalledWith('r1');
  });
});

describe('Climbs', () => {
  const climb: ClimbDetail = {
    id: 7,
    name: 'Hausberg',
    length_m: 2000,
    gain_m: 120,
    ride_count: 2,
    best_s: 362,
    last_ridden: '2025-06-01',
    line: [],
    efforts: [
      {
        ride_id: 'ride-2',
        from_m: 900,
        duration_s: 362,
        normalized_power_w: 285,
        avg_hr: 168,
        title: 'Abendrunde',
        bike_type: 'road',
        date: '2025-06-01',
      },
      {
        ride_id: 'ride-1',
        from_m: 5000,
        duration_s: 418,
        normalized_power_w: null,
        avg_hr: null,
        title: 'Waldrunde',
        bike_type: 'gravel',
        date: '2025-05-01',
      },
    ],
  };
  const props = () => ({
    bikeFilter: null,
    selectedRideId: null,
    onBack: vi.fn(),
    onSelectClimb: vi.fn(),
    onSelectRide: vi.fn(),
  });

  it('sorts the list and opens a climb', async () => {
    const steep = { ...climb, id: 8, name: 'Rampe', gain_m: 200, ride_count: 1 };
    vi.mocked(api.getClimbs).mockResolvedValue([climb, steep]);
    const p = props();
    render(<ClimbsTab climbId={null} {...p} />, { wrapper });
    const names = () => screen.getAllByText(/Hausberg|Rampe/).map((e) => e.textContent);
    await screen.findByText('Hausberg');
    expect(names()).toEqual(['Hausberg', 'Rampe']);
    await userEvent.selectOptions(screen.getByLabelText('Sort climbs'), 'Steepest');
    expect(names()).toEqual(['Rampe', 'Hausberg']);
    await userEvent.click(screen.getByText('Rampe'));
    expect(p.onSelectClimb).toHaveBeenCalledWith(8);
  });

  it('shows every time up a climb, selects its ride and renames it', async () => {
    vi.mocked(api.getClimbs).mockResolvedValue([climb]);
    vi.mocked(api.getClimb).mockResolvedValue(climb);
    vi.mocked(api.renameClimb).mockResolvedValue({ ...climb, name: 'Wand' });
    const p = props();
    render(<ClimbsTab climbId={7} {...p} />, { wrapper });
    const times = await screen.findAllByText(/^\d+:\d\d$/, { selector: 'ol *' });
    expect(times.map((t) => t.textContent)).toEqual(['6:02', '6:58']);
    const rows = screen.getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('NP 285 Wavg 168 bpm');
    expect(rows[1]).not.toHaveTextContent('NP');
    await userEvent.click(screen.getByText('Abendrunde'));
    expect(p.onSelectRide).toHaveBeenCalledWith('ride-2');
    await userEvent.click(screen.getByRole('button', { name: 'Rename' }));
    await userEvent.clear(screen.getByLabelText('Climb name'));
    await userEvent.type(screen.getByLabelText('Climb name'), 'Wand{Enter}');
    expect(api.renameClimb).toHaveBeenCalledWith(7, 'Wand');
    expect(await screen.findByRole('heading', { name: 'Wand' })).toBeInTheDocument();
  });
});

describe('Years', () => {
  it('shows the year of the month on the map and lets both be changed', async () => {
    const year = (y: number, km: number) => ({
      year: y,
      rides: 3,
      km,
      climbed_m: 1500,
      new_km: 40,
      months: Array.from({ length: 12 }, (_, i) => ({ km: i === 5 ? km : 0, new_km: 40 })),
      longest: { id: `long-${y}`, title: `Tour ${y}`, date: `${y}-06-01`, km: 120 },
    });
    vi.mocked(api.getYears).mockResolvedValue({
      years: [year(2025, 3210), year(2024, 2100)],
      discovery: [
        [47, 9, 2024 * 12 + 5],
        [47, 9.1, 2025 * 12 + 5],
      ],
    });
    const onUntilChange = vi.fn();
    const onSelectRide = vi.fn();
    const props = { bikeFilter: null, onUntilChange, onBack: vi.fn(), onSelectRide };
    const { rerender } = render(<YearsTab until={null} {...props} />, { wrapper });
    const review = await screen.findByRole('region', { name: 'Year 2025' });
    expect(review).toHaveTextContent('3,210');
    expect(screen.getByText('Jun 2025: 3,210 km, 40 km on new roads')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Longest ride/ }));
    expect(onSelectRide).toHaveBeenCalledWith('long-2025');
    await userEvent.click(screen.getByRole('button', { name: '2024' }));
    expect(onUntilChange).toHaveBeenLastCalledWith(2024 * 12 + 11);
    fireEvent.change(screen.getByLabelText('Month on the map'), {
      target: { value: String(2024 * 12 + 8) },
    });
    expect(onUntilChange).toHaveBeenLastCalledWith(2024 * 12 + 8);
    rerender(<YearsTab until={2024 * 12 + 11} {...props} />);
    expect(await screen.findByRole('region', { name: 'Year 2024' })).toBeInTheDocument();
  });
});
