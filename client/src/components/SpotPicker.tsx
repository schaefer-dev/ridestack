import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MapPin } from 'lucide-react';
import { useState } from 'react';
import { createSpot, errorMessage, type LatLngTuple } from '../api';
import { SPOT_COLOR, SPOT_TAGS } from '../domain';
import { qk } from '../queryKeys';
import { useToast } from './Toast';
import { cx } from './ui/cx';

/** "Mark this spot": one tap opens the tags, a second one saves the spot. */
export function SpotPicker({
  point,
  snapM,
  large = false,
}: {
  point: LatLngTuple;
  /** The spot moves onto the closest ridden road within this distance. */
  snapM: number;
  large?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const toast = useToast();
  const create = useMutation({
    mutationFn: (tag: string) => createSpot({ lat: point[0], lng: point[1], tag, snap_m: snapM }),
    onSuccess: () => {
      setOpen(false);
      toast.show('Spot marked', 'success');
      return queryClient.invalidateQueries({ queryKey: qk.spots() });
    },
    onError: (e) => toast.show(errorMessage(e), 'error'),
  });

  const size = large ? 'h-10 px-3 text-sm' : 'h-7 px-2 text-xs';
  if (!open)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cx(
          'inline-flex items-center gap-1.5 rounded-md border border-line font-medium text-muted transition-colors hover:bg-raised hover:text-fg',
          size
        )}
      >
        <MapPin aria-hidden className="size-3.5" />
        Mark this spot
      </button>
    );
  return (
    <div role="group" aria-label="What is here?" className="flex flex-wrap gap-1.5">
      {SPOT_TAGS.map((t) => (
        <button
          key={t.value}
          type="button"
          disabled={create.isPending}
          onClick={() => create.mutate(t.value)}
          className={cx(
            'inline-flex items-center gap-1.5 rounded-md border border-line text-fg transition-colors hover:bg-raised active:bg-active disabled:opacity-50',
            size
          )}
        >
          <span
            aria-hidden
            className="size-2 rounded-full"
            style={{ backgroundColor: SPOT_COLOR[t.kind] }}
          />
          {t.label}
        </button>
      ))}
    </div>
  );
}
