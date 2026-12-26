import type { RouteSummary } from '../../api';
import { BIKE, type BikeType } from '../../domain';
import { formatElevation, formatKm, formatRelative } from '../../format';
import { usePreviewHandlers } from '../../preview';
import { BikeDot, RideCount, RouteName } from '../ui/badges';
import { Metrics } from '../ui/Metrics';

export function BikeDots({ bikeTypes }: { bikeTypes: string | null }) {
  const types = (bikeTypes ?? '').split(',').filter((t): t is BikeType => t in BIKE);
  return (
    <span className="flex shrink-0 gap-1" title={types.map((t) => BIKE[t].label).join(', ')}>
      {types.map((t) => (
        <BikeDot key={t} type={t} />
      ))}
    </span>
  );
}

export function RouteRow({
  route,
  maxCount,
  onSelect,
}: {
  route: RouteSummary;
  maxCount: number;
  onSelect(): void;
}) {
  const preview = usePreviewHandlers({ kind: 'route', id: route.id });
  return (
    <button
      {...preview}
      onClick={onSelect}
      className="w-full rounded-md px-3 py-2.5 text-left transition-colors hover:bg-raised"
    >
      <span className="flex items-center gap-2">
        <RouteName
          name={route.name}
          stars={route.stars}
          surface={route.surface}
          className="flex-1 text-sm font-medium text-fg"
        />
        <BikeDots bikeTypes={route.bike_types} />
        {route.ride_count > 1 && <RideCount count={route.ride_count} max={maxCount} />}
      </span>
      {route.planned_route_name && (
        <span className="mt-0.5 block truncate text-xs text-signal/80">
          Planned: {route.planned_route_name}
        </span>
      )}
      <Metrics
        className="mt-1"
        items={[
          formatKm(route.avg_distance_km, 0),
          formatElevation(route.avg_elevation_gain_m),
          route.last_ridden && `last ${formatRelative(route.last_ridden)}`,
        ]}
      />
    </button>
  );
}
