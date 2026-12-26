import { CircleMarker, Popup } from 'react-leaflet';
import type { Spot } from '../../api';
import { spotTag, SPOT_COLOR } from '../../domain';
import { formatDate } from '../../format';
import { POINT_COLORS } from './colors';
import { PANES } from './panes';

/** Marked spots; a click opens what was noted there. */
export function SpotsLayer({
  spots,
  radius = 7,
  onDelete,
}: {
  spots: Spot[];
  radius?: number;
  /** Desktop only. */
  onDelete?(spot: Spot): void;
}) {
  return (
    <>
      {spots.map((s) => {
        const tag = spotTag(s.tag);
        return (
          <CircleMarker
            key={s.id}
            center={[s.lat, s.lng]}
            radius={radius}
            pane={PANES.spots.name}
            pathOptions={{
              color: POINT_COLORS.casing,
              weight: 2,
              fillColor: SPOT_COLOR[tag.kind],
              fillOpacity: 1,
            }}
            // Keep the click on the spot; don't also ask for the rides here.
            bubblingMouseEvents={false}
          >
            <Popup>
              <div className="pr-4 font-semibold">{tag.label}</div>
              {s.note && <p className="mt-1 whitespace-pre-line">{s.note}</p>}
              <div className="mt-1 text-xs text-muted">Marked {formatDate(s.created_at)}</div>
              {onDelete && (
                <button
                  type="button"
                  onClick={() => onDelete(s)}
                  className="mt-2 text-xs font-medium text-danger hover:underline"
                >
                  Delete spot
                </button>
              )}
            </Popup>
          </CircleMarker>
        );
      })}
    </>
  );
}
