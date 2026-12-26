import type { Ideas } from '../api';
import { IdeaControls } from '../components/ideas/IdeaControls';
import type { IdeaSettings } from '../components/ideas/useIdeas';

/** Time or distance and bike for the ride ideas, above the list of suggestions. */
export function IdeasHeader(props: {
  settings: IdeaSettings;
  onChange(patch: Partial<IdeaSettings>): void;
  wind: Ideas['wind'] | undefined;
}) {
  return (
    <div className="border-b border-line px-4 pb-3">
      <h2 className="mb-3 text-xl font-semibold">What to ride today?</h2>
      <IdeaControls {...props} large />
    </div>
  );
}
