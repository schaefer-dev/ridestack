import { Download, Share } from 'lucide-react';
import { errorMessage, getRouteGpx, routeGpxUrl } from '../../api';
import { useToast } from '../Toast';
import { cx } from './cx';

/**
 * Downloads a route for a head unit. With `share` it opens the system share sheet where the
 * browser has one (only over HTTPS), and downloads otherwise.
 */
export function GpxButton({
  route,
  share = false,
}: {
  route: { id: string; name: string | null };
  share?: boolean;
}) {
  const toast = useToast();
  const canShare = share && typeof navigator.canShare === 'function';
  const onShare = async () => {
    try {
      const file = new File([await getRouteGpx(route.id)], `${route.name ?? 'Route'}.gpx`, {
        type: 'application/gpx+xml',
      });
      if (navigator.canShare({ files: [file] })) await navigator.share({ files: [file] });
      else window.location.assign(routeGpxUrl(route.id));
    } catch (e) {
      // Closing the share sheet is not an error.
      if ((e as Error).name !== 'AbortError') toast.show(errorMessage(e), 'error');
    }
  };
  const className = cx(
    'inline-flex shrink-0 items-center justify-center rounded-md border border-line bg-raised font-medium text-fg transition-colors hover:border-line-strong hover:bg-active',
    share ? 'h-9 gap-2 px-3 text-sm' : 'h-7 gap-1.5 px-2.5 text-xs'
  );
  if (canShare)
    return (
      <button type="button" onClick={onShare} className={className}>
        <Share aria-hidden className="size-4" />
        Share GPX
      </button>
    );
  return (
    <a
      href={routeGpxUrl(route.id)}
      download
      title="For planning it on a head unit. Contains the full line including its start."
      className={className}
    >
      <Download aria-hidden className={share ? 'size-4' : 'size-3.5'} />
      GPX
    </a>
  );
}
