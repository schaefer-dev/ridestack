import { Star } from 'lucide-react';
import type { RouteSurface } from '../../domain';
import { MAX_STARS, SURFACE_LABEL } from '../../domain';
import { useRateRoute } from '../useRateRoute';
import { cx } from './cx';

const SURFACES = Object.keys(SURFACE_LABEL) as RouteSurface[];

/** Stars and surface of a route, set with one tap; tapping the current value clears it. */
export function RatingEditor({
  route,
  large = false,
}: {
  route: { id: string; stars: number | null; surface: RouteSurface | null };
  /** Finger-sized targets for the phone. */
  large?: boolean;
}) {
  const rate = useRateRoute(route.id);
  const stars = route.stars ?? 0;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <div role="group" aria-label="Rating" className="-ml-1 flex">
        {Array.from({ length: MAX_STARS }, (_, i) => i + 1).map((n) => (
          <button
            key={n}
            type="button"
            aria-label={`${n} star${n === 1 ? '' : 's'}`}
            aria-pressed={n === stars}
            onClick={() => rate({ stars: n === stars ? null : n })}
            className={cx(
              'inline-flex items-center justify-center rounded-sm transition-colors',
              large ? 'h-11 w-9' : 'size-6',
              n <= stars ? 'text-heat-3' : 'text-line-strong hover:text-heat-3/60'
            )}
          >
            <Star
              aria-hidden
              className={cx(large ? 'size-6' : 'size-4', n <= stars && 'fill-current')}
            />
          </button>
        ))}
      </div>
      <div role="group" aria-label="Surface" className="flex gap-1">
        {SURFACES.map((s) => {
          const on = route.surface === s;
          return (
            <button
              key={s}
              type="button"
              aria-pressed={on}
              onClick={() => rate({ surface: on ? null : s })}
              className={cx(
                'rounded-sm border font-medium transition-colors',
                large ? 'h-9 px-3 text-sm' : 'h-6 px-2 text-2xs',
                on ? 'border-line-strong bg-active text-fg' : 'border-line text-faint hover:text-fg'
              )}
            >
              {SURFACE_LABEL[s]}
            </button>
          );
        })}
      </div>
    </div>
  );
}
