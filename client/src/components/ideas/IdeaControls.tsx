import { Wind } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Ideas } from '../../api';
import { BIKE, BIKE_TYPES } from '../../domain';
import { compassPoint } from '../../format';
import { BikeDot } from '../ui/badges';
import { cx } from '../ui/cx';
import type { IdeaSettings } from './useIdeas';

const CHOICES = {
  minutes: [60, 90, 120, 180, 240, 300],
  km: [20, 35, 50, 70, 100, 130],
} as const;
const UNIT = { minutes: 'h', km: 'km' } as const;

/** How long or how far, on which bike: one tap each. */
export function IdeaControls({
  settings,
  onChange,
  wind,
  large = false,
}: {
  settings: IdeaSettings;
  onChange(patch: Partial<IdeaSettings>): void;
  wind: Ideas['wind'] | undefined;
  /** Finger-sized targets for the phone. */
  large?: boolean;
}) {
  const { by } = settings;
  const option = (key: string | number, on: boolean, onClick: () => void, children: ReactNode) => (
    <button
      key={key}
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cx(
        'tnum inline-flex items-center justify-center gap-1.5 rounded-md border font-medium transition-colors',
        large ? 'h-10 min-w-11 px-3 text-sm' : 'h-7 min-w-8 px-2 text-xs',
        on ? 'border-line-strong bg-active text-fg' : 'border-line text-muted hover:text-fg'
      )}
    >
      {children}
    </button>
  );
  return (
    <div className={large ? 'space-y-3' : 'space-y-2'}>
      <div className="flex items-center gap-1.5">
        <div role="group" aria-label="Plan by" className="flex gap-1.5">
          {option('minutes', by === 'minutes', () => onChange({ by: 'minutes' }), 'Time')}
          {option('km', by === 'km', () => onChange({ by: 'km' }), 'Distance')}
        </div>
        {wind && (
          <span
            className={cx(
              'tnum ml-auto inline-flex items-center gap-1.5 text-muted',
              large ? 'text-sm' : 'text-xs'
            )}
          >
            <Wind aria-hidden className="size-4" />
            {wind.speed_kmh} km/h from {compassPoint(wind.from_deg)}
          </span>
        )}
      </div>
      <div
        role="group"
        aria-label={by === 'km' ? 'Distance in km' : 'Time in hours'}
        className="flex flex-wrap items-center gap-1.5"
      >
        {CHOICES[by].map((v) =>
          option(v, settings[by] === v, () => onChange({ [by]: v }), by === 'km' ? v : v / 60)
        )}
        <span className="text-xs text-faint">{UNIT[by]}</span>
      </div>
      <div role="group" aria-label="Bike" className="flex flex-wrap gap-1.5">
        {option('any', settings.bike === null, () => onChange({ bike: null }), 'Any bike')}
        {BIKE_TYPES.map((t) =>
          option(
            t,
            settings.bike === t,
            () => onChange({ bike: t }),
            <>
              <BikeDot type={t} />
              {BIKE[t].label}
            </>
          )
        )}
      </div>
    </div>
  );
}
