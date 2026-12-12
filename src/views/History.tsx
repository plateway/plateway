import { useEffect, useRef, useState } from 'react';
import { Icon, Segmented, toast, Toggle } from '../components/bits';
import { abortNote, carriedOverFrom, closedAt, deliveryOf, DEFAULT_RATES, money, paidMiles, payCutoff, payday, PAY_WEEK, payFor, payWeekOf, totals, weeklyDeductions, weekStatement, type Rates } from '../lib/pay';
import { addDays, fmtDate, fmtTime, londonToEpoch, todayLondon } from '../lib/time';
import type { Job } from '../lib/types';
import { TollsField } from '../components/TollsField';
import { ChargeHistorySection } from '../components/ChargeSheet';
import { fmtChargeDur, totalChargeMins } from '../lib/charging';
import { PaySwitch } from './Stats';
import { tollTotal } from '../lib/tolls';
import { makeBackup, readBackup, useStore } from '../store';

type Status = 'todo' | 'done' | 'failed';
const STATUS_LABEL: Record<Status, string> = { todo: 'To do', done: 'Done', failed: 'Aborted' };
const statusOf = (job: Job): Status => job.status ?? 'todo';

/** A number box that keeps what is typed, and reports a number only when it is one. */
/** The abort job number: the job's own number, or a new one the office gave. */
export function AbortRefField({ value, jobRef, onChange }: { value: string; jobRef?: string; onChange: (v: string) => void }) {
  const missing = value.trim() === '';
  return (
    <label className="mini">
      <span>Abort job number</span>
      <input value={value} inputMode="numeric" autoComplete="off" placeholder={jobRef || 'e.g. 12345678'} onChange={(e) => onChange(e.target.value)} aria-invalid={missing} />
      <em className={missing ? 'bad' : ''}>{missing ? 'Fill this in: the same job number, or the new one you were given.' : value.trim() === jobRef ? 'Same as the job number. Change it if you were given a new one.' : 'A new number for the abort.'}</em>
      {jobRef && value.trim() !== jobRef && (
        <button type="button" className="link" onClick={() => onChange(jobRef)}>
          Use the job number, #{jobRef}
        </button>
      )}
    </label>
  );
}

/** A job that failed before and was completed this time. It is paid a bonus and shows orange. */
function FailedJobField({ job }: { job: Job }) {
  const rates = useStore((s) => s.rates);
  const updateJob = useStore((s) => s.updateJob);
  const turn = (on: boolean) => {
    // A bonus already typed under Other pay moves across, so it is not paid twice.
    if (on && job.failedPay == null && job.extraPay) {
      updateJob(job.id, { failedJob: true, failedPay: job.extraPay, extraPay: undefined });
      toast(`Moved ${money(job.extraPay)} from Other pay to the failed job bonus`);
      return;
    }
    updateJob(job.id, { failedJob: on || undefined });
  };
  return (
    <>
      <Toggle checked={!!job.failedJob} onChange={turn}>
        Failed job, completed this time
      </Toggle>
      {job.failedJob && (
        <NumField key="fj" label="Failed job bonus (£)" value={job.failedPay} placeholder={`${rates.failedMin} to ${rates.failedMax}`} onChange={(v) => updateJob(job.id, { failedPay: v })} hint="On top of the move, miles and inspection" />
      )}
    </>
  );
}

/** When a job was marked done or aborted. That time decides its pay week, so it can be put right if it was ticked late. */
function ClosedTimeField({ job }: { job: Job }) {
  const updateJob = useStore((s) => s.updateJob);
  const closed = closedAt(job);
  const day = todayLondon(closed);
  const week = payWeekOf(job);
  const isCutoffDay = new Date(`${day}T12:00:00Z`).getUTCDay() === PAY_WEEK.cutoffDay;
  const why = isCutoffDay && PAY_WEEK.cutoffTime !== '23:59' ? (payCutoff(closed) === day ? `Before ${PAY_WEEK.cutoffTime} on the cut-off Thursday, so it counts this week.` : `After ${PAY_WEEK.cutoffTime} on the cut-off Thursday, so it joins the next week.`) : '';
  return (
    <label className="mini">
      <span>{job.status === 'failed' ? 'Marked aborted at' : 'Marked done at'}{day !== job.date ? ` (${fmtDate(day)})` : ''}</span>
      <input
        type="time"
        value={fmtTime(closed)}
        onChange={(e) => {
          if (!e.target.value) return;
          const settledAt = londonToEpoch(day, e.target.value);
          const next = payWeekOf({ ...job, settledAt });
          updateJob(job.id, { settledAt });
          if (next !== week) toast(`Moved to the week paid ${fmtDate(payday(next))}`);
        }}
      />
      <em>{`Paid ${fmtDate(payday(week))}.${why ? ` ${why}` : ''}`}</em>
    </label>
  );
}

function NumField({ label, value, onChange, placeholder, hint }: { label: string; value: number | undefined; onChange: (v: number | undefined) => void; placeholder?: string; hint?: string }) {
  const [text, setText] = useState(value != null ? String(value) : '');
  // Follow a change made elsewhere, such as a bonus moved out of Other pay, but keep a half-typed "2." as it is.
  useEffect(() => {
    setText((t) => (Number(t.trim() || NaN) === value || (t.trim() === '' && value == null) ? t : value != null ? String(value) : ''));
  }, [value]);
  const bad = text.trim() !== '' && !Number.isFinite(Number(text));
  return (
    <label className="mini">
      <span>{label}</span>
      <input
        value={text}
        inputMode="decimal"
        placeholder={placeholder}
        onChange={(e) => {
          setText(e.target.value);
          const t = e.target.value.trim();
          if (t === '') onChange(undefined);
          else if (Number.isFinite(Number(t))) onChange(Number(t));
        }}
      />
      <em className={bad ? 'bad' : ''}>{bad ? 'Use a number, like 25.' : (hint ?? '')}</em>
    </label>
  );
}

export function RatesDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const rates = useStore((s) => s.rates);
  const setRates = useStore((s) => s.setRates);
  const ref = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<Rates>(rates);
  const [round, setRound] = useState(0);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setDraft(rates);
      setRound((r) => r + 1);
      d.showModal();
    }
    if (!open && d.open) d.close();
  }, [open]);
  const set = (p: Partial<Rates>) => setDraft((r) => ({ ...r, ...p }));
  const ok =
    [draft.perMove, draft.includedMiles, draft.perMileAfter, draft.inspection].every((n) => Number.isFinite(n) && n >= 0) &&
    [draft.chargePerHour, draft.adminFee, draft.insuranceFee].every((n) => n == null || (Number.isFinite(n) && n >= 0));
  return (
    <dialog ref={ref} className="sheet-dialog" onClose={onClose} onClick={(e) => e.target === ref.current && onClose()} aria-labelledby="rates-title">
      <div className="dialog-body" key={round}>
        <h2 id="rates-title">What a job pays</h2>
        <p className="muted">Used for jobs still to do. Jobs already marked done or aborted keep the rates they were paid at.</p>
        <div className="rates">
          <NumField label="Each move (£)" value={draft.perMove} onChange={(v) => set({ perMove: v ?? NaN })} />
          <NumField label="Miles covered by that" value={draft.includedMiles} onChange={(v) => set({ includedMiles: v ?? NaN })} />
          <NumField label="Each mile after (pence)" value={Math.round(draft.perMileAfter * 1000) / 10} onChange={(v) => set({ perMileAfter: v == null ? NaN : v / 100 })} />
          <NumField label="Inspection extra (£)" value={draft.inspection} onChange={(v) => set({ inspection: v ?? NaN })} />
          <NumField label="Weekly admin fee (£)" value={draft.adminFee ?? 0} onChange={(v) => set({ adminFee: v ?? 0 })} />
          <NumField label="Weekly insurance (£)" value={draft.insuranceFee ?? 0} onChange={(v) => set({ insuranceFee: v ?? 0 })} />
          <NumField label="EV charging (£/hr, optional)" value={draft.chargePerHour || undefined} placeholder="0" onChange={(v) => set({ chargePerHour: v ?? 0 })} hint="Leave blank to type per job" />
        </div>
        <p className="muted">An aborted job pays the move plus the bonus you type in, usually {money(rates.failedMin)} to {money(rates.failedMax)}. It doesn't pay the inspection or miles.</p>
        {!ok && <p className="hint bad">Fill in every rate with a number.</p>}
        <div className="dialog-actions">
          <button type="button" className="btn ghost" onClick={() => (setDraft(DEFAULT_RATES), setRound((r) => r + 1))}>
            Back to standard
          </button>
          <button type="button" className="btn dark grow" disabled={!ok} onClick={() => (setRates(draft), onClose())}>
            Save rates
          </button>
        </div>
      </div>
    </dialog>
  );
}

function JobEditor({ job }: { job: Job }) {
  const rates = useStore((s) => s.rates);
  const updateJob = useStore((s) => s.updateJob);
  const setStatus = useStore((s) => s.setStatus);
  const removeJob = useStore((s) => s.removeJob);
  const pay = payFor(job, rates);
  const status = statusOf(job);
  const source = job.paidMiles != null ? 'You typed this' : job.sheetMiles != null ? 'From the job sheet' : job.roadMiles != null ? 'From the road distance' : 'Not known yet';
  return (
    <div className="job-edit">
      <Segmented
        flat
        wide
        label="What happened"
        value={status}
        onChange={(s) => setStatus(job.id, s === 'todo' ? undefined : s)}
        options={(['todo', 'done', 'failed'] as Status[]).map((id) => ({ id, label: STATUS_LABEL[id] }))}
      />
      {status !== 'todo' && <ClosedTimeField job={job} />}
      {status === 'failed' ? (
        <>
          <NumField key="failed" label="Bonus offered (£)" value={job.failedPay} placeholder={`${rates.failedMin} to ${rates.failedMax}`} onChange={(v) => updateJob(job.id, { failedPay: v })} hint={`Usually ${money(rates.failedMin)} to ${money(rates.failedMax)}, on top of the move`} />
          <AbortRefField value={job.abortRef ?? ''} jobRef={job.ref} onChange={(v) => updateJob(job.id, { abortRef: v.trim() || undefined })} />
          <Toggle checked={job.vmoAt != null} onChange={(on) => updateJob(job.id, { vmoAt: on ? Date.now() : undefined })}>
            VMO submitted
          </Toggle>
          <p className="hint">{job.vmoAt != null ? 'In by Thursday, it is paid the Tuesday after.' : 'Without the VMO, it is paid a week later.'}</p>
        </>
      ) : (
        !job.carryover && (
          <>
            <NumField key="miles" label="Miles paid" value={job.paidMiles} placeholder={paidMiles(job) != null ? String(paidMiles(job)) : 'e.g. 74'} onChange={(v) => updateJob(job.id, { paidMiles: v })} hint={source} />
            <Toggle checked={!!job.inspection} onChange={(inspection) => updateJob(job.id, { inspection })}>
              Inspection job (+{money(rates.inspection)})
            </Toggle>
            <FailedJobField job={job} />
          </>
        )
      )}
      <TollsField value={job.tolls ?? []} onChange={(tolls) => updateJob(job.id, { tolls: tolls.length ? tolls : undefined })} onRoute={job.routeTolls} />
      <ChargeHistorySection job={job} />
      <NumField key="other" label="Other pay (£)" value={job.extraPay} placeholder="0" onChange={(v) => updateJob(job.id, { extraPay: v })} hint="Anything else added or taken off" />
      <div className="breakdown num">
        {pay.waiting === 'carryover' && <p>A carryover is paid when you deliver it, on the day you deliver it.</p>}
        {pay.waiting === 'miles' && <p>Miles are not known yet, so this is the move only.</p>}
        {pay.lines.map((l) => (
          <div key={l.label}>
            <span>{l.label}</span>
            <span>{money(l.amount)}</span>
          </div>
        ))}
        {status === 'failed' && job.inspection && (
          <div className="soft-line">
            <span>Inspection</span>
            <span>Not paid when aborted</span>
          </div>
        )}
        <div className="sum-line">
          <span>This job</span>
          <span>{money(pay.total)}</span>
        </div>
        {tollTotal(job) > 0 && (
          <div className="soft-line">
            <span>Tolls, claimed as expenses</span>
            <span>{money(tollTotal(job))}</span>
          </div>
        )}
      </div>
      {job.rates && (job.rates.perMove !== rates.perMove || job.rates.perMileAfter !== rates.perMileAfter || job.rates.includedMiles !== rates.includedMiles || job.rates.inspection !== rates.inspection) && (
        <p className="hint">Paid at the rates in force when it was marked, not today's rates.</p>
      )}
      <button
        type="button"
        className="link danger"
        onClick={() => {
          const undo = removeJob(job.id);
          if (undo) toast('Job removed', { label: 'Undo', run: undo });
        }}
      >
        Remove this job
      </button>
    </div>
  );
}

export function BackupBox() {
  const restoreBackup = useStore((s) => s.restoreBackup);
  const count = useStore((s) => s.driver.jobs.length);
  const picker = useRef<HTMLInputElement>(null);
  const download = () => {
    const blob = new Blob([JSON.stringify(makeBackup())], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `plateway-backup-${todayLondon()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('Backup saved. Keep it somewhere safe, like Files or iCloud Drive.');
  };
  const restore = async (file: File | undefined) => {
    if (!file) return;
    const backup = readBackup(await file.text());
    if (typeof backup === 'string') return toast(backup);
    const when = new Date(backup.savedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    if (count && !window.confirm(`Replace the ${count} jobs on this phone with the ${backup.jobs.length} jobs in the backup from ${when}?`)) return;
    restoreBackup(backup);
    toast(`Restored ${backup.jobs.length} jobs from ${when}.`);
  };
  return (
    <div className="backup">
      <div>
        <b>Keep a copy</b>
        <span>Your history is only on this phone. Save a backup now and then, and restore it on a new phone.</span>
      </div>
      <div className="backup-acts">
        <button type="button" className="chip-btn" onClick={download} disabled={!count}>
          Save backup
        </button>
        <button type="button" className="chip-btn" onClick={() => picker.current?.click()}>
          Restore
        </button>
        <input ref={picker} type="file" accept="application/json,.json" hidden aria-label="Choose a backup file" onChange={(e) => (restore(e.target.files?.[0]), (e.target.value = ''))} />
      </div>
    </div>
  );
}

/** Moves between pay weeks: Friday to Thursday, paid the Tuesday after. */
function useWeek() {
  const date = useStore((s) => s.driver.date);
  return useState(() => payCutoff(date === todayLondon() ? Date.now() : londonToEpoch(date, '18:00')));
}

function WeekNav({ week, setWeek, onMove }: { week: string; setWeek: (w: string) => void; onMove?: () => void }) {
  const thisWeek = payCutoff(Date.now());
  const fullDay = PAY_WEEK.cutoffTime === '23:59';
  const noon = PAY_WEEK.cutoffTime === '12:00' ? '12pm' : PAY_WEEK.cutoffTime;
  return (
    <div className="band-nav">
      <button type="button" className="icon-btn small" aria-label="Earlier pay week" onClick={() => (setWeek(addDays(week, -7)), onMove?.())}>
        <Icon name="back" size={16} />
      </button>
      <span>
        {week === thisWeek ? 'This pay week' : `Paid ${fmtDate(payday(week))}`}
        <small>
          {fullDay ? `Jobs ${fmtDate(addDays(week, -6))} to ${fmtDate(week)}` : `Jobs closed ${fmtDate(addDays(week, -7))} ${noon} to ${fmtDate(week)} ${noon}`}
          {week === thisWeek ? `, paid ${fmtDate(payday(week))}` : ''}
        </small>
      </span>
      <button type="button" className="icon-btn small flip" aria-label="Later pay week" onClick={() => (setWeek(addDays(week, 7)), onMove?.())}>
        <Icon name="back" size={16} />
      </button>
    </div>
  );
}

function NoJobsYet() {
  const setView = useStore((s) => s.setView);
  return (
    <div className="empty-block">
      <p className="empty">No jobs yet. Every job you plan is kept here, with what it pays.</p>
      <button type="button" className="btn dark" onClick={() => setView('setup')}>
        Plan a day
      </button>
    </div>
  );
}

/** Every job, by pay week and day, each opening to mark it and fix its pay. */
export function History() {
  const driver = useStore((s) => s.driver);
  const rates = useStore((s) => s.rates);
  const setDriver = useStore((s) => s.setDriver);
  const setView = useStore((s) => s.setView);
  const [week, setWeek] = useWeek();
  const [open, setOpen] = useState<string | null>(null);

  const inWeek = driver.jobs.filter((j) => payWeekOf(j) === week);
  const t = totals(inWeek, rates, driver.jobs);
  const weekChargeMins = inWeek.reduce((sum, j) => sum + totalChargeMins(j), 0);
  const days = [...new Set(inWeek.map((j) => j.date as string))].sort();
  const plan = (date: string) => (setDriver({ date }), setView('setup'));

  return (
    <div className="pad">
      <div className="band slim">
        <WeekNav week={week} setWeek={setWeek} onMove={() => setOpen(null)} />
        <p className="num">
          {t.jobs === 0
            ? 'No jobs in this pay week'
            : `${t.done} done · ${t.failed} aborted · ${t.todo} to do · ${Math.round(t.miles)} miles done${weekChargeMins > 0 ? ` · ${fmtChargeDur(weekChargeMins)} charging` : ''}`}
        </p>
      </div>

      {driver.jobs.length === 0 && <NoJobsYet />}
      {driver.jobs.length > 0 && inWeek.length === 0 && <p className="empty">Nothing closed in this pay week. Use the arrows to look at another week.</p>}

      {days.map((date) => {
        const jobs = inWeek.filter((j) => j.date === date);
        const dt = totals(jobs, rates, driver.jobs);
        return (
          <section key={date} className="hday">
            <header>
              <h2>{fmtDate(date)}</h2>
              <span className="num">{money(dt.earned + dt.toCome)}</span>
              <button type="button" className="chip-btn" onClick={() => plan(date)}>
                Plan
              </button>
            </header>
            <ul>
              {jobs.map((job) => {
                const pay = payFor(job, rates);
                const status = statusOf(job);
                const isOpen = open === job.id;
                const miles = paidMiles(job);
                // A carryover and its delivery are one job: the day it went home says where it was delivered, and is paid there.
                const delivery = status !== 'failed' ? deliveryOf(job, driver.jobs) : undefined;
                const from = carriedOverFrom(job, driver.jobs);
                if (delivery) {
                  return (
                    <li key={job.id} className={isOpen ? 'open' : ''}>
                      <button type="button" className="hjob carried" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : job.id)}>
                        <i className={`st ${job.status === 'done' ? 'done' : 'carried'}`} aria-hidden="true" />
                        <span className="hjob-main">
                          <b>
                            <span className="nw">{job.collect || '?'}</span> <span className="nw">→ home</span>
                          </b>
                          <span className="num">
                            {job.status === 'done'
                              ? `Done ${fmtDate(todayLondon(closedAt(delivery)))} ${fmtTime(closedAt(delivery))}${job.ref ? ` · #${job.ref}` : ''} · taken home, then delivered`
                              : `Taken home${job.ref ? ` · #${job.ref}` : ''} · to deliver ${fmtDate(delivery.date as string)}`}
                          </span>
                        </span>
                        <span className="hjob-pay num carried-pay">Pay on {fmtDate(delivery.date as string).replace(/^\w+ /, '')}</span>
                        <span className={`chev${isOpen ? ' up' : ''}`} aria-hidden="true">
                          <Icon name="down" size={16} />
                        </span>
                      </button>
                      {isOpen && <JobEditor job={job} />}
                    </li>
                  );
                }
                return (
                  <li key={job.id} className={isOpen ? 'open' : ''}>
                    <button type="button" className="hjob" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : job.id)}>
                      <i className={`st ${status}${job.failedJob && status !== 'failed' ? ' fj' : ''}`} aria-hidden="true" />
                      <span className="hjob-main">
                        <b>
                          <span className="nw">{job.collect || '?'}</span>{' '}
                          <span className="nw">→ {job.deliver || (job.carryover ? 'home' : '?')}</span>
                        </b>
                        <span className="num">
                          {STATUS_LABEL[status]}
                          {status !== 'todo' ? ` ${todayLondon(closedAt(job)) !== job.date ? `${fmtDate(todayLondon(closedAt(job)))} ` : ''}${fmtTime(closedAt(job))}` : ''}
                          {job.ref ? ` · #${job.ref}` : ''}
                          {miles != null ? ` · ${Math.round(miles * 10) / 10} mi` : ''}
                          {job.inspection ? ' · inspection' : ''}
                          {totalChargeMins(job) > 0 ? ` · charged ${fmtChargeDur(totalChargeMins(job))}` : ''}
                          {job.failedJob && status !== 'failed' ? ' · failed job' : ''}
                          {tollTotal(job) > 0 ? ` · tolls ${money(tollTotal(job))}` : ''}
                          {abortNote(job)}
                          {status === 'failed' && job.vmoAt == null ? ' · VMO not in' : ''}
                          {job.carryover ? ' · carryover' : ''}
                          {from?.date ? ` · taken home ${fmtDate(from.date)}` : ''}
                        </span>
                      </span>
                      <span className={`hjob-pay num${pay.waiting === 'carryover' ? ' soft' : ''}`}>{pay.waiting === 'carryover' ? 'When delivered' : money(pay.total)}</span>
                      <span className={`chev${isOpen ? ' up' : ''}`} aria-hidden="true">
                        <Icon name="down" size={16} />
                      </span>
                    </button>
                    {isOpen && <JobEditor job={job} />}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/** What the pay week comes to, day by day, and what is held back waiting on a VMO. */
export function Pay() {
  const driver = useStore((s) => s.driver);
  const rates = useStore((s) => s.rates);
  const setView = useStore((s) => s.setView);
  const [week, setWeek] = useWeek();
  const [ratesOpen, setRatesOpen] = useState(false);

  const inWeek = driver.jobs.filter((j) => payWeekOf(j) === week);
  const t = totals(inWeek, rates, driver.jobs);
  const st = weekStatement(inWeek, rates, driver.jobs);
  const all = totals(driver.jobs, rates, driver.jobs);
  const days = [...new Set(inWeek.map((j) => j.date as string))].sort();
  // Aborted jobs closed in this week but paid a week later, because their VMO is not in.
  const held = driver.jobs.filter((j) => j.status === 'failed' && j.vmoAt == null && payCutoff(closedAt(j)) === week);

  return (
    <div className="pad">
      <PaySwitch />
      <div className="band">
        <WeekNav week={week} setWeek={setWeek} />
        <div className="band-main">
          <div>
            <small>Earned</small>
            <b className="num">{money(st.net)}</b>
          </div>
          <div>
            <small>Still to do</small>
            <b className="num dim">{money(st.toCome)}</b>
          </div>
        </div>
        {(st.tolls > 0 || st.deductions > 0) && (
          <p className="band-sub num">
            Jobs {money(st.jobsEarned)}
            {st.tolls > 0 ? ` + tolls ${money(st.tolls)}` : ''}
            {st.deductions > 0 ? ` − fees ${money(st.deductions)}` : ''}
          </p>
        )}
        <p className="num">{t.jobs === 0 ? 'No jobs in this pay week' : `${t.done} done · ${t.failed} aborted · ${t.todo} to do · ${Math.round(t.miles)} miles done`}</p>
      </div>

      {driver.jobs.length === 0 && <NoJobsYet />}

      {(days.length > 0 || held.length > 0) && (
        <ul className="pay-days">
          {days.map((date) => {
            const jobs = inWeek.filter((j) => j.date === date);
            const dt = totals(jobs, rates, driver.jobs);
            const parts = [dt.done && `${dt.done} done`, dt.failed && `${dt.failed} aborted`, dt.todo && `${dt.todo} to do`].filter(Boolean).join(' · ');
            return (
              <li key={date}>
                <button type="button" onClick={() => setView('history')}>
                  <span>
                    {fmtDate(date)}
                    <small>{parts}</small>
                  </span>
                  <b className={`num${dt.todo && !dt.done && !dt.failed ? ' soft' : ''}`}>{money(dt.earned + dt.toCome)}</b>
                </button>
              </li>
            );
          })}
          {held.length > 0 && (
            <li className="held">
              <button type="button" onClick={() => setView('history')}>
                <span>
                  Waiting on a VMO
                  <small>
                    {held.length} aborted {held.length === 1 ? 'job' : 'jobs'} · paid {fmtDate(payday(addDays(week, 7)))}
                  </small>
                </span>
                <b className="num">{money(totals(held, rates).earned)}</b>
              </button>
            </li>
          )}
        </ul>
      )}

      <div className="rates-line">
        <p className="num">
          {money(rates.perMove)} a move · {Math.round(rates.perMileAfter * 1000) / 10}p a mile over {rates.includedMiles} · {money(rates.inspection)} inspection
          {weeklyDeductions(rates) > 0 ? ` · ${money(weeklyDeductions(rates))}/wk fees` : ''} · aborted: move + bonus
        </p>
        <button type="button" className="chip-btn" onClick={() => setRatesOpen(true)}>
          Change rates
        </button>
      </div>
      {driver.jobs.length > 0 && (
        <p className="fine num">
          All time: {money(all.earned)} earned from {all.done + all.failed} jobs, {money(all.toCome)} still to do. These figures are worked out from the rates above, not taken from your payslip.
        </p>
      )}
      <RatesDialog open={ratesOpen} onClose={() => setRatesOpen(false)} />
    </div>
  );
}
