import { ChevronLeft, Compass } from 'lucide-react';
import type { Idea } from '../../api';
import { formatElevation, formatKm, formatRelative } from '../../format';
import { usePreviewHandlers } from '../../preview';
import { RouteName } from '../ui/badges';
import { Button } from '../ui/Button';
import { cx } from '../ui/cx';
import { GpxButton } from '../ui/GpxButton';
import { Metrics } from '../ui/Metrics';
import { EmptyState, SkeletonRows } from '../ui/states';
import { IdeaControls } from './IdeaControls';
import { ideaNote, useIdeas } from './useIdeas';

/** "What to ride today": three of the rated routes for the time or distance at hand. */
export default function IdeasTab({
  selectedRouteId,
  onBack,
  onSelectRoute,
  onShowRoute,
}: {
  selectedRouteId: string | null;
  onBack(): void;
  onSelectRoute(routeId: string | null): void;
  onShowRoute(routeId: string): void;
}) {
  const { settings, change, query } = useIdeas();
  const { data, isLoading, isError } = query;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="space-y-2.5 border-b border-line p-3">
        <Button
          variant="ghost"
          size="sm"
          onClick={onBack}
          icon={<ChevronLeft aria-hidden className="size-4" />}
          className="-my-1 -ml-1"
        >
          Routes
        </Button>
        <h2 className="text-lg font-semibold tracking-tight">What to ride today?</h2>
        <IdeaControls settings={settings} onChange={change} wind={data?.wind} />
      </div>
      <div className="flex-1 space-y-2 overflow-y-auto p-2">
        {isLoading && <SkeletonRows rows={3} />}
        {isError && <EmptyState tone="danger">Could not load ideas.</EmptyState>}
        {data?.ideas.length === 0 && (
          <EmptyState icon={<Compass />}>
            None of your rated routes near home fits. Try another time or bike, or give more routes
            stars.
          </EmptyState>
        )}
        {data?.ideas.map((idea) => (
          <IdeaCard
            key={idea.route.id}
            idea={idea}
            selected={selectedRouteId === idea.route.id}
            onSelect={() => onSelectRoute(selectedRouteId === idea.route.id ? null : idea.route.id)}
            onOpen={() => onShowRoute(idea.route.id)}
          />
        ))}
      </div>
    </div>
  );
}

function IdeaCard({
  idea,
  selected,
  onSelect,
  onOpen,
}: {
  idea: Idea;
  selected: boolean;
  onSelect(): void;
  onOpen(): void;
}) {
  const { route } = idea;
  const preview = usePreviewHandlers({ kind: 'route', id: route.id });
  return (
    <div
      className={cx(
        'rounded-lg border',
        selected ? 'border-line-strong bg-active' : 'border-line bg-raised/40'
      )}
    >
      <button
        {...preview}
        type="button"
        aria-pressed={selected}
        onClick={onSelect}
        className="w-full rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-raised"
      >
        <RouteName
          name={route.name}
          stars={route.stars}
          surface={route.surface}
          className="text-sm font-medium text-fg"
        />
        <Metrics
          className="mt-1"
          items={[
            formatKm(route.avg_distance_km, 0),
            formatElevation(route.avg_elevation_gain_m),
            route.last_ridden && `last ${formatRelative(route.last_ridden)}`,
          ]}
        />
        <span className="mt-1 block text-xs text-signal/80">{ideaNote(idea)}</span>
      </button>
      {selected && (
        <div className="flex gap-2 px-3 pb-3">
          <Button size="sm" onClick={onOpen}>
            Open route
          </Button>
          <GpxButton route={route} />
        </div>
      )}
    </div>
  );
}
