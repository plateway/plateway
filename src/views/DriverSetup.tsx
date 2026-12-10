import { spotOf } from '../lib/spots';
import { tollById, tollToAdd } from '../lib/tolls';
import { useEffect, useRef, useState } from 'react';
import { Icon, JobForm, openNav, RouteThumb, StartField, toast, Toggle, DayAndTime } from '../components/bits';
import { ActionBar } from '../components/ActionBar';
import { dayProgress, driverGaps, homeOf, type Places, type PlanState } from '../hooks';
import { fareText } from '../lib/fares';
import { abortNote, deliveryOf, money, payFor, totals } from '../lib/pay';
import { AbortRefField } from './History';
import { normPostcode } from '../lib/postcodes';
import { fmtDate, fmtDur, fmtMiles, fmtTime, MIN, todayLondon } from '../lib/time';
import type { DriverPlan, Job } from '../lib/types';
import { dayOf, uid, useStore } from '../store';
import { Seeking } from '../components/Seeking';
import { PhotosRow } from '../components/JobPhotos';
import { ChargePill } from '../components/ChargeSheet';
import { fmtChargeDur, totalChargeMins } from '../lib/charging';

type Props = {
  places: Places;
  placesError: string | null;
  solo: PlanState<DriverPlan> & { retry: () => void };
  lift: PlanState<DriverPlan> & { retry: () => void };
  onImport: () => void;
};

function ModeTile({ kind, title, on, state, detail, onPick, allDone }: { kind: 'solo' | 'lift'; title: string; on: boolean; state: Props['solo']; detail: (p: DriverPlan) => string; onPick: () => void; allDone?: boolean }) {
  const p = state.plan;
  return (
    <button type="button" className={`opt${on ? ' on' : ''}`} aria-pressed={on} onClick={onPick}>
      <span className="opt-k">
        {title}
        <i aria-hidden="true" />
      </span>
      {allDone ? (
        <span className="opt-msg">All jobs done for the day.</span>
      ) : state.status === 'error' ? (
        <span className="opt-msg">Couldn't work this out. {state.error}</span>
      ) : state.status === 'loading' ? (
        <Seeking kind={kind} />
      ) : p ? (
        <>
          <small>Done by</small>
          <b className="num">{fmtTime(p.finish)}</b>
          <span className="opt-d num">
            Leave {fmtTime(p.leave)} · {fmtDur((p.finish - p.leave) / MIN)}
            <br />
            {detail(p)}
          </span>
        </>
      ) : (
        <span className="opt-msg">Add your start and jobs to see the day.</span>
      )}
    </button>
  );
}

/** What happened to a job the driver wants off the list: aborted (kept as failed, paid the move and any bonus) or deleted. */
function RemoveJobDialog({ job, name, onClose }: { job: Job | null; name: string; onClose: () => void }) {
  const rates = useStore((s) => s.rates);
  const setStatus = useStore((s) => s.setStatus);
  const updateJob = useStore((s) => s.updateJob);
  const removeJob = useStore((s) => s.removeJob);
  const ref = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState<'ask' | 'aborted'>('ask');
  const [offered, setOffered] = useState('');
  const [vmo, setVmo] = useState(false);
  const [abortRef, setAbortRef] = useState('');
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (job && !d.open) {
      setStep('ask');
      setOffered(job.failedPay != null ? String(job.failedPay) : '');
      setVmo(job.vmoAt != null);
      setAbortRef(job.abortRef ?? job.ref ?? '');
      d.showModal();
    }
    if (!job && d.open) d.close();
  }, [job]);
  const Name = name.charAt(0).toUpperCase() + name.slice(1);
  const amount = offered.trim() === '' ? undefined : Number(offered.replace(/[£\s]/g, ''));
  const badAmount = amount != null && !(Number.isFinite(amount) && amount >= 0);
  return (
    <dialog ref={ref} className="sheet-dialog" onClose={onClose} onClick={(e) => e.target === ref.current && onClose()} aria-labelledby="remove-title">
      {job && step === 'ask' && (
        <div className="dialog-body">
          <h2 id="remove-title">What happened to {name}?</h2>
          <p className="muted">
            {job.collect || 'Collect from?'} → {job.carryover ? 'home' : job.deliver || 'deliver to?'}
          </p>
          <div className="nav-list">
            <button type="button" className="nav-app choice-row" onClick={() => setStep('aborted')}>
              <span>
                It was aborted
                <small>It stays in History and pay. You're paid the move and any bonus, not the inspection.</small>
              </span>
            </button>
            <button
              type="button"
              className="nav-app choice-row danger"
              onClick={() => {
                const undo = removeJob(job.id);
                onClose();
                if (undo) toast(`${Name} deleted`, { label: 'Undo', run: undo });
              }}
            >
              <span>
                Delete it
                <small>Added by mistake, or taken off you. It will not show in History.</small>
              </span>
            </button>
          </div>
          <div className="dialog-actions">
            <button type="button" className="btn ghost grow" onClick={onClose}>
              Keep it
            </button>
          </div>
        </div>
      )}
      {job && step === 'aborted' && (
        <div className="dialog-body">
          <h2 id="remove-title">{Name} was aborted</h2>
          <p className="muted">
            An aborted job pays the {money(rates.perMove)} move plus any bonus you were offered, usually {money(rates.failedMin)} to {money(rates.failedMax)}. The inspection isn't paid. You can change this later in History.
          </p>
          <label className="mini">
            <span>Bonus offered (£)</span>
            <input value={offered} inputMode="decimal" placeholder={`${rates.failedMin} to ${rates.failedMax}`} onChange={(e) => setOffered(e.target.value)} aria-invalid={badAmount} />
            <em className={badAmount ? 'bad' : ''}>{badAmount ? 'Use a number, like 25.' : ''}</em>
          </label>
          <AbortRefField value={abortRef} jobRef={job.ref} onChange={setAbortRef} />
          <Toggle checked={vmo} onChange={setVmo}>
            VMO submitted
          </Toggle>
          <p className="hint">{vmo ? 'In by 12pm Thursday, it is paid the Tuesday after.' : 'Without the VMO, it is paid a week later.'}</p>
          <div className="dialog-actions">
            <button type="button" className="btn ghost" onClick={() => setStep('ask')}>
              Back
            </button>
            <button
              type="button"
              className="btn dark grow"
              disabled={badAmount || !abortRef.trim()}
              onClick={() => {
                setStatus(job.id, 'failed');
                updateJob(job.id, { failedPay: amount, abortRef: abortRef.trim(), vmoAt: vmo ? (job.vmoAt ?? Date.now()) : undefined });
                onClose();
                toast(`${Name} marked as aborted`);
              }}
            >
              Save as aborted
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}

export function DriverSetup({ places, placesError, solo, lift, onImport }: Props) {
  const all = useStore((s) => s.driver);
  const rates = useStore((s) => s.rates);
  const setDriver = useStore((s) => s.setDriver);
  const setDayJobs = useStore((s) => s.setDayJobs);
  const updateJob = useStore((s) => s.updateJob);
  const setView = useStore((s) => s.setView);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [removing, setRemoving] = useState<{ job: Job; name: string } | null>(null);
  const setStatus = useStore((s) => s.setStatus);
  const iconCards = useStore((s) => s.cardButtons) === 'icons';
  const [openDone, setOpenDone] = useState<string | null>(null);

  const day = dayOf(all);
  const current = day.mode === 'solo' ? solo : lift;
  const anyPlan = current.plan ?? solo.plan ?? lift.plan;
  // In best-order mode the list follows the plan; otherwise it is the order the driver set.
  const progress = dayProgress(day, places);
  const settled = progress.finished.length;
  const allDone = settled > 0 && !progress.remaining.length;
  // Finished jobs sit at the top, in the order they were done. In best-order mode the rest follow the plan; otherwise the order the driver set.
  const toDo = day.autoOrder && anyPlan ? [...anyPlan.order.map((id) => progress.remaining.find((j) => j.id === id)).filter((j): j is Job => !!j), ...progress.remaining.filter((j) => !anyPlan.order.includes(j.id))] : progress.remaining;
  const ordered: Job[] = [...progress.finished, ...toDo];
  const gaps = driverGaps(day, places);
  const dayPay = totals(day.jobs, rates);
  const home = homeOf(day, places);
  const homePc = normPostcode(day.home.postcode);
  const finishedAt = Math.max(0, ...progress.finished.map((j) => j.settledAt ?? 0));
  const goHome = () => progress.from && home && openNav({ to: home, from: progress.from, by: progress.fromJob?.carryover ? 'drive' : 'transit', title: `Home to ${home.postcode || home.area || 'home'}` });
  // Cars taken home on an earlier day and not yet given a delivery.
  const waiting = all.jobs.filter((j) => j.carryover && j.date && j.date < day.date && !j.deliveredOn && j.status !== 'failed');

  const saveJobs = (jobs: Job[], autoOrder = day.autoOrder) => {
    setDayJobs(day.date, jobs);
    if (autoOrder !== day.autoOrder) setDriver({ autoOrder });
  };
  const move = (id: string, by: number) => {
    const list = [...ordered];
    const i = list.findIndex((j) => j.id === id);
    const to = i + by;
    if (to < 0 || to >= list.length) return;
    [list[i], list[to]] = [list[to], list[i]];
    saveJobs(list, false);
  };
  const setCarryover = (id: string, on: boolean) => saveJobs(ordered.map((j) => (j.id === id ? { ...j, carryover: on } : on ? { ...j, carryover: false } : j)));
  const patch = (id: string, p: Partial<Job>) => saveJobs(ordered.map((j) => (j.id === id ? { ...j, ...p } : j)));

  // A toll the route crosses, added in one tap at the price paid last time.
  const tollsUsed = useStore((s) => s.tollsUsed);
  const rememberToll = useStore((s) => s.rememberToll);
  const offeredTolls = (job: Job) => (job.routeTolls ?? []).filter((id) => !job.tolls?.some((t) => t.key === id) && !job.tollsSkipped?.includes(id));
  const addRouteToll = (job: Job, id: string) => {
    const toll = tollToAdd(id, tollsUsed);
    if (!toll) return setEditing(job.id);
    patch(job.id, { tolls: [...(job.tolls ?? []), toll] });
    rememberToll(toll);
    const account = tollById(id)?.account;
    if (account == null || toll.amount === account) return toast(`Added the ${toll.name} toll, ${money(toll.amount)}`);
    toast(`Added the ${toll.name} toll, ${money(toll.amount)}`, {
      label: `Account ${money(account)}`,
      run: () => {
        const now = useStore.getState().driver.jobs.find((j) => j.id === job.id);
        if (!now) return;
        const cheaper = { ...toll, amount: account };
        updateJob(job.id, { tolls: (now.tolls ?? []).map((t) => (t.key === id ? cheaper : t)) });
        rememberToll(cheaper);
      },
    });
  };

  const deliverToday = (carry: Job) => {
    // Yesterday's carryover is at home, so its delivery starts there.
    const from = homePc ?? normPostcode(day.start.postcode) ?? '';
    const delivery: Job = { id: uid(), ref: carry.ref, collect: from, deliver: carry.deliver, deliverAt: carry.deliverAt, carryover: false, reg: carry.reg, inspection: carry.inspection, sheetMiles: carry.sheetMiles, roadMiles: carry.roadMiles, paidMiles: carry.paidMiles, carriedFrom: carry.id };
    saveJobs([...ordered, delivery]);
    updateJob(carry.id, { deliveredOn: day.date });
    // Without both ends it cannot be planned, so open it for the driver to finish.
    if (!delivery.collect || !delivery.deliver) setEditing(delivery.id);
  };

  return (
    <>
      <div className="pad">
        <DayAndTime date={day.date} leaveAt={day.leaveAt} onChange={setDriver} />

        <StartField label="Start from" value={day.start} onChange={(start) => setDriver({ start })} places={places} />
        <p className="hint home-note">
          {homePc ? <>You finish the day at home, {homePc}. </> : <>You finish back where you start. </>}
          {homePc && normPostcode(day.start.postcode) !== homePc && (
            <>
              <button type="button" className="link" onClick={() => setDriver({ start: { postcode: homePc, place: null } })}>
                Start from home
              </button>{' '}
              ·{' '}
            </>
          )}
          <button type="button" className="link" onClick={() => setView('settings')}>
            {homePc ? 'Change home' : 'Add your home'}
          </button>
        </p>
        {placesError && <p className="hint bad">{placesError}</p>}

        {allDone && (
          <div className="day-sum" role="status">
            <b>
              <i>
                <Icon name="check" size={18} />
              </i>
              All {settled} {settled === 1 ? 'job' : 'jobs'} done
            </b>
            <div className="num">
              <span>
                <strong>{money(dayPay.earned)}</strong>earned today
              </span>
              <span>
                <strong>{Math.round(dayPay.miles)} mi</strong>on jobs
              </span>
              {finishedAt > 0 && (
                <span>
                  <strong>{fmtTime(finishedAt)}</strong>finished
                </span>
              )}
            </div>
          </div>
        )}

        {day.jobs.length > 0 && !allDone && (
          <>
        <h2 className="sec">How are you getting between jobs?</h2>
        <div className="cmp">
          <ModeTile allDone={allDone} kind="solo" title="Solo" on={day.mode === 'solo'} state={solo} onPick={() => setDriver({ mode: 'solo' })} detail={(p) => `${fmtDur(p.gapMins)} bus, train and foot${p.fare?.lines.length ? ` · fares ${fareText(p.fare)}` : ''}`} />
          <ModeTile allDone={allDone} kind="lift" title="With a lift" on={day.mode === 'lift'} state={lift} onPick={() => setDriver({ mode: 'lift' })} detail={(p) => `${Math.round(p.gapMiles)} miles in the lift car`} />
        </div>
          </>
        )}

        {day.jobs.length > 0 && (
        <div className="sec-row">
          <h2 className="sec">
            {allDone ? "Today's jobs" : 'Jobs'}
            {day.jobs.length > 0 && <span className="sec-pay num"> · {money(dayPay.earned + dayPay.toCome)} for the day</span>}
          </h2>
          {day.jobs.length > 1 && !allDone &&
            (day.autoOrder ? (
              <span className="tag good">{anyPlan?.ordersChecked ? `Shortest of ${anyPlan.ordersChecked} orders` : 'Best order'}</span>
            ) : (
              <button type="button" className="link" onClick={() => setDriver({ autoOrder: true })}>
                Your order. Use the best order
              </button>
            ))}
        </div>
        )}

        {waiting.map((carry) => (
          <div key={carry.id} className="carry">
            <div>
              <b>
                You took {carry.ref ? `#${carry.ref}` : 'a car'} home on {fmtDate(carry.date as string)}
              </b>
              <span>
                {carry.collect}
                {carry.deliver ? ` → ${carry.deliver}` : ''}. It is paid when you deliver it.
              </span>
            </div>
            <button type="button" className="btn dark" onClick={() => deliverToday(carry)}>
              Deliver it this day
            </button>
          </div>
        ))}

        {!day.jobs.length && !adding && (
          <div className="no-jobs">
            <svg width="72" height="72" viewBox="0 0 100 100" aria-hidden="true">
              <path d="M28 74 C28 52, 72 58, 72 30" fill="none" stroke="currentColor" strokeWidth="9" strokeLinecap="round" />
              <circle cx="28" cy="74" r="9" fill="var(--bg)" stroke="currentColor" strokeWidth="6" />
              <circle cx="72" cy="28" r="9" fill="#06c167" />
            </svg>
            <h2>No jobs yet</h2>
            <p>Add them from screenshots of your job email, or type in the postcodes.</p>
            <button type="button" className="btn dark wide" onClick={onImport}>
              <Icon name="image" size={20} /> Add from screenshots
            </button>
            <button type="button" className="btn soft wide" onClick={() => setAdding(true)}>
              <Icon name="plus" size={18} /> Type in postcodes
            </button>
          </div>
        )}

        <ol className="jobs">
          {ordered.map((job, i) => {
            const leg = anyPlan?.legs.find((l) => l.jobId === job.id);
            const badC = places[job.collect] === null;
            const badD = !job.carryover && places[job.deliver] === null;
            const pay = payFor(job, rates);
            if (editing === job.id) {
              return (
                <li key={job.id} className="job editing">
                  <JobForm withPay initial={job} saveLabel="Save job" onCancel={() => setEditing(null)} onSave={(j) => (saveJobs(ordered.map((x) => (x.id === j.id ? j : j.carryover ? { ...x, carryover: false } : x))), setEditing(null))} />
                </li>
              );
            }
            if (job.status && openDone !== job.id) {
              return (
                <li key={job.id} className={`done-line${job.status === 'failed' ? ' failed' : job.failedJob ? ' fj' : ''}`}>
                  <button type="button" onClick={() => setOpenDone(job.id)} aria-label={`Job ${i + 1}${job.ref ? ` #${job.ref}` : ''}, ${job.status === 'done' ? 'done' : 'aborted'}. Open it`}>
                    <i>
                      <Icon name={job.status === 'failed' ? 'x' : 'check'} size={14} />
                    </i>
                    <span>
                      <b>
                        <span className="nw">{job.collect || '?'}</span> <span className="nw">→ {job.carryover ? job.deliver || 'home' : job.deliver || '?'}</span>
                      </b>
                      <small className="num">
                        {job.status === 'done' ? 'Done' : 'Aborted'}
                        {job.settledAt && job.date && todayLondon(job.settledAt) !== job.date ? ` ${fmtDate(todayLondon(job.settledAt))}` : ''}
                        {job.settledAt ? ` ${fmtTime(job.settledAt)}` : ''}
                        {job.ref ? ` · #${job.ref}` : ''}
                        {totalChargeMins(job) > 0 ? ` · charged ${fmtChargeDur(totalChargeMins(job))}` : ''}
                        {job.status === 'done' && job.failedJob ? ' · failed job' : ''}
                        {abortNote(job)}
                        {job.status === 'failed' && job.vmoAt == null ? ' · VMO not in' : ''}
                      </small>
                    </span>
                    <em className="num">{pay.waiting === 'carryover' ? (deliveryOf(job, all.jobs)?.date ? `Pay on ${fmtDate(deliveryOf(job, all.jobs)!.date!).replace(/^\w+ /, '')}` : 'When delivered') : money(pay.total)}</em>
                  </button>
                </li>
              );
            }
            const hasSpot = !!(spotOf(job, 'collect') || spotOf(job, 'deliver'));
            const tollTotal = (job.tolls ?? []).reduce((sum, t) => sum + t.amount, 0);
            const hasTolls = !!(job.tolls?.length);
            const inspectText = Number.isInteger(rates.inspection) ? `+£${rates.inspection}` : `+${money(rates.inspection)}`;
            return (
              <li key={job.id} className={`job${job.status ? ' settled' : ''}${iconCards ? ' icon-mode' : ''}`}>
                <RouteThumb coords={leg?.coords} label={String(i + 1)} />
                <div className="job-main">
                  <div className="job-h">
                    <b>Job {i + 1}</b>
                    {job.ref && <span className="num">#{job.ref}</span>}
                    {job.reg && <span>{job.reg}</span>}
                  </div>
                  <div className="job-rt">
                    <span className="nw">{job.collect || 'Collect from?'}</span>{' '}
                    <span className="nw">
                      <i>→</i> {job.carryover ? job.deliver || 'home' : job.deliver || 'deliver to?'}
                    </span>
                  </div>
                  {(spotOf(job, 'collect') || spotOf(job, 'deliver')) && (
                    <div className="job-spot">
                      {spotOf(job, 'collect') && (
                        <div>
                          <i>From</i> {spotOf(job, 'collect')!.label}
                        </div>
                      )}
                      {spotOf(job, 'deliver') && (
                        <div>
                          <i>To</i> {spotOf(job, 'deliver')!.label}
                        </div>
                      )}
                    </div>
                  )}
                  <div className="job-m num">
                    {job.status ? (
                      <>
                        {job.status === 'done' ? 'Done' : 'Aborted'}
                        {job.settledAt ? ` at ${fmtTime(job.settledAt)}` : ''}
                        {job.roadMiles ?? job.sheetMiles ? ` · ${fmtMiles((job.roadMiles ?? job.sheetMiles) as number)}` : ''}
                      </>
                    ) : leg && job.carryover ? (
                      <>
                        {leg.payMiles != null && (
                          <>
                            <strong>{fmtMiles(leg.payMiles)}</strong> to {job.deliver} ·{' '}
                          </>
                        )}
                        {fmtMiles(leg.miles)} home tonight, {fmtDur(leg.mins)}
                      </>
                    ) : leg ? (
                      <>
                        <strong>{fmtMiles(leg.miles)}</strong> · {fmtDur(leg.mins)}
                      </>
                    ) : badC || badD ? (
                      <span className="bad">We can't find {badC ? job.collect : job.deliver}. Edit this job.</span>
                    ) : !job.collect || (!job.carryover && !job.deliver) ? (
                      <span className="bad">Add the missing postcode. Edit this job.</span>
                    ) : (
                      'Working out the road…'
                    )}
                    {job.liftFrom && <span> · lift from {job.liftFrom}</span>}
                  </div>
                  <div className="job-pay num">
                    {pay.waiting === 'carryover' ? <span>Paid when delivered</span> : <b>{money(pay.total)}</b>}
                    {pay.waiting !== 'carryover' && pay.lines.length > 1 && <span>{pay.lines.map((l) => `${l.label} ${money(l.amount)}`).join(' + ')}</span>}
                  </div>
                  <div className="job-tags">
                    <button type="button" className={`tag toggle-tag${job.carryover ? ' good' : ''}`} aria-pressed={job.carryover} onClick={() => setCarryover(job.id, !job.carryover)}>
                      {job.carryover ? 'Carryover: going home with you' : 'Mark as carryover'}
                    </button>
                    <ChargePill job={job} no={i + 1} />
                    {!iconCards && (
                      <>
                        <button type="button" className={`tag toggle-tag${job.inspection ? ' good' : ''}`} aria-pressed={!!job.inspection} onClick={() => patch(job.id, { inspection: !job.inspection })}>
                          {job.inspection ? `Inspection +${money(rates.inspection)}` : 'Inspection?'}
                        </button>
                        {!job.status &&
                          (hasSpot ? (
                            <span className="tag good">Exact address</span>
                          ) : (
                            <button type="button" className="tag add" onClick={() => setEditing(job.id)} aria-label={`Add the exact address for job ${i + 1}`}>
                              + Exact address
                            </button>
                          ))}
                        {(job.tolls ?? []).map((t) => (
                          <span key={t.key} className="tag toll">
                            {t.name} {money(t.amount)}
                          </span>
                        ))}
                      </>
                    )}
                    {offeredTolls(job).map((id) => (
                      <span key={id} className="tag-pair">
                        <button type="button" className="tag add" onClick={() => addRouteToll(job, id)} aria-label={`Add the ${tollById(id)?.name} toll to job ${i + 1}`}>
                          + {tollById(id)?.name} toll
                        </button>
                        <button type="button" className="tag add tag-x" onClick={() => patch(job.id, { tollsSkipped: [...(job.tollsSkipped ?? []), id] })} aria-label={`No ${tollById(id)?.name} toll on job ${i + 1}`}>
                          <Icon name="x" size={12} />
                        </button>
                      </span>
                    ))}
                    {!iconCards && !hasTolls && !offeredTolls(job).length && (
                      <button type="button" className="tag add" onClick={() => setEditing(job.id)} aria-label={`Add a toll to job ${i + 1}`}>
                        + Toll
                      </button>
                    )}
                    {job.failedJob && <span className="tag fj">Failed job{job.failedPay ? ` +${money(job.failedPay)}` : ''}</span>}
                  </div>
                  {!iconCards && (
                    <>
                      <PhotosRow job={job} no={i + 1} />
                      {job.status === 'failed' ? (
                        <button type="button" className="done-row failed" onClick={() => setStatus(job.id, undefined)} aria-label={`Job ${i + 1} is aborted. Tap to put it back to do`}>
                          <Icon name="x" size={16} /> Aborted · {money(pay.total)}{abortNote(job)}{job.vmoAt == null ? ' · VMO not in' : ''}
                          <em>Undo</em>
                        </button>
                      ) : (
                        <button type="button" className={`done-row${job.status === 'done' ? ' on' : ''}`} aria-pressed={job.status === 'done'} onClick={() => setStatus(job.id, job.status === 'done' ? undefined : 'done')}>
                          <Icon name="check" size={16} /> {job.status === 'done' ? 'Done' : 'Mark as done'}
                        </button>
                      )}
                    </>
                  )}
                </div>
                <div className="job-acts">
                  <button type="button" className="icon-btn small" aria-label={`Move job ${i + 1} up`} disabled={!!job.status || i <= settled} onClick={() => move(job.id, -1)}>
                    <Icon name="up" size={16} />
                  </button>
                  <button type="button" className="icon-btn small" aria-label={`Move job ${i + 1} down`} disabled={!!job.status || i === ordered.length - 1} onClick={() => move(job.id, 1)}>
                    <Icon name="down" size={16} />
                  </button>
                  <i className="acts-sep" aria-hidden="true" />
                  <button type="button" className="icon-btn small" aria-label={`Edit job ${i + 1}`} onClick={() => setEditing(job.id)}>
                    <Icon name="edit" size={16} />
                  </button>
                  <button type="button" className="icon-btn small" aria-label={`Remove job ${i + 1}`} onClick={() => setRemoving({ job, name: job.ref ? `job #${job.ref}` : `job ${i + 1}` })}>
                    <Icon name="x" size={16} />
                  </button>
                </div>
                {iconCards && (
                  <>
                    <div className={`job-dock${job.status === 'failed' ? ' four' : ''}`}>
                      <button
                        type="button"
                        className={`job-dock-btn${job.inspection ? ' on-green' : ''}`}
                        aria-pressed={!!job.inspection}
                        aria-label={job.inspection ? `Inspection included, +${money(rates.inspection)}` : `Inspection for job ${i + 1}`}
                        title={job.inspection ? `Inspection +${money(rates.inspection)}` : 'Inspection?'}
                        onClick={() => patch(job.id, { inspection: !job.inspection })}
                      >
                        <Icon name="inspect" size={17} />
                        <span className="num">{job.inspection ? inspectText : 'Inspect'}</span>
                      </button>
                      <button
                        type="button"
                        className={`job-dock-btn${hasSpot ? ' on-green' : ''}`}
                        aria-label={hasSpot ? `Edit exact address for job ${i + 1}` : `Add the exact address for job ${i + 1}`}
                        title={hasSpot ? 'Exact address set' : 'Add exact address'}
                        onClick={() => setEditing(job.id)}
                      >
                        <Icon name="pin" size={17} />
                        <span>{hasSpot ? 'Pinned' : 'Address'}</span>
                      </button>
                      <button
                        type="button"
                        className={`job-dock-btn${hasTolls ? ' on-blue' : ''}`}
                        aria-label={hasTolls ? `Tolls ${money(tollTotal)} on job ${i + 1}. Edit` : `Add a toll to job ${i + 1}`}
                        title={hasTolls ? (job.tolls ?? []).map((t) => `${t.name} ${money(t.amount)}`).join(', ') : 'Add a toll'}
                        onClick={() => setEditing(job.id)}
                      >
                        <Icon name="toll" size={17} />
                        <span className="num">{hasTolls ? money(tollTotal) : 'Toll'}</span>
                      </button>
                      <PhotosRow job={job} no={i + 1} compact />
                      {job.status !== 'failed' && (
                        <button
                          type="button"
                          className={`job-dock-btn solid done-tile${job.status === 'done' ? ' on-done' : ''}`}
                          aria-pressed={job.status === 'done'}
                          aria-label={job.status === 'done' ? `Job ${i + 1} is done. Tap to undo` : `Mark job ${i + 1} as done`}
                          title={job.status === 'done' ? 'Done' : 'Mark as done'}
                          onClick={() => setStatus(job.id, job.status === 'done' ? undefined : 'done')}
                        >
                          <Icon name="doneCircle" size={17} />
                          <span>Done</span>
                        </button>
                      )}
                    </div>
                    {job.status === 'failed' && (
                      <button type="button" className="done-row failed job-dock-failed" onClick={() => setStatus(job.id, undefined)} aria-label={`Job ${i + 1} is aborted. Tap to put it back to do`}>
                        <Icon name="x" size={16} /> Aborted · {money(pay.total)}{abortNote(job)}{job.vmoAt == null ? ' · VMO not in' : ''}
                        <em>Undo</em>
                      </button>
                    )}
                  </>
                )}
              </li>
            );
          })}
        </ol>

        {openDone && day.jobs.some((j) => j.id === openDone && j.status) && (
          <button type="button" className="link" onClick={() => setOpenDone(null)}>
            Close the finished job
          </button>
        )}

        {adding ? (
          <div className="job editing">
            <JobForm withPay saveLabel="Add job" onCancel={() => setAdding(false)} onSave={(j) => (saveJobs([...ordered.map((x) => (j.carryover ? { ...x, carryover: false } : x)), j]), setAdding(false))} />
          </div>
        ) : (
          day.jobs.length > 0 && (
            <button type="button" className="add" onClick={() => setAdding(true)}>
              <Icon name="plus" size={16} /> Add a job by postcode
            </button>
          )
        )}
      </div>

      <RemoveJobDialog job={removing?.job ?? null} name={removing?.name ?? ''} onClose={() => setRemoving(null)} />

      {day.jobs.length > 0 &&
        (allDone ? (
          <ActionBar onImport={onImport} goLabel="Go home" goIcon="home" goDisabled={!home || !progress.from} onGo={goHome} />
        ) : (
          <ActionBar onImport={onImport} goLabel="See route" onGo={() => setView('result')} goDisabled={!!gaps} hint={gaps} />
        ))}
    </>
  );
}
