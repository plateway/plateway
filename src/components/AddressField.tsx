import { useEffect, useRef, useState } from 'react';
import { normPostcode } from '../lib/postcodes';
import { searchAddress, type AddressHit } from '../lib/spots';
import type { Place, Spot } from '../lib/types';
import { Icon } from './bits';
import { LocateButton } from './Locate';

type Props = {
  /** What is typed in the postcode box above. */
  postcode: string;
  /** That postcode looked up: a place, null when it does not exist, undefined while looking. */
  place: Place | null | undefined;
  value: Spot | undefined;
  onChange: (spot: Spot | undefined) => void;
  /** "collection" or "delivery", for screen readers. */
  stop: string;
};

/**
 * An optional exact address under a postcode box. Directions then go to that door, not the middle of the postcode.
 * Addresses come from OpenStreetMap; a place it does not know can be pinned on the map instead.
 */
export function AddressField({ postcode, place, value, onChange, stop }: Props) {
  const pc = normPostcode(postcode);
  const current = value && value.postcode === pc ? value : undefined;
  const [open, setOpen] = useState(false);
  const [pinning, setPinning] = useState(false);
  const [text, setText] = useState('');
  const [hits, setHits] = useState<AddressHit[] | null>(null);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open || !place || text.trim().length < 2) {
      setHits(null);
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      searchAddress(text, place)
        .then((h) => live && (setHits(h), setError('')))
        .catch(() => live && (setHits([]), setError("Addresses can't be searched right now. Drop a pin instead.")));
    }, 350);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [open, text, place]);

  if (!pc || !place) return null;

  const pick = (spot: Spot) => {
    onChange(spot);
    setOpen(false);
    setText('');
  };

  const pin = pinning && <PinDialog place={place} start={current} onClose={() => setPinning(false)} onPick={(s) => (pick({ ...s, postcode: pc }), setPinning(false))} />;

  if (current && !open) {
    return (
      <div className="spot-set">
        <Icon name="pin" size={16} />
        <span>
          <b>{current.label}</b>
          <small>{current.pinned ? 'Pinned on the map' : 'Exact address'}. Directions go here.</small>
        </span>
        <span className="spot-acts">
          <button type="button" className="link" onClick={() => (setText(''), setOpen(true))} aria-label={`Change the exact ${stop} address`}>
            Change
          </button>
          <button type="button" className="link danger" onClick={() => onChange(undefined)} aria-label={`Remove the exact ${stop} address`}>
            Remove
          </button>
        </span>
        {pin}
      </div>
    );
  }

  if (!open) {
    return (
      <button type="button" className="link spot-add" onClick={() => setOpen(true)} aria-label={`Add the exact ${stop} address`}>
        + Add the exact address
      </button>
    );
  }

  return (
    <div className="spot-find">
      <label>
        <span>Exact {stop} address</span>
        <input ref={input} value={text} onChange={(e) => setText(e.target.value)} placeholder="House number, name or street" autoComplete="off" onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()} />
      </label>
      <div className="spot-list" role="list">
        {hits?.map((h) => (
          <button type="button" role="listitem" key={`${h.label}|${h.detail}`} onClick={() => pick({ label: h.label, lat: h.lat, lon: h.lon, postcode: pc })}>
            {h.label}
            {h.detail && <small>{h.detail}</small>}
          </button>
        ))}
        {hits && !hits.length && !error && <p className="spot-none">Nothing found near {pc}.</p>}
        {error && <p className="spot-none bad">{error}</p>}
        <button type="button" className="spot-pin" onClick={() => setPinning(true)}>
          {hits?.length ? "Can't see it? Drop a pin on the map" : 'Drop a pin on the map'}
        </button>
      </div>
      <button type="button" className="link" onClick={() => (setOpen(false), setText(''))}>
        Cancel
      </button>
      <p className="hint">Addresses are looked up on OpenStreetMap.</p>
      {pin}
    </div>
  );
}

/** A map with a fixed pin in the middle. The driver moves the map until the pin sits on the spot. */
function PinDialog({ place, start, onClose, onPick }: { place: Place; start?: Spot; onClose: () => void; onPick: (s: Omit<Spot, 'postcode'>) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<import('maplibre-gl').Map | null>(null);
  const [name, setName] = useState(start?.pinned ? start.label : '');
  const [ready, setReady] = useState(false);
  const [loaded, setLoaded] = useState<import('maplibre-gl').Map | null>(null);

  useEffect(() => {
    dialog.current?.showModal();
    let gone = false;
    (async () => {
      const ml = await import('./pinMap');
      if (gone || !box.current) return;
      map.current = ml.makePinMap(box.current, start ?? place, place, () => {
        setReady(true);
        setLoaded(map.current);
      });
    })();
    return () => {
      gone = true;
      map.current?.remove();
    };
  }, []);

  const use = () => {
    const c = map.current?.getCenter();
    if (!c) return;
    onPick({ label: name.trim() || `Pinned spot near ${place.postcode}`, lat: Math.round(c.lat * 1e6) / 1e6, lon: Math.round(c.lng * 1e6) / 1e6, pinned: true });
  };

  return (
    <dialog ref={dialog} className="full-dialog pin-dialog" onClose={onClose} onCancel={onClose} aria-labelledby="pin-title">
      <div className="dialog-head">
        <h2 id="pin-title">Where exactly?</h2>
        <button type="button" className="icon-btn" onClick={() => dialog.current?.close()} aria-label="Close">
          <Icon name="x" />
        </button>
      </div>
      <div className="pin-map">
        <div ref={box} className="pin-canvas" aria-label={`Map around ${place.postcode}. Move it so the pin sits on the spot.`} role="application" />
        <svg className="pin-mark" width="30" height="40" viewBox="0 0 30 40" aria-hidden="true">
          <path d="M15 39C15 39 2 24 2 14a13 13 0 0 1 26 0c0 10-13 25-13 25z" fill="#0b0b0b" />
          <circle cx="15" cy="14" r="5" fill="#fff" />
        </svg>
        {/* Following you puts the pin on where you stand. */}
        <LocateButton map={loaded} padding={0} maxZoom={17} />
        <p className="pin-tip">Move the map until the pin sits on the spot. The dashed ring is where the postcode alone would take you.</p>
      </div>
      <div className="pin-foot">
        <label className="mini">
          <span>Name it (optional)</span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Back gate, Bay 3" />
        </label>
        <button type="button" className="btn dark" disabled={!ready} onClick={use}>
          Use this spot
        </button>
      </div>
    </dialog>
  );
}
