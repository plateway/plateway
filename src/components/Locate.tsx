import { GeolocateControl, type Map as MapLibre, type PaddingOptions } from 'maplibre-gl';
import { useEffect, useRef, useState } from 'react';

/** Off, following the driver as they move, or showing them while they look at another part of the map. */
type LocateState = 'off' | 'finding' | 'follow' | 'shown';

const LABEL: Record<LocateState, string> = {
  off: 'Show where I am',
  finding: 'Finding you…',
  follow: 'Following you. Tap to stop',
  shown: 'Go back to where I am',
};

/**
 * A button that puts the driver on the map as a blue dot that moves with them, on foot, on a bus or driving.
 * The map follows until it is dragged away; a tap brings it back. The location stays on the phone.
 */
export function LocateButton({ map, padding, maxZoom = 16, className = '' }: { map: MapLibre | null; padding?: number | PaddingOptions; maxZoom?: number; className?: string }) {
  const geo = useRef<GeolocateControl | null>(null);
  const [state, setState] = useState<LocateState>('off');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!map) return;
    const g = new GeolocateControl({
      positionOptions: { enableHighAccuracy: true, maximumAge: 5_000, timeout: 15_000 },
      trackUserLocation: true,
      showAccuracyCircle: true,
      showUserLocation: true,
      fitBoundsOptions: { maxZoom, padding: padding ?? 30, duration: 600 },
    });
    // MapLibre's own button is hidden in CSS; this component draws one that matches the app.
    map.addControl(g, 'top-right');
    geo.current = g;
    const watch = () => (g as unknown as { _watchState: string })._watchState;
    const sync = () => {
      const w = watch();
      setState(w === 'ACTIVE_LOCK' ? 'follow' : w === 'BACKGROUND' ? 'shown' : w === 'WAITING_ACTIVE' ? 'finding' : 'off');
    };
    const onFix = () => {
      setError('');
      sync();
    };
    const onError = (e: { code?: number }) => {
      setError(e.code === 1 ? 'Location is switched off for this site. Allow it in your phone’s settings.' : 'Could not find you. Try again outside or in a moment.');
      sync();
    };
    g.on('geolocate', onFix);
    g.on('trackuserlocationstart', sync);
    g.on('trackuserlocationend', sync);
    g.on('error', onError);
    return () => {
      g.off('geolocate', onFix);
      g.off('trackuserlocationstart', sync);
      g.off('trackuserlocationend', sync);
      g.off('error', onError);
      if (map.hasControl(g)) map.removeControl(g);
      geo.current = null;
    };
  }, [map]);

  // The panel over the map changes size; keep the dot in the part that can be seen.
  useEffect(() => {
    const g = geo.current as unknown as { options: { fitBoundsOptions: { padding?: number | PaddingOptions } } } | null;
    if (g && padding != null) g.options.fitBoundsOptions.padding = padding;
  }, [padding]);

  const tap = () => {
    setError('');
    if (state === 'off') setState('finding');
    geo.current?.trigger();
  };

  return (
    <>
      <button type="button" className={`map-locate ${state} ${className}`} aria-label={LABEL[state]} title={LABEL[state]} aria-pressed={state === 'follow'} onClick={tap} disabled={!map}>
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <path d="M20.5 3.5 3.5 10.6l7 2.9 2.9 7z" fill={state === 'follow' ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
        </svg>
      </button>
      {error && (
        <p className="map-locate-msg" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
