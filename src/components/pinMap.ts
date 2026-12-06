import { Map as MapLibre, Marker, setWorkerUrl } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import type { LatLon } from '../lib/types';

setWorkerUrl(workerUrl);

/** A street-level map for dropping a pin, with a dashed ring on the postcode's middle. */
export function makePinMap(el: HTMLElement, centre: LatLon, postcode: LatLon, onReady: () => void): MapLibre {
  const map = new MapLibre({
    container: el,
    style: 'https://tiles.openfreemap.org/styles/liberty',
    center: [centre.lon, centre.lat],
    zoom: 17,
    attributionControl: { compact: true },
    dragRotate: false,
    pitchWithRotate: false,
  });
  map.touchZoomRotate.disableRotation();
  const ring = document.createElement('div');
  ring.className = 'pin-ring';
  new Marker({ element: ring }).setLngLat([postcode.lon, postcode.lat]).addTo(map);
  map.once('load', () => {
    // Keep the credit to a small (i) button, so it does not cover the map.
    el.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
    onReady();
  });
  return map;
}
