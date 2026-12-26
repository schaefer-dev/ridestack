/**
 * Stacking order (z-index): tiles < heatmap (overlay 400) < all tracks (401) < route (402)
 * < selected ride (405) < deviations (406) < spots (410) < hover preview (415) < points (420)
 * < popups.
 */
export const PANES = {
  tracks: { name: 'tracksPane', zIndex: 401 },
  route: { name: 'routePane', zIndex: 402 },
  ride: { name: 'ridePane', zIndex: 405 },
  deviation: { name: 'deviationPane', zIndex: 406 },
  spots: { name: 'spotsPane', zIndex: 410 },
  preview: { name: 'previewPane', zIndex: 415 },
  points: { name: 'pointsPane', zIndex: 420 },
} as const;
