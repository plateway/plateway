import { useEffect, useRef, useState, type ReactNode } from 'react';
import { create } from 'zustand';
import { NAV_APPS, navLink, type TravelBy } from '../lib/links';
import { nearestPostcode, normPostcode } from '../lib/postcodes';
import type { Coords, Job, Place } from '../lib/types';
import { uid, useStore, type StartPoint } from '../store';
import { usePlaces, type Places } from '../hooks';
import { AddressField } from './AddressField';
import { TollsField } from './TollsField';
import { nowLondon } from '../lib/time';

/* ---------- icons ---------- */

const paths: Record<string, ReactNode> = {
  back: <path d="M15 5l-7 7 7 7" />,
  plus: <path d="M12 5v14M5 12h14" />,
  up: <path d="M6 14l6-6 6 6" />,
  down: <path d="M6 10l6 6 6-6" />,
  swap: <path d="M7 4v16m0 0l-3-3m3 3l3-3M17 20V4m0 0l-3 3m3-3l3 3" />,
  x: <path d="M6 6l12 12M18 6L6 18" />,
  check: <path d="M5 12.5l4.5 4.5L19 7" />,
  edit: <path d="M4 20h4L19 9l-4-4L4 16v4zM13 7l4 4" />,
  locate: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v4M12 18v4M2 12h4M18 12h4" />
    </>
  ),
  nav: <path d="M20 4L4 11l7 2 2 7 7-16z" />,
  pin: (
    <>
      <path d="M12 21s-7-6.5-7-12a7 7 0 0 1 14 0c0 5.5-7 12-7 12z" />
      <circle cx="12" cy="9" r="2.5" />
    </>
  ),
  share: <path d="M12 15V4m0 0L8 8m4-4l4 4M5 13v6h14v-6" />,
  camera: (
    <>
      <path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" />
      <circle cx="12" cy="13" r="3.5" />
    </>
  ),
  image: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3 16l5-5 4 4 3-3 6 6" />
    </>
  ),
  route: (
    <>
      <circle cx="6" cy="19" r="2.2" />
      <circle cx="18" cy="5" r="2.2" />
      <path d="M8.2 19H15a3.5 3.5 0 0 0 0-7H9a3.5 3.5 0 0 1 0-7h6.8" />
    </>
  ),
  history: (
    <>
      <path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.5" />
      <path d="M3.5 3.5v5h5M12 7.5V12l3 2" />
    </>
  ),
  pound: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M14.6 8.6A2.6 2.6 0 0 0 10 10.2V16M8.5 12.6h4.2M8.5 16h7" />
    </>
  ),
  receipt: <path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6M9 16h3" />,
  // Settings cog from Lucide (ISC licence).
  cog: (
    <>
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  home: <path d="M4 11l8-7 8 7v9h-5v-6h-6v6H4z" />,
  chev: <path d="M9 6l6 6-6 6" />,
  inspect: (
    <>
      <rect x="8" y="2.5" width="8" height="3.5" rx="1" />
      <path d="M16 4h2a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
      <path d="M9 13.5l2 2 4-4.5" />
    </>
  ),
  toll: (
    <>
      <path d="M2 20h20" />
      <path d="M2.5 9h7.5" />
      <rect x="3.5" y="9" width="5.5" height="11" rx="1" />
      <path d="M9 12.5L21 5.5" />
      <path d="M19.5 14v6" />
    </>
  ),
  doneCircle: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M8.5 12.5l2.5 2.5 5-5.5" />
    </>
  ),
  bolt: <path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" />,
};

export function Icon({ name, size = 18 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name]}
    </svg>
  );
}

/* ---------- small controls ---------- */

export function Segmented<T extends string>({ options, value, onChange, label, flat, wide }: { options: { id: T; label: string }[]; value: T; onChange: (v: T) => void; label: string; flat?: boolean; wide?: boolean }) {
  return (
    <div className={`seg${flat ? ' flat' : ''}${wide ? ' wide' : ''}`} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" className={o.id === value ? 'on' : ''} aria-pressed={o.id === value} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="toggle">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

/* ---------- toast ---------- */

type ToastAction = { label: string; run: () => void };
const useToast = create<{ text: string | null; action?: ToastAction; id: number; show: (text: string, action?: ToastAction) => void; hide: () => void }>((set, get) => ({
  text: null,
  id: 0,
  show: (text, action) => {
    const id = get().id + 1;
    set({ text, action, id });
    // Longer when there is something to undo, so there is time to reach it.
    setTimeout(() => get().id === id && set({ text: null, action: undefined }), action ? 7000 : 3200);
  },
  hide: () => set({ text: null, action: undefined }),
}));
export const toast = (text: string, action?: ToastAction) => useToast.getState().show(text, action);

/** The day and leave time, with a button that sets both to right now. */
export function DayAndTime({ date, leaveAt, onChange }: { date: string; leaveAt: string; onChange: (patch: { date?: string; leaveAt?: string }) => void }) {
  const now = nowLondon();
  const isNow = date === now.date && leaveAt === now.time;
  return (
    <div className="day-row">
      <label className="mini">
        <span>Day</span>
        <input type="date" value={date} onChange={(e) => e.target.value && onChange({ date: e.target.value })} />
      </label>
      <div className="mini">
        <label className="mini">
          <span>Leave at</span>
          <input type="time" value={leaveAt} onChange={(e) => e.target.value && onChange({ leaveAt: e.target.value })} />
        </label>
        <button type="button" className="link leave-now" onClick={() => { const n = nowLondon(); onChange({ date: n.date, leaveAt: n.time }); }}>
          {isNow ? 'Leaving now' : 'Leave now'}
        </button>
      </div>
    </div>
  );
}

export function Toast() {
  const { text, action, hide } = useToast();
  return (
    <div className="toast-wrap" role="status" aria-live="polite">
      {text && (
        <div className="toast">
          <span>{text}</span>
          {action && (
            <button type="button" className="toast-act" onClick={() => (action.run(), hide())}>
              {action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------- start point ---------- */

/** What to say under a postcode box. */
export function postcodeStatus(value: string, places: Places): { tone: 'ok' | 'bad' | 'wait' | 'none'; text: string } {
  if (!value.trim()) return { tone: 'none', text: '' };
  const pc = normPostcode(value);
  if (!pc) return { tone: value.trim().length >= 5 ? 'bad' : 'none', text: value.trim().length >= 5 ? "That doesn't look like a full UK postcode." : '' };
  const place = places[pc];
  if (place === undefined) return { tone: 'wait', text: 'Checking…' };
  if (place === null) return { tone: 'bad', text: `We can't find ${pc}. Check it and try again.` };
  return { tone: 'ok', text: place.area ?? 'Found' };
}

/** The phone's location, with the nearest postcode when there is one. Rejects with a message a person can act on. */
export function findMe(): Promise<Place> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('This device cannot share its location.'));
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude: lat, longitude: lon } = pos.coords;
        try {
          const near = await nearestPostcode(lat, lon);
          resolve({ postcode: near?.postcode ?? '', lat, lon, area: near?.area });
        } catch {
          resolve({ postcode: '', lat, lon });
        }
      },
      (err) => reject(new Error(err.code === err.PERMISSION_DENIED ? 'Location is switched off for this site. Allow it in your browser settings.' : 'Could not get your location. Try again.')),
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 60_000 },
    );
  });
}

export function StartField({ label, value, onChange, places, allowGps = true }: { label: string; value: StartPoint; onChange: (v: StartPoint) => void; places: Places; allowGps?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [gpsError, setGpsError] = useState('');
  const id = useRef(`start-${uid()}`).current;
  const status = value.place && !value.postcode ? { tone: 'ok' as const, text: 'Using your current location' } : postcodeStatus(value.postcode, places);

  const locate = () => {
    setBusy(true);
    setGpsError('');
    findMe()
      .then((place) => onChange({ postcode: place.postcode, place }))
      .catch((err: Error) => setGpsError(`${err.message} Or type a postcode.`))
      .finally(() => setBusy(false));
  };

  return (
    <div className="field-block">
      <div className={`field start${status.tone === 'bad' ? ' bad' : ''}`}>
        <div className="field-main">
          <label htmlFor={id}>{label}</label>
          <input
            id={id}
            value={value.postcode}
            placeholder={value.place && !value.postcode ? 'My location' : 'Postcode'}
            autoCapitalize="characters"
            autoComplete="postal-code"
            spellCheck={false}
            onChange={(e) => onChange({ postcode: e.target.value.toUpperCase(), place: null })}
            onBlur={() => {
              const pc = normPostcode(value.postcode);
              if (pc && pc !== value.postcode) onChange({ postcode: pc, place: null });
            }}
          />
        </div>
        {allowGps && (
          <button type="button" className="chip-btn" onClick={locate} disabled={busy}>
            <Icon name="locate" size={16} />
            {busy ? 'Finding you…' : 'Use my location'}
          </button>
        )}
      </div>
      {(gpsError || status.text) && <p className={`hint ${gpsError ? 'bad' : status.tone}`}>{gpsError || status.text}</p>}
    </div>
  );
}

/* ---------- job form ---------- */

export function JobForm({ initial, onSave, onCancel, saveLabel, withPay }: { initial?: Job; onSave: (job: Job) => void; onCancel?: () => void; saveLabel: string; withPay?: boolean }) {
  const [collect, setCollect] = useState(initial?.collect ?? '');
  const [deliver, setDeliver] = useState(initial?.deliver ?? '');
  const [ref, setRef] = useState(initial?.ref ?? '');
  const [reg, setReg] = useState(initial?.reg ?? '');
  const [miles, setMiles] = useState(initial?.sheetMiles != null ? String(initial.sheetMiles) : '');
  const [carryover, setCarryover] = useState(initial?.carryover ?? false);
  const [inspection, setInspection] = useState(initial?.inspection ?? false);
  const [collectAt, setCollectAt] = useState(initial?.collectAt);
  const [deliverAt, setDeliverAt] = useState(initial?.deliverAt);
  const [tolls, setTolls] = useState(initial?.tolls ?? []);
  const { places } = usePlaces([collect, deliver]);
  const [error, setError] = useState('');
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const c = normPostcode(collect);
    const d = deliver.trim() ? normPostcode(deliver) : '';
    if (!c) return setError('Enter the full collection postcode, like TS3 8AT.');
    if (!carryover && !d) return setError('Enter the full delivery postcode, or tick carryover if the car is going home with you.');
    if (d === null) return setError('Check the delivery postcode, or leave it empty for now.');
    const sheetMiles = miles.trim() ? Number(miles) : undefined;
    if (sheetMiles != null && !(sheetMiles >= 0 && sheetMiles < 1000)) return setError('Miles should be a number, like 74.');
    // An address added for a postcode that has since changed no longer applies.
    const spots = { collectAt: collectAt?.postcode === c ? collectAt : undefined, deliverAt: d && deliverAt?.postcode === d ? deliverAt : undefined };
    onSave({ ...initial, id: initial?.id ?? uid(), ref: ref.trim(), reg: reg.replace(/\s+/g, '').toUpperCase() || undefined, collect: c, deliver: d ?? '', carryover, ...spots, ...(withPay ? { sheetMiles, inspection, tolls: tolls.length ? tolls : undefined } : {}) });
  };

  return (
    <form className="job-form" onSubmit={submit} noValidate>
      <div className="row2">
        <label>
          <span>Collect from</span>
          <input ref={first} value={collect} onChange={(e) => setCollect(e.target.value.toUpperCase())} placeholder="Postcode" autoCapitalize="characters" spellCheck={false} />
        </label>
        <label>
          <span>{carryover ? 'Deliver to, later' : 'Deliver to'}</span>
          <input value={deliver} onChange={(e) => setDeliver(e.target.value.toUpperCase())} placeholder={carryover ? 'Optional' : 'Postcode'} autoCapitalize="characters" spellCheck={false} />
        </label>
      </div>
      <div className="spots">
        <div>
          <span className="spot-of">Collection</span>
          <AddressField stop="collection" postcode={collect} place={places[normPostcode(collect) ?? '']} value={collectAt} onChange={setCollectAt} />
        </div>
        <div>
          <span className="spot-of">Delivery</span>
          <AddressField stop="delivery" postcode={deliver} place={places[normPostcode(deliver) ?? '']} value={deliverAt} onChange={setDeliverAt} />
        </div>
      </div>
      <div className="row2">
        <label>
          <span>Job number (optional)</span>
          <input value={ref} onChange={(e) => setRef(e.target.value)} inputMode="numeric" placeholder="12345678" />
        </label>
        <label>
          <span>Reg (optional)</span>
          <input value={reg} onChange={(e) => setReg(e.target.value.toUpperCase())} placeholder="AB12 CDE" autoCapitalize="characters" autoComplete="off" spellCheck={false} />
        </label>
      </div>
      {withPay && (
        <label>
          <span>Miles on sheet (optional)</span>
          <input value={miles} onChange={(e) => setMiles(e.target.value)} inputMode="decimal" placeholder="74" />
        </label>
      )}
      <Toggle checked={carryover} onChange={setCarryover}>
        Carryover: the car goes home tonight
      </Toggle>
      {withPay && (
        <Toggle checked={inspection} onChange={setInspection}>
          Inspection job
        </Toggle>
      )}
      {withPay && <TollsField value={tolls} onChange={setTolls} onRoute={initial?.routeTolls} />}
      {error && <p className="hint bad">{error}</p>}
      <div className="form-actions">
        {onCancel && (
          <button type="button" className="btn ghost" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button type="submit" className="btn dark">
          {saveLabel}
        </button>
      </div>
    </form>
  );
}

/* ---------- open in another maps app ---------- */

type NavTarget = { to: Place; from?: Place; by: TravelBy; via?: Place[]; title: string };
const useNav = create<{ target: NavTarget | null; open: (t: NavTarget) => void; close: () => void }>((set) => ({
  target: null,
  open: (target) => set({ target }),
  close: () => set({ target: null }),
}));
export const openNav = (t: NavTarget) => useNav.getState().open(t);

export function NavDialog() {
  const { target, close } = useNav();
  const preferred = useStore((s) => s.navApp);
  const setNavApp = useStore((s) => s.setNavApp);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (target && !d.open) d.showModal();
    if (!target && d.open) d.close();
  }, [target]);

  const apps = [...NAV_APPS].sort((a, b) => Number(b.id === preferred) - Number(a.id === preferred));
  return (
    <dialog ref={ref} className="sheet-dialog" onClose={close} onClick={(e) => e.target === ref.current && close()}>
      {target && (
        <div className="dialog-body">
          <h2>Open directions</h2>
          <p className="muted">{target.title}</p>
          <div className="nav-list">
            {apps.map((app) => {
              const drivingOnly = app.id === 'waze' && target.by !== 'drive';
              if (drivingOnly) return null;
              return (
                <a
                  key={app.id}
                  className="nav-app"
                  href={navLink(app.id, target.to, { from: target.from, by: target.by, via: target.via })}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    setNavApp(app.id);
                    close();
                  }}
                >
                  <span>{app.name}</span>
                  {app.id === preferred && <em>Last used</em>}
                  <Icon name="nav" size={16} />
                </a>
              );
            })}
            {target.to.postcode && (
              <button
                type="button"
                className="nav-app"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(target.to.postcode);
                    toast(`Copied ${target.to.postcode}`);
                  } catch {
                    toast('Could not copy. The postcode is ' + target.to.postcode);
                  }
                  close();
                }}
              >
                <span>Copy postcode {target.to.postcode}</span>
              </button>
            )}
          </div>
          <button type="button" className="btn ghost wide" onClick={close}>
            Close
          </button>
        </div>
      )}
    </dialog>
  );
}

/* ---------- a job's road shape as a small picture ---------- */

export function RouteThumb({ coords, label }: { coords: Coords | undefined; label: string }) {
  if (!coords || coords.length < 2) return <div className="thumb empty">{label}</div>;
  const lat0 = coords[0][1];
  const kx = Math.cos((lat0 * Math.PI) / 180);
  const xs = coords.map((c) => c[0] * kx);
  const ys = coords.map((c) => -c[1]);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const span = Math.max(Math.max(...xs) - minX, Math.max(...ys) - minY) || 1;
  const pad = 9;
  const size = 56 - pad * 2;
  const ox = pad + (size - ((Math.max(...xs) - minX) / span) * size) / 2;
  const oy = pad + (size - ((Math.max(...ys) - minY) / span) * size) / 2;
  const step = Math.max(1, Math.floor(coords.length / 60));
  const pts = coords
    .filter((_, i) => i % step === 0 || i === coords.length - 1)
    .map((c) => `${(ox + ((c[0] * kx - minX) / span) * size).toFixed(1)},${(oy + ((-c[1] - minY) / span) * size).toFixed(1)}`);
  const [sx, sy] = pts[0].split(',');
  const [ex, ey] = pts[pts.length - 1].split(',');
  return (
    <svg className="thumb" viewBox="0 0 56 56" role="img" aria-label={`Road shape of job ${label}`}>
      <polyline points={pts.join(' ')} fill="none" stroke="#0B0B0B" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={sx} cy={sy} r="3.4" fill="#fff" stroke="#0B0B0B" strokeWidth="2" />
      <circle cx={ex} cy={ey} r="4" fill="#0B0B0B" />
    </svg>
  );
}
