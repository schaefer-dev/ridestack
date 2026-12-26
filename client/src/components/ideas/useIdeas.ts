import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { getIdeas, type Idea } from '../../api';
import type { BikeType } from '../../domain';
import { formatDuration } from '../../format';
import { qk } from '../../queryKeys';
import { usePersistentState } from '../../usePersistentState';

export interface IdeaSettings {
  by: 'minutes' | 'km';
  minutes: number;
  km: number;
  bike: BikeType | null;
}

const DEFAULT_SETTINGS: IdeaSettings = { by: 'minutes', minutes: 120, km: 50, bike: null };

/** Ride ideas for the remembered time or distance and bike. */
export function useIdeas(enabled = true) {
  const [settings, setSettings] = usePersistentState<IdeaSettings>('ideas', DEFAULT_SETTINGS);
  const params = {
    [settings.by]: settings[settings.by],
    ...(settings.bike ? { bike_type: settings.bike } : {}),
  };
  const query = useQuery({
    queryKey: qk.ideas(params),
    queryFn: () => getIdeas(params),
    placeholderData: keepPreviousData,
    enabled,
  });
  const change = (patch: Partial<IdeaSettings>) => setSettings((s) => ({ ...s, ...patch }));
  return { settings, change, query };
}

/** "About 2:10 h, headwind out, tailwind home" */
export function ideaNote(idea: Idea): string {
  const time = formatDuration(idea.minutes === null ? null : idea.minutes * 60);
  const text = [time && `about ${time}`, ...idea.reasons].filter(Boolean).join(', ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}
