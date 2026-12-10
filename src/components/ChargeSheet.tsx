import { useEffect, useRef, useState } from 'react';
import { activeCharge, chargeMins, chargePlaceLabel, chargeSeconds, fmtChargeDur, fmtChargeShort, fmtTimer, totalChargeMins, withEndTime, withStartTime } from '../lib/charging';
import { chargePayFor, money } from '../lib/pay';
import { fmtTime, MIN } from '../lib/time';
import type { ChargeStop, Job } from '../lib/types';
import { uid, useStore } from '../store';
import { findMe, Icon, toast } from './bits';

/** Ticks while a charge is running so the live timer stays up to date. */
function useNow(active: boolean, everyMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), everyMs);
    return () => window.clearInterval(id);
  }, [active, everyMs]);
  return now;
}

/** Inline MapLibre map centered on a charge stop's GPS check-in spot. */
export function ChargeMap({ stop, label }: { stop: ChargeStop; label: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const at = stop.at;
  const lat = at?.lat;
  const lon = at?.lon;

  useEffect(() => {
    if (lat == null || lon == null || !host.current) return;
    let dead = false;
    let map: { remove(): void } | null = null;
    setReady(false);
    import('./pinMap').then(({ makeChargeMap }) => {
      if (dead || !host.current) return;
      map = makeChargeMap(host.current, { lat, lon }, () => !dead && setReady(true));
    });
    return () => {
      dead = true;
      map?.remove();
    };
  }, [lat, lon]);

  if (!at) return null;
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${at.lat.toFixed(6)},${at.lon.toFixed(6)}`;
  return (
    <div className="charge-map-wrap">
      <div ref={host} className="charge-map" data-ready={ready} aria-label={`Check-in map for ${label}`} />
      <div className="charge-map-cap">
        <span>
          <b>{chargePlaceLabel(at)}</b>
          <small className="num">
            Checked in {fmtTime(stop.startAt)}
            {stop.endAt != null ? ` · ${fmtChargeDur(chargeMins(stop))}` : ''} · {at.lat.toFixed(4)}, {at.lon.toFixed(4)}
          </small>
        </span>
        <a className="link" href={mapsUrl} target="_blank" rel="noreferrer">
          Open Maps ↗
        </a>
      </div>
    </div>
  );
}

/** Editable card for one completed charging stop. */
function ChargeStopItem({
  stop,
  index,
  locating,
  onPatch,
  onLocate,
  onRemove,
}: {
  stop: ChargeStop;
  index: number;
  locating: boolean;
  onPatch: (patch: Partial<ChargeStop>) => void;
  onLocate: () => void;
  onRemove: () => void;
}) {
  const [showMap, setShowMap] = useState(false);
  const dur = chargeMins(stop);
  const badOrder = stop.endAt != null && stop.endAt < stop.startAt;
  return (
    <li className="charge-stop">
      <div className="charge-stop-h">
        <b>Stop {index + 1}</b>
        <span className="charge-dur num">{fmtChargeDur(dur)}</span>
        <button type="button" className="icon-btn small" aria-label={`Remove charge stop ${index + 1}`} onClick={onRemove}>
          <Icon name="x" size={14} />
        </button>
      </div>
      <div className="charge-times">
        <label className="mini">
          <span>Started</span>
          <input
            type="time"
            aria-label={`Stop ${index + 1} start time`}
            value={fmtTime(stop.startAt)}
            onChange={(e) => e.target.value && onPatch({ startAt: withStartTime(stop, e.target.value).startAt })}
          />
        </label>
        <label className="mini">
          <span>Ended</span>
          <input
            type="time"
            aria-label={`Stop ${index + 1} end time`}
            value={fmtTime(stop.endAt ?? stop.startAt)}
            onChange={(e) => e.target.value && onPatch({ endAt: withEndTime(stop, e.target.value).endAt })}
          />
        </label>
      </div>
      {badOrder && <p className="hint bad">End time is before start time.</p>}
      <div className="charge-loc-row">
        <Icon name="pin" size={14} />
        {stop.at ? (
          <>
            <span className="charge-loc-txt">{chargePlaceLabel(stop.at)}</span>
            <button type="button" className="link" onClick={() => setShowMap((v) => !v)}>
              {showMap ? 'Hide map' : 'Show map'}
            </button>
          </>
        ) : (
          <>
            <span className="charge-loc-txt muted">No check-in location saved</span>
            <button type="button" className="link" disabled={locating} onClick={onLocate}>
              {locating ? 'Locating…' : 'Use my location'}
            </button>
          </>
        )}
      </div>
      {showMap && stop.at && <ChargeMap stop={stop} label={`stop ${index + 1}`} />}
      <input
        className="charge-note-in"
        value={stop.note ?? ''}
        placeholder="Note (optional, e.g. InstaVolt · 20% to 80%)"
        aria-label={`Note for charge stop ${index + 1}`}
        onChange={(e) => onPatch({ note: e.target.value || undefined })}
      />
    </li>
  );
}

/** Optional per-job charging pay box (overrides hourly rate when typed). */
function ChargePayInput({ job }: { job: Job }) {
  const rates = useStore((s) => s.rates);
  const updateJob = useStore((s) => s.updateJob);
  const [text, setText] = useState(job.chargePay != null ? String(job.chargePay) : '');
  useEffect(() => {
    setText((t) => (Number(t.trim() || NaN) === job.chargePay || (t.trim() === '' && job.chargePay == null) ? t : job.chargePay != null ? String(job.chargePay) : ''));
  }, [job.chargePay]);
  const bad = text.trim() !== '' && !(Number.isFinite(Number(text)) && Number(text) >= 0);
  const byRate = rates.chargePerHour ? chargePayFor({ charges: job.charges }, rates) : 0;
  return (
    <label className="mini">
      <span>Charging pay (£)</span>
      <input
        value={text}
        inputMode="decimal"
        placeholder={byRate > 0 ? `${byRate.toFixed(2)} (at ${money(rates.chargePerHour!)}/hr)` : 'Optional — leave blank if unsure'}
        aria-invalid={bad}
        onChange={(e) => {
          setText(e.target.value);
          const v = e.target.value.trim();
          if (v === '') updateJob(job.id, { chargePay: undefined });
          else if (Number.isFinite(Number(v)) && Number(v) >= 0) updateJob(job.id, { chargePay: Number(v) });
        }}
      />
      <em className={bad ? 'bad' : ''}>
        {bad
          ? 'Use a number, like 12.50.'
          : rates.chargePerHour
            ? `Uses ${money(rates.chargePerHour)}/hr from Settings unless you type a figure here.`
            : 'Added to this job’s pay. You can also set an hourly rate in Settings → Pay → Rates.'}
      </em>
    </label>
  );
}

/** Compact pill on a job card: shows idle, live timer, or total charged time. */
export function ChargePill({ job, no }: { job: Job; no: number }) {
  const [open, setOpen] = useState(false);
  const live = activeCharge(job);
  const now = useNow(!!live, 15_000);
  const total = totalChargeMins(job, now);
  const tone = live ? 'ev-live' : total > 0 || (job.charges?.length ?? 0) > 0 ? 'ev-done' : 'ev-idle';
  const label = live
    ? `Charging · ${fmtChargeShort(chargeMins(live, now))}`
    : job.charges?.length
      ? `Charged ${fmtChargeShort(total)}`
      : 'EV charge';
  return (
    <>
      <button
        type="button"
        className={`tag ev-pill ${tone} num`}
        onClick={() => setOpen(true)}
        aria-label={`EV charging for job ${no}${job.ref ? ` #${job.ref}` : ''}: ${label}`}
      >
        {live && <i className="ev-dot" aria-hidden="true" />}
        <Icon name="bolt" size={13} />
        <span>{label}</span>
      </button>
      {open && <ChargeDialog jobId={job.id} no={no} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Full check-in / check-out sheet for EV charging on one job. */
export function ChargeDialog({ jobId, no, onClose }: { jobId: string; no?: number; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const startTimeInput = useRef<HTMLInputElement>(null);
  const job = useStore((s) => s.driver.jobs.find((j) => j.id === jobId));
  const updateJob = useStore((s) => s.updateJob);
  const [locatingId, setLocatingId] = useState<string | null>(null);
  const [gpsError, setGpsError] = useState('');
  const [liveMap, setLiveMap] = useState(false);
  const [focusStart, setFocusStart] = useState(false);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const live = job ? activeCharge(job) : undefined;
  const now = useNow(!!live, 1000);

  useEffect(() => {
    if (focusStart && live && startTimeInput.current) {
      startTimeInput.current.focus();
      setFocusStart(false);
    }
  }, [focusStart, live?.id]);

  if (!job) return null;

  const stops = job.charges ?? [];
  const completed = stops.filter((c) => c.endAt != null);
  const total = totalChargeMins(job, now);
  const title = [job.ref ? `#${job.ref}` : no ? `Job ${no}` : 'EV charging', job.reg].filter(Boolean).join(' · ');

  const saveStops = (next: ChargeStop[]) => updateJob(job.id, { charges: next.length ? next : undefined });
  const patchStop = (id: string, patch: Partial<ChargeStop>) => {
    const cur = useStore.getState().driver.jobs.find((j) => j.id === job.id)?.charges ?? [];
    updateJob(job.id, { charges: cur.map((c) => (c.id === id ? { ...c, ...patch } : c)) });
  };

  const captureLocation = (stopId: string) => {
    setLocatingId(stopId);
    setGpsError('');
    findMe()
      .then((place) => {
        patchStop(stopId, {
          at: {
            lat: place.lat,
            lon: place.lon,
            postcode: place.postcode || undefined,
            area: place.area,
          },
        });
      })
      .catch((err: Error) => setGpsError(err.message))
      .finally(() => setLocatingId((cur) => (cur === stopId ? null : cur)));
  };

  const startNow = () => {
    const stop: ChargeStop = { id: uid(), startAt: Date.now() };
    saveStops([...stops, stop]);
    captureLocation(stop.id);
  };

  const endNow = () => {
    if (!live) return;
    const endAt = Math.max(live.startAt, Date.now());
    const mins = chargeMins({ ...live, endAt });
    patchStop(live.id, { endAt });
    setLiveMap(false);
    toast(`Charge saved · ${fmtChargeDur(mins)}`);
  };

  const startEarlier = () => {
    const stop: ChargeStop = { id: uid(), startAt: Date.now() - 15 * MIN };
    saveStops([...stops, stop]);
    captureLocation(stop.id);
    setFocusStart(true);
  };

  const addCompleted = () => {
    const endAt = Date.now();
    const stop: ChargeStop = { id: uid(), startAt: endAt - 30 * MIN, endAt };
    saveStops([...stops, stop]);
  };

  return (
    <dialog ref={dialog} className="full-dialog charge-dialog" onClose={onClose} onCancel={onClose} aria-labelledby="charge-title">
      <div className="dialog-head">
        <div>
          <h2 id="charge-title">EV Charging</h2>
          <p className="muted num">
            {title}
            {stops.length > 0 ? ` · Total ${fmtChargeDur(total)}` : ''}
          </p>
        </div>
        <button type="button" className="icon-btn" onClick={() => dialog.current?.close()} aria-label="Close">
          <Icon name="x" />
        </button>
      </div>

      <div className="dialog-scroll">
        {live ? (
          <div className="charge-live">
            <div className="charge-live-top">
              <div>
                <span className="charge-live-k">
                  <i className="ev-dot" aria-hidden="true" /> Charging now
                </span>
                <b className="charge-timer num">{fmtTimer(chargeSeconds(live, now))}</b>
              </div>
              <label className="charge-start-edit">
                <span>Started at</span>
                <input
                  ref={startTimeInput}
                  type="time"
                  aria-label="Check-in start time"
                  value={fmtTime(live.startAt)}
                  onChange={(e) => e.target.value && patchStop(live.id, { startAt: withStartTime(live, e.target.value).startAt })}
                />
              </label>
            </div>
            <p className="charge-adjust-hint">Plugged in earlier? Change the start time above.</p>

            <div className="charge-live-loc">
              <Icon name="pin" size={15} />
              {live.at ? (
                <>
                  <span>{chargePlaceLabel(live.at)}</span>
                  <button type="button" className="link" onClick={() => setLiveMap((v) => !v)}>
                    {liveMap ? 'Hide map' : 'Show map'}
                  </button>
                </>
              ) : locatingId === live.id ? (
                <span>Getting your check-in location…</span>
              ) : (
                <>
                  <span>{gpsError || 'Location not saved yet'}</span>
                  <button type="button" className="link" onClick={() => captureLocation(live.id)}>
                    Save my location
                  </button>
                </>
              )}
            </div>
            {liveMap && live.at && <ChargeMap stop={live} label="current charge" />}

            <button type="button" className="btn dark wide" onClick={endNow}>
              End charge now
            </button>
          </div>
        ) : (
          <div className="charge-start-box">
            <button type="button" className="photo-next charge-start-btn" onClick={startNow}>
              <i>
                <Icon name="bolt" size={22} />
              </i>
              <span>
                <b>Start charge now</b>
                <small>Records check-in time &amp; GPS location (you can adjust start time anytime)</small>
              </span>
            </button>
            <button type="button" className="btn soft wide" onClick={startEarlier}>
              <Icon name="plus" size={16} /> Log an earlier start
            </button>
            <button type="button" className="link charge-past-link" onClick={addCompleted}>
              Already finished? Add a completed charge
            </button>
          </div>
        )}

        {completed.length > 0 && (
          <section className="charge-list-sec">
            <h3>
              {completed.length === 1 ? 'Completed charge' : `Completed charges · ${completed.length}`}
            </h3>
            <ul className="charge-stops">
              {completed.map((stop, i) => (
                <ChargeStopItem
                  key={stop.id}
                  stop={stop}
                  index={i}
                  locating={locatingId === stop.id}
                  onPatch={(p) => patchStop(stop.id, p)}
                  onLocate={() => captureLocation(stop.id)}
                  onRemove={() => saveStops(stops.filter((c) => c.id !== stop.id))}
                />
              ))}
            </ul>
          </section>
        )}

        {(stops.length > 0 || job.chargePay != null) && (
          <div className="charge-pay-sec">
            <ChargePayInput job={job} />
          </div>
        )}
      </div>

      <div className="dialog-foot">
        <button type="button" className="btn dark" onClick={() => dialog.current?.close()}>
          Done
        </button>
      </div>
    </dialog>
  );
}

/** Inline EV charging section inside History -> JobEditor. */
export function ChargeHistorySection({ job }: { job: Job }) {
  const updateJob = useStore((s) => s.updateJob);
  const [locatingId, setLocatingId] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const stops = job.charges ?? [];
  const live = activeCharge(job);
  const now = useNow(!!live, 15_000);
  const total = totalChargeMins(job, now);

  const saveStops = (next: ChargeStop[]) => updateJob(job.id, { charges: next.length ? next : undefined });
  const patchStop = (id: string, patch: Partial<ChargeStop>) => {
    const cur = useStore.getState().driver.jobs.find((j) => j.id === job.id)?.charges ?? [];
    updateJob(job.id, { charges: cur.map((c) => (c.id === id ? { ...c, ...patch } : c)) });
  };
  const locate = (stopId: string) => {
    setLocatingId(stopId);
    findMe()
      .then((place) =>
        patchStop(stopId, {
          at: { lat: place.lat, lon: place.lon, postcode: place.postcode || undefined, area: place.area },
        }),
      )
      .catch((err: Error) => toast(err.message))
      .finally(() => setLocatingId((cur) => (cur === stopId ? null : cur)));
  };

  return (
    <div className="charge-hist">
      <div className="charge-hist-h">
        <span className="spot-of">
          <Icon name="bolt" size={13} /> EV charging
        </span>
        {stops.length > 0 && <span className="tag good num">Total {fmtChargeDur(total)}</span>}
        <button type="button" className="link" onClick={() => setDialogOpen(true)}>
          {live ? 'Open live timer' : '+ Check in / add'}
        </button>
      </div>

      {stops.length > 0 && (
        <ul className="charge-stops">
          {stops.map((stop, i) =>
            stop.endAt == null ? (
              <li key={stop.id} className="charge-stop live-mini">
                <div className="charge-stop-h">
                  <b>
                    <i className="ev-dot" aria-hidden="true" /> Charging since {fmtTime(stop.startAt)}
                  </b>
                  <span className="charge-dur num">{fmtChargeDur(chargeMins(stop, now))}</span>
                </div>
                <button type="button" className="link" onClick={() => setDialogOpen(true)}>
                  Adjust start or end charge
                </button>
              </li>
            ) : (
              <ChargeStopItem
                key={stop.id}
                stop={stop}
                index={i}
                locating={locatingId === stop.id}
                onPatch={(p) => patchStop(stop.id, p)}
                onLocate={() => locate(stop.id)}
                onRemove={() => saveStops(stops.filter((c) => c.id !== stop.id))}
              />
            ),
          )}
        </ul>
      )}

      {(stops.length > 0 || job.chargePay != null) && <ChargePayInput job={job} />}

      {dialogOpen && <ChargeDialog jobId={job.id} onClose={() => setDialogOpen(false)} />}
    </div>
  );
}
