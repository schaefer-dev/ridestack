import { ExternalLink, GitMerge, Star } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { RouteSummary } from '../../api';
import { formatDate, formatElevation, formatKm } from '../../format';
import { usePreviewHandlers } from '../../preview';
import { RouteName } from '../ui/badges';
import { cx } from '../ui/cx';
import { Menu } from '../ui/Menu';
import { Metrics } from '../ui/Metrics';
import RoutePicker from '../ui/RoutePicker';
import type { FavoriteGroup } from './favorites';
import { BikeDots, RouteRow } from './RouteRow';
import { mergeTargets, useMergeRoute } from './useMergeRoute';

/**
 * Rated routes grouped by stars, best first. A route ridden several times opens its page; one
 * ridden once is shown and selected as that ride.
 */
export default function FavoriteList({
  groups,
  allRoutes,
  maxCount,
  selectedRideId,
  onSelectRoute,
  onSelectRide,
}: {
  groups: FavoriteGroup[];
  allRoutes: RouteSummary[];
  maxCount: number;
  selectedRideId: string | null;
  onSelectRoute(routeId: string): void;
  onSelectRide(rideId: string | null): void;
}) {
  // A route ridden once has no route page row here, so its merge is offered from the row menu.
  const [mergeSource, setMergeSource] = useState<RouteSummary | null>(null);
  const merge = useMergeRoute(() => onSelectRide(null));
  const mergeOptions = useMemo(
    () => (mergeSource ? mergeTargets(allRoutes, mergeSource.id) : []),
    [allRoutes, mergeSource]
  );

  return (
    <>
      {groups.map((group) => (
        <section key={group.stars} aria-label={`${group.stars} stars`} className="mb-2">
          <h3 className="flex items-center gap-1.5 px-3 pt-2 pb-1 text-xs font-medium text-muted">
            <span className="flex text-heat-3" aria-hidden>
              {Array.from({ length: group.stars }, (_, i) => (
                <Star key={i} className="size-3 fill-current" />
              ))}
            </span>
            {group.stars} stars
            <span className="tnum text-faint">{group.routes.length}</span>
          </h3>
          {group.routes.map((r) =>
            r.ride_count > 1 || !r.reference_ride_id ? (
              <RouteRow
                key={r.id}
                route={r}
                maxCount={maxCount}
                onSelect={() => onSelectRoute(r.id)}
              />
            ) : (
              <SingleRideRow
                key={r.id}
                route={r}
                selected={selectedRideId === r.reference_ride_id}
                onSelect={() =>
                  onSelectRide(selectedRideId === r.reference_ride_id ? null : r.reference_ride_id)
                }
                onOpenRoute={() => onSelectRoute(r.id)}
                onMerge={() => setMergeSource(r)}
              />
            )
          )}
        </section>
      ))}
      {mergeSource && (
        <RoutePicker
          title="Merge into another route"
          routes={mergeOptions}
          onPick={(id) => {
            const target = mergeOptions.find((r) => r.id === id);
            setMergeSource(null);
            if (target) void merge.askMerge(mergeSource, target);
          }}
          onClose={() => setMergeSource(null)}
        />
      )}
    </>
  );
}

/**
 * A favourite ridden only once: selecting it selects that ride, no route page needed. The menu
 * still reaches the route page and merging (e.g. a ride the matcher didn't group).
 */
function SingleRideRow({
  route,
  selected,
  onSelect,
  onOpenRoute,
  onMerge,
}: {
  route: RouteSummary;
  selected: boolean;
  onSelect(): void;
  onOpenRoute(): void;
  onMerge(): void;
}) {
  const preview = usePreviewHandlers(
    route.reference_ride_id ? { kind: 'ride', id: route.reference_ride_id } : null
  );
  return (
    <div
      {...preview}
      className={cx(
        'group relative flex items-start gap-1 rounded-md pr-1.5 transition-colors',
        selected ? 'bg-active' : 'hover:bg-raised'
      )}
    >
      {selected && (
        <span aria-hidden className="absolute top-2 bottom-2 left-0 w-0.5 rounded-full bg-signal" />
      )}
      <button
        onClick={onSelect}
        aria-pressed={selected}
        className="min-w-0 flex-1 py-2.5 pl-3 text-left"
      >
        <span className="flex items-center gap-2">
          <RouteName
            name={route.name}
            stars={route.stars}
            surface={route.surface}
            className="flex-1 text-sm font-medium text-fg"
          />
          <BikeDots bikeTypes={route.bike_types} />
        </span>
        <Metrics
          className="mt-1"
          items={[
            formatKm(route.avg_distance_km, 0),
            formatElevation(route.avg_elevation_gain_m),
            `ridden once, ${formatDate(route.last_ridden)}`,
          ]}
        />
      </button>
      <Menu
        label="Route actions"
        className="mt-2 opacity-60 group-hover:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100"
        items={[
          { label: 'Open route page', icon: <ExternalLink />, onSelect: onOpenRoute },
          { label: 'Merge into another route…', icon: <GitMerge />, onSelect: onMerge },
        ]}
      />
    </div>
  );
}
