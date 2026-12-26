/** GPX export of a ride's line, for planning it again on a head unit. */
import { simplify } from '../geo/geo.ts';
import type { TrackPoint } from './codec.ts';

/** Well below what a turn needs, but drops most points of a 1 Hz recording. */
const TOLERANCE_M = 3;

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
};
const escapeXml = (s: string) => s.replace(/[&<>"]/g, (c) => ESCAPES[c]!);

/** Position and elevation only: when it was ridden is nobody else's business. */
export function buildGpx(name: string, track: readonly TrackPoint[]): string {
  const points = simplify(track, TOLERANCE_M).map((p) => {
    const ele = p.ele === null ? '' : `<ele>${p.ele.toFixed(1)}</ele>`;
    return `<trkpt lat="${p.lat.toFixed(6)}" lon="${p.lng.toFixed(6)}">${ele}</trkpt>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Ridestack" xmlns="http://www.topografix.com/GPX/1/1">
<trk><name>${escapeXml(name)}</name><trkseg>
${points.join('\n')}
</trkseg></trk>
</gpx>
`;
}
