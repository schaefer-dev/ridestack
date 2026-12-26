import L from 'leaflet';
import 'leaflet.heat';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useMap } from 'react-leaflet';
import type { HeatPoint } from '../../api';
import type { MapTone } from './basemaps';
import { fillGaps, GAP_ZOOM, heatOptions, heatZoomOptions } from './heat';

interface Props {
  points: HeatPoint[];
  /** 10..100: higher makes rarely ridden roads more visible. */
  intensity: number;
  opacity: number;
  tone: MapTone;
}

/**
 * leaflet.heat wrapper. The layer is created once; data, options and opacity are updated in
 * place instead of rebuilding the layer (and re-mapping all points) on every change.
 */
export default function HeatmapLayer({ points, intensity, opacity, tone }: Props) {
  const map = useMap();
  const layerRef = useRef<L.HeatLayer | null>(null);
  const [close, setClose] = useState(() => map.getZoom() >= GAP_ZOOM);
  const drawn = useMemo(() => (close ? fillGaps(points) : points), [close, points]);
  const { pointIntensity, max, minOpacity, gradient } = heatOptions(intensity, tone);

  useEffect(() => {
    const layer = L.heatLayer([], heatZoomOptions(map.getZoom()));
    layer.addTo(map);
    layer._canvas?.classList.add('leaflet-heatmap-layer');
    layerRef.current = layer;
    const onZoom = () => {
      layer.setOptions(heatZoomOptions(map.getZoom()));
      setClose(map.getZoom() >= GAP_ZOOM);
    };
    map.on('zoomend', onZoom);
    return () => {
      map.off('zoomend', onZoom);
      // leaflet.heat redraws on the next animation frame and crashes if the layer is gone by then.
      if (layer._frame) L.Util.cancelAnimFrame(layer._frame);
      map.removeLayer(layer);
      layerRef.current = null;
    };
  }, [map]);

  useEffect(() => {
    layerRef.current?.setLatLngs(drawn.map(([lat, lng, n]) => [lat, lng, n * pointIntensity]));
  }, [drawn, pointIntensity]);

  // The gradient object is rebuilt every render; its inputs are what matter.
  const gradientKey = JSON.stringify(gradient);
  useEffect(() => {
    layerRef.current?.setOptions({ max, minOpacity, gradient: JSON.parse(gradientKey) });
  }, [max, minOpacity, gradientKey]);

  useEffect(() => {
    const canvas = layerRef.current?._canvas;
    if (canvas) L.DomUtil.setOpacity(canvas, opacity);
  }, [opacity]);

  return null;
}
