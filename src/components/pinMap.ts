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

/** A compact map showing an EV charging check-in pin. */
export function makeChargeMap(el: HTMLElement, at: LatLon, onReady: () => void): MapLibre {
  const map = new MapLibre({
    container: el,
    style: 'https://tiles.openfreemap.org/styles/liberty',
    center: [at.lon, at.lat],
    zoom: 16,
    attributionControl: { compact: true },
    dragRotate: false,
    pitchWithRotate: false,
  });
  map.touchZoomRotate.disableRotation();
  const pin = document.createElement('div');
  pin.className = 'charge-pin';
  pin.innerHTML =
    '<svg width="34" height="42" viewBox="0 0 34 42" fill="none" aria-hidden="true">' +
    '<path d="M17 40C17 40 31 26.5 31 16A14 14 0 1 0 3 16C3 26.5 17 40 17 40Z" fill="#06c167" stroke="#ffffff" stroke-width="2.5" stroke-linejoin="round"/>' +
    '<path d="M18.2 8.5L11.5 17.5H16.6L15.4 24.5L22.5 15.5H17.4L18.2 8.5Z" fill="#ffffff"/>' +
    '</svg>';
  new Marker({ element: pin, anchor: 'bottom' }).setLngLat([at.lon, at.lat]).addTo(map);
  map.once('load', () => {
    el.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
    onReady();
  });
  return map;
}
