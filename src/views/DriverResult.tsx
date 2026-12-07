import { useState } from 'react';
import { findMe, Icon, openNav, toast, Toggle } from '../components/bits';
import { chargedPrices, describeExpense, expenseFor, pounds2, readPrice, rideKey, ticketLabel, totalOf, type ExpenseRequest, type TicketUse } from '../lib/expense';
import type { DayProgress, PlanState } from '../hooks';
import { busCap, fareText, TRAIN_PER_MILE } from '../lib/fares';
import { money, payFor, totals } from '../lib/pay';
import { fmtDate as fmtDateShort, fmtDur, fmtMiles, fmtTime, MIN, todayLondon } from '../lib/time';
import type { DriverPlan, Job, Leg, Place, TransitPart } from '../lib/types';
import { TRANSIT_COLOUR } from '../mapData';
import { useStore, type DayExpenses } from '../store';
import { tollTotal } from '../lib/tolls';
import { longestWalk } from '../lib/transit';

type Props = {
  state: PlanState<DriverPlan> & { retry: () => void };
  jobs: Job[];
  progress: DayProgress;
  home: Place | null;
  selected: string | null;
  onSelect: (legId: string | null) => void;
};

const where = (p: Place) => p.postcode || 'your location';

function Pill({ part }: { part: TransitPart }) {
  if (part.mode === 'WALK') return <span className="pill walk">Walk {Math.max(1, Math.round((part.end - part.start) / MIN))} min</span>;
  return (
    <span className="pill" style={{ background: TRANSIT_COLOUR[part.mode] }}>
      {part.label}
    </span>
  );
}

/** Every bus or train trip found for a gap, like a journey planner's list. Picking one plans the rest of the day from it. */
function TripChoices({ leg }: { leg: Leg }) {
  const chooseTrip = useStore((s) => s.chooseTrip);
  const [open, setOpen] = useState(false);
  const options = leg.options ?? [];
  if (options.length < 2) return null;
  const listId = `ways-${leg.id}`;
  return (
    <div className="ways">
      <button type="button" className={`chip-btn${open ? ' on' : ''}`} aria-expanded={open} aria-controls={listId} onClick={() => setOpen(!open)}>
        {open ? 'Hide other ways' : `${options.length} ways to get there`}
      </button>
      <ul className="ways-list" id={listId} hidden={!open} aria-label={`Ways to ${leg.toHome ? 'home' : where(leg.to)}`}>
        {options.map((o) => {
          const on = o.key === leg.choice;
          const ride = o.parts.find((p) => p.mode !== 'WALK');
          const walking = o.parts.filter((p) => p.mode === 'WALK').reduce((n, p) => n + Math.round((p.end - p.start) / MIN), 0);
          return (
            <li key={o.key}>
              <button
                type="button"
                className={`way${on ? ' on' : ''}`}
                aria-pressed={on}
                onClick={() => {
                  if (on) return;
                  chooseTrip(leg.id, o.key);
                  toast(ride ? `Planning from the ${fmtTime(ride.start)} ${ride.label}` : 'Planning to walk it');
                }}
              >
                <span className="way-top num">
                  <b>{fmtDur((o.end - o.start) / MIN)}</b>
                  <span>
                    {fmtTime(o.start)} – {fmtTime(o.end)}
                  </span>
                  {on ? <em className="way-badge">In plan</em> : longestWalk(o) > 30 ? <em className="way-badge warn">Long walk</em> : null}
                </span>
                <span className="pills">
                  {o.parts.map((p, i) => (
                    <Pill key={i} part={p} />
                  ))}
                </span>
                <small>
                  {ride ? `${ride.label} from ${ride.from} at ${fmtTime(ride.start)}` : 'On foot all the way'}
                  {walking > 0 && ride ? ` · ${fmtDur(walking)} walking` : ''}
                </small>
              </button>
            </li>
          );
        })}
        {leg.driveMins != null && (
          <li className="way-drive num">
            <b>{fmtDur(leg.driveMins)}</b> by road · a taxi or a lift
          </li>
        )}
      </ul>
    </div>
  );
}

function LegActions({ leg, selected, onSelect, by }: { leg: Leg; selected: boolean; onSelect: Props['onSelect']; by: 'drive' | 'transit' }) {
  return (
    <div className="leg-acts">
      <button type="button" className={`chip-btn${selected ? ' on' : ''}`} aria-pressed={selected} onClick={() => onSelect(selected ? null : leg.id)}>
        {selected ? 'Show whole day' : 'Show on map'}
      </button>
      <button type="button" className="chip-btn" onClick={() => openNav({ to: leg.to, from: leg.from, by, title: `${where(leg.from)} to ${where(leg.to)}` })}>
        <Icon name="nav" size={14} /> Directions
      </button>
    </div>
  );
}

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast(`${what} copied. Paste it into your expenses app.`);
  } catch {
    toast(`Could not copy the ${what.toLowerCase()} on this device. Press and hold it to copy instead.`);
  }
}

type TicketProps = {
  /** "Bus and metro". */
  label: string;
  on: boolean;
  setOn: (on: boolean) => void;
  price: string;
  setPrice: (v: string) => void;
  /** This trip is the first to use the ticket, so it claims the price. */
  claims: boolean;
  /** Where the trip that claims the ticket goes, for later trips' note. */
  claimedOn?: string;
};

/** A trip's expense request, laid out like the expenses form so each field can be copied and pasted. */
function ExpenseBox({ req, id, typed, setTyped, ticket, startOpen = false }: { req: ExpenseRequest; id: string; typed: string[]; setTyped: (i: number, v: string) => void; ticket: TicketProps; startOpen?: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const prices = typed.map(readPrice);
  const local = req.lines.some((l) => l.local);
  const use: TicketUse | undefined = ticket.on && local ? { label: ticket.label, claims: ticket.claims, price: readPrice(ticket.price) } : undefined;
  const total = totalOf(chargedPrices(req, prices, use));
  const description = describeExpense(req, prices, use);
  const boxId = `exp-${id}`;
  return (
    <>
      <button type="button" className={`chip-btn exp-btn${open ? ' on' : ''}`} aria-expanded={open} aria-controls={boxId} onClick={() => setOpen(!open)}>
        Expense request
      </button>
      <div className="exp" id={boxId} hidden={!open}>
        <fieldset className="exp-prices">
          <legend>What each ticket cost</legend>
          {local && (
            <Toggle checked={ticket.on} onChange={ticket.setOn}>
              One day ticket for every {ticket.label.toLowerCase()} ride today
            </Toggle>
          )}
          {use &&
            (use.claims ? (
              <div className="exp-price">
                <label htmlFor={`${boxId}-day`}>
                  <b>{ticket.label} day ticket</b> bought on this trip
                </label>
                <span className="exp-money">
                  £
                  <input id={`${boxId}-day`} className="num" inputMode="decimal" placeholder="0.00" value={ticket.price} aria-invalid={ticket.price.trim() !== '' && use.price == null} onChange={(e) => ticket.setPrice(e.target.value)} />
                </span>
              </div>
            ) : (
              <p className="exp-covered">
                <b>{ticket.label}</b> covered by the day ticket{ticket.claimedOn ? ` claimed on the trip to ${ticket.claimedOn}` : ''}.
              </p>
            ))}
          {req.lines.map((l, i) =>
            use && l.local ? null : (
              <div key={i} className="exp-price">
                <label htmlFor={`${boxId}-p${i}`}>
                  <b>{l.what}</b> {l.from} to {l.to}
                </label>
                <span className="exp-money">
                  £
                  <input
                    id={`${boxId}-p${i}`}
                    className="num"
                    inputMode="decimal"
                    placeholder="0.00"
                    value={typed[i]}
                    aria-invalid={typed[i].trim() !== '' && prices[i] == null}
                    onChange={(e) => setTyped(i, e.target.value)}
                  />
                </span>
              </div>
            ),
          )}
          <small>
            {!use && req.lines.some((l) => l.price != null) ? 'Bus fares are filled in at the cap. ' : ''}Plateway's rough guide for this trip is {req.guide}, not a real price.
          </small>
        </fieldset>
        <div className="exp-row">
          <span>Request title</span>
          <p className="num">{req.title}</p>
          <button type="button" className="chip-btn" onClick={() => copy(req.title, 'Title')}>
            Copy
          </button>
        </div>
        <div className="exp-row">
          <span>Description</span>
          <p>{description}</p>
          <button type="button" className="chip-btn" onClick={() => copy(description, 'Description')}>
            Copy
          </button>
        </div>
        <div className="exp-row">
          <span>Amount</span>
          <p className="num">{total != null ? pounds2(total) : <em>Type each ticket price above</em>}</p>
          <button type="button" className="chip-btn" disabled={total == null} onClick={() => total != null && copy(total.toFixed(2), 'Amount')}>
            Copy
          </button>
        </div>
      </div>
    </>
  );
}

/** Jobs finished so far today, faded, each with an undo that puts it back into the plan. */
function DoneList({ progress }: { progress: DayProgress }) {
  const setStatus = useStore((s) => s.setStatus);
  if (!progress.finished.length) return null;
  return (
    <section className="done-list" aria-label="Done today">
      <h3>Done today</h3>
      <ul>
        {progress.finished.map((j, i) => (
          <li key={j.id} className={j.status === 'failed' ? 'failed' : ''}>
            <Icon name={j.status === 'failed' ? 'x' : 'check'} size={16} />
            <span>
              <b>
                Job {i + 1}
                {j.ref ? ` #${j.ref}` : ''}
              </b>{' '}
              {j.collect} → {j.carryover ? 'home' : j.deliver}
              <small>
                {j.status === 'failed' ? 'Aborted' : 'Done'}
                {j.settledAt ? ` at ${fmtTime(j.settledAt)}` : ''}
              </small>
            </span>
            <button type="button" className="link" onClick={() => setStatus(j.id, undefined)} aria-label={`Undo: put job ${i + 1} back to do`}>
              Undo
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Re-plans the rest of the day from the phone's location and the time now. Only on the day itself. */
function HereButton({ progress }: { progress: DayProgress }) {
  const day = useStore((s) => s.driver.date);
  const setDriver = useStore((s) => s.setDriver);
  const [busy, setBusy] = useState(false);
  if (day !== todayLondon()) return null;
  return (
    <span className="here-acts">
      <button
        type="button"
        className="chip-btn"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          findMe()
            .then((place) => setDriver({ here: { place, at: Date.now() } }))
            .catch((err: Error) => toast(err.message))
            .finally(() => setBusy(false));
        }}
      >
        <Icon name="locate" size={14} /> {busy ? 'Finding you…' : progress.fromHere ? 'Update where I am' : 'Use where I am now'}
      </button>
      {progress.fromHere && (
        <button type="button" className="link" onClick={() => setDriver({ here: undefined })}>
          {progress.fromJob ? 'Use the drop-off' : 'Use my start'}
        </button>
      )}
    </span>
  );
}

export function DriverResult({ state, jobs, progress, home, selected, onSelect }: Props) {
  const start = progress.from;
  const rates = useStore((s) => s.rates);
  const setStatus = useStore((s) => s.setStatus);
  const setMaxWalkMin = useStore((s) => s.setMaxWalkMin);
  const dayPay = totals(jobs, rates);
  const plan = progress.remaining.length ? state.plan : undefined;
  const day = useStore((s) => s.driver.date);
  const stored = useStore((s) => s.driver.expenses);
  const setDriver = useStore((s) => s.setDriver);
  const exp: DayExpenses = stored?.date === day ? stored : { date: day, dayTicket: false, ticketPrice: '', prices: {} };
  const saveExp = (patch: Partial<DayExpenses>) => setDriver({ expenses: { ...exp, ...patch } });
  if (progress.finished.length && !progress.remaining.length) {
    const last = progress.from;
    return (
      <div className="pad">
        <div className="all-done">
          <Icon name="check" size={22} />
          <div>
            <b>All jobs done for the day</b>
            <span>{money(dayPay.earned + dayPay.toCome)} for the day. Every job is in History and pay.</span>
          </div>
        </div>
        {last && home && !progress.fromJob?.carryover && (
          <button type="button" className="btn dark wide" onClick={() => openNav({ to: home, from: last, by: 'transit', title: `Home to ${where(home)}` })}>
            <Icon name="nav" size={18} /> Directions home
          </button>
        )}
        <DoneList progress={progress} />
      </div>
    );
  }
  if (!plan) {
    return (
      <div className="pad center">
        {state.status === 'error' ? (
          <>
            <p className="hint bad">{state.error}</p>
            <button type="button" className="btn dark" onClick={state.retry}>
              Try again
            </button>
          </>
        ) : (
          <>
            <div className="spinner" aria-hidden="true" />
            <p role="status">Working out the roads{state.status === 'loading' ? ' and timetables' : ''}…</p>
          </>
        )}
      </div>
    );
  }

  const reqs = plan.legs.map((_, i) => expenseFor(plan.legs, i, jobs));
  const firstLocal = reqs.findIndex((r) => r?.lines.some((l) => l.local));
  const label = ticketLabel(reqs);
  const last = plan.legs[plan.legs.length - 1];
  const first = plan.legs[0];
  const cap = busCap(todayLondon(plan.leave));
  const capNote = cap != null ? `Buses use the £${cap} single fare cap for England, which covers most buses but not coaches.` : 'No bus fare cap is published for this date, so buses are left out.';
  return (
    <div className={`pad${state.status === 'loading' ? ' stale' : ''}`}>
      <div className="sum">
        <div>
          <small>Leave</small>
          <b className="num">{fmtTime(plan.leave)}</b>
        </div>
        <span className="arr" aria-hidden="true">
          →
        </span>
        <div>
          <small>{last?.toHome ? 'Home' : 'Done'}</small>
          <b className="num">{fmtTime(plan.finish)}</b>
        </div>
        <div className="tot num">
          <strong>{money(dayPay.earned + dayPay.toCome)} for the day</strong>
          <span>{fmtMiles(plan.jobMiles)} on jobs</span>
          <span>{fmtDur(plan.jobMins)} driving</span>
          <span>{plan.mode === 'solo' ? `${fmtDur(plan.gapMins)} bus, train, foot` : `${fmtDur(plan.gapMins)} in the lift car`}</span>
          {plan.fare && plan.fare.lines.length > 0 && <span className="fare-sum">Fares {fareText(plan.fare)}</span>}
        </div>
      </div>

      {state.status === 'loading' && <p className="hint wait" role="status">Updating…</p>}
      {state.savedAt && (
        <p className="note">
          <b>Showing the plan saved at {fmtTime(state.savedAt)}</b>
          {state.error ? 'There is no connection right now, so this is the last plan worked out on this phone.' : 'Checking for an update…'}
        </p>
      )}
      {state.status === 'error' && !state.savedAt && (
        <p className="hint bad">
          {state.error}{' '}
          <button type="button" className="link" onClick={state.retry}>
            Try again
          </button>
        </p>
      )}
      {plan.warnings.map((w) => (
        <p key={w} className="note">
          {w}
        </p>
      ))}

      {first && (
        <button type="button" className="btn dark wide" onClick={() => openNav({ to: first.to, from: first.from, by: first.kind === 'transit' ? 'transit' : 'drive', title: `First stop: ${where(first.to)}` })}>
          <Icon name="nav" size={18} /> Directions to {where(first.to)}
        </button>
      )}

      <DoneList progress={progress} />

      <ol className="tl">
        <li className="tl-node">
          <time className="num">{fmtTime(plan.leave)}</time>
          <i className="dot" aria-hidden="true" />
          <div>
            <b>{progress.fromHere ? 'Carry on from where you are' : progress.fromJob ? (progress.fromJob.status === 'failed' ? 'Carry on from the aborted job' : 'Carry on from your last drop-off') : 'Set off'}</b>
            <span>
              {start ? (progress.fromHere ? (start.postcode ? `Near ${start.postcode}` : 'Your location') : where(start)) : ''}
            </span>
            <HereButton progress={progress} />
          </div>
        </li>
        {plan.legs.map((leg, legIndex) => {
          const isSel = selected === leg.id;
          if (leg.kind === 'job') {
            const job = jobs.find((j) => j.id === leg.jobId);
            return (
              <li key={leg.id} className={`tl-job${isSel ? ' sel' : ''}`}>
                <time className="num">
                  <span>{fmtTime(leg.start)}</span>
                  <small>{fmtTime(leg.end)}</small>
                </time>
                <i className="rail solid" aria-hidden="true" />
                <div className="card">
                  <div className="card-h">
                    <b>Job {leg.jobNo}</b>
                    {job?.ref && <span className="num">#{job.ref}</span>}
                  </div>
                  <div className="ab">
                    <span>Collect</span>
                    <b>{where(leg.from)}</b>
                  </div>
                  <div className="ab">
                    <span>{leg.carryover ? 'Take home' : 'Deliver'}</span>
                    <b>{where(leg.to)}</b>
                  </div>
                  <div className="card-f num">
                    <strong>{fmtMiles(leg.miles)}</strong> · {fmtDur(leg.mins)} drive
                    {job && <span className="pay-chip">{job.carryover ? 'Paid when delivered' : money(payFor(job, rates).total)}</span>}
                    {leg.carryover && <span className="tag good">Carryover</span>}
                  </div>
                  <LegActions leg={leg} selected={isSel} onSelect={onSelect} by="drive" />
                  {job && job.status !== 'failed' && (
                    <button type="button" className={`chip-btn done-btn${job.status === 'done' ? ' on' : ''}`} aria-pressed={job.status === 'done'} onClick={() => setStatus(job.id, job.status === 'done' ? undefined : 'done')}>
                      {job.status === 'done' ? 'Done' : 'Mark as done'}
                    </button>
                  )}
                </div>
              </li>
            );
          }
          const firstRide = leg.parts?.find((p) => p.mode !== 'WALK');
          return (
            <li key={leg.id} className={`tl-gap${isSel ? ' sel' : ''}`}>
              <time className="num">{fmtTime(leg.start)}</time>
              <i className={`rail ${leg.kind === 'lift' ? 'lift' : 'dashed'}`} aria-hidden="true" />
              <div>
                {leg.kind === 'transit' && (
                  <>
                    <div className="pills">{leg.parts?.map((p, i) => <Pill key={i} part={p} />)}</div>
                    <span>
                      {fmtDur(leg.mins)} to {leg.toHome ? 'home' : where(leg.to)}
                      {firstRide ? ` · ${firstRide.label} leaves ${firstRide.from} at ${fmtTime(firstRide.start)}` : ' · on foot all the way'}
                    </span>
                    {leg.fare && (
                      <span className="fare num">
                        {leg.fare.lines.length > 0 && <b>Fares {fareText(leg.fare)}</b>}
                        {leg.fare.lines.length > 1 && `: ${leg.fare.lines.map((l) => `${l.label} ${fareText({ ...l, lines: [l] })}`).join(', ')}`}
                        {leg.fare.missing.length > 0 && ` ${leg.fare.lines.length ? 'No estimate for' : 'No fare estimate for'} ${leg.fare.missing.join(', ')}.`}
                      </span>
                    )}
                    <TripChoices leg={leg} />
                  </>
                )}
                {leg.kind === 'lift' && (
                  <>
                    <b>Lift to {leg.toHome ? 'home' : where(leg.to)}</b>
                    <span className="num">
                      {fmtMiles(leg.miles)} · {fmtDur(leg.mins)}
                    </span>
                  </>
                )}
                {leg.kind === 'unknown' && (
                  <>
                    <b>
                      No bus or train to {leg.toHome ? 'home' : where(leg.to)}
                      {leg.walkMin ? ` within a ${leg.walkMin >= 60 ? '1 hr' : `${leg.walkMin} min`} walk of a stop` : ''}
                    </b>
                    <span className="num">
                      {fmtMiles(leg.miles)} by road, about {fmtDur(leg.mins)} in a taxi or a lift
                    </span>
                    {leg.walkMin != null && leg.walkMin < 60 && (
                      <button type="button" className="link" onClick={() => (setMaxWalkMin(60), toast('Walks of up to 1 hr allowed. Change it in Settings.'))}>
                        Try walks of up to 1 hr
                      </button>
                    )}
                  </>
                )}
                <LegActions leg={leg} selected={isSel} onSelect={onSelect} by={leg.kind === 'lift' ? 'drive' : 'transit'} />
                {(() => {
                  const req = reqs[legIndex];
                  if (!req) return null;
                  const keys = req.lines.map((l) => rideKey(req, l));
                  return (
                    <ExpenseBox
                      req={req}
                      id={leg.id}
                      typed={req.lines.map((l, i) => exp.prices[keys[i]] ?? (l.price != null ? l.price.toFixed(2) : ''))}
                      setTyped={(i, v) => saveExp({ prices: { ...exp.prices, [keys[i]]: v } })}
                      ticket={{
                        label,
                        on: exp.dayTicket,
                        setOn: (on) => saveExp({ dayTicket: on }),
                        price: exp.ticketPrice,
                        setPrice: (v) => saveExp({ ticketPrice: v }),
                        claims: legIndex === firstLocal,
                        claimedOn: firstLocal >= 0 ? where(plan.legs[firstLocal].to) : undefined,
                      }}
                    />
                  );
                })()}
              </div>
            </li>
          );
        })}
        <li className="tl-node">
          <time className="num">{fmtTime(plan.finish)}</time>
          <i className="dot" aria-hidden="true" />
          <div>
            <b>{last?.toHome ? 'Home' : 'Day done'}</b>
            <span>{last ? where(last.to) : ''}</span>
          </div>
        </li>
      </ol>
      {plan.mode === 'solo' && (
        <p className="fine">
          Buses and trains:{' '}
          <a href="https://transitous.org" target="_blank" rel="noopener noreferrer">
            Transitous
          </a>{' '}
          (
          <a href="https://transitous.org/sources/" target="_blank" rel="noopener noreferrer">
            timetable sources
          </a>
          ).
        </p>
      )}
      <p className="fine">
        Times use normal road speeds and published timetables. Allow extra for traffic and handovers.
        {plan.mode === 'solo' && ' Driving lines follow the road. A dashed line is a train or bus whose exact path is not published, drawn straight between stops.'}
        {plan.mode === 'solo' && plan.fare && ` Fares are estimates. ${capNote} Trains are a rough guide of ${Math.round(TRAIN_PER_MILE.low * 100)}p to ${Math.round(TRAIN_PER_MILE.high * 100)}p a mile, not real ticket prices. Check the price before you travel.`}
      </p>
    </div>
  );
}

/** A job's tolls as an expense request, each field ready to copy. */
export function tollRequest(job: Job, no: number) {
  const tolls = job.tolls ?? [];
  const title = job.ref || `Job ${no}`;
  const route = [job.collect, job.carryover ? job.deliver || 'home' : job.deliver].filter(Boolean).join(' to ');
  const description = [`${tolls.length === 1 ? 'Toll' : 'Tolls'} paid on the drive from ${route}.`, ...tolls.map((t) => `${t.name}: ${pounds2(t.amount)}`)].join('\n');
  return { title, description, amount: tollTotal(job) };
}

/** The day's tolls, one request per job, shown whether or not any jobs are left. */
function TollClaims({ jobs, day }: { jobs: Job[]; day: string }) {
  const today = jobs.filter((j) => j.date === day);
  const withTolls = today.filter((j) => j.tolls?.length);
  if (!withTolls.length) return null;
  return (
    <section className="toll-claims" aria-labelledby="toll-claims-h">
      <h2 id="toll-claims-h" className="sec-h">
        Tolls to claim
      </h2>
      <ul className="exp-list">
        {withTolls.map((job) => {
          const req = tollRequest(job, today.indexOf(job) + 1);
          return (
            <li key={job.id}>
              <div className="exp-head">
                <b>{req.title.match(/^\d+$/) ? `#${req.title}` : req.title}</b>
                <span>{(job.tolls ?? []).map((t) => t.name).join(', ')}</span>
              </div>
              <div className="exp">
                {(
                  [
                    ['Request title', req.title, 'Title'],
                    ['Description', req.description, 'Description'],
                    ['Amount', pounds2(req.amount), 'Amount'],
                  ] as const
                ).map(([label, text, what]) => (
                  <div className="exp-row" key={label}>
                    <span>{label}</span>
                    <p className={label === 'Description' ? undefined : 'num'}>{text}</p>
                    <button type="button" className="chip-btn" onClick={() => copy(what === 'Amount' ? req.amount.toFixed(2) : text, what)}>
                      Copy
                    </button>
                  </div>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Every expense request for the day's bus, train and metro trips, in one place to copy into the expenses app. */
export function Expenses({ state, jobs, progress }: { state: PlanState<DriverPlan>; jobs: Job[]; progress: DayProgress }) {
  const day = useStore((s) => s.driver.date);
  const mode = useStore((s) => s.driver.mode);
  const stored = useStore((s) => s.driver.expenses);
  const setDriver = useStore((s) => s.setDriver);
  const setView = useStore((s) => s.setView);
  const exp: DayExpenses = stored?.date === day ? stored : { date: day, dayTicket: false, ticketPrice: '', prices: {} };
  const saveExp = (patch: Partial<DayExpenses>) => setDriver({ expenses: { ...exp, ...patch } });
  const plan = progress.remaining.length ? state.plan : undefined;
  const reqs = plan ? plan.legs.map((_, i) => expenseFor(plan.legs, i, jobs)) : [];
  const shown = reqs.map((r, i) => ({ r, i })).filter((x): x is { r: ExpenseRequest; i: number } => !!x.r);
  const firstLocal = reqs.findIndex((r) => r?.lines.some((l) => l.local));
  const label = ticketLabel(reqs);

  if (!plan) {
    return (
      <div className="pad">
        <div className="empty-block">
          <p className="empty">
            {state.status === 'loading' ? 'Working out your trips…' : progress.finished.length && !progress.remaining.length ? 'All jobs are done, so there are no trips left to claim for today.' : 'No trips to claim yet. Add your jobs on the Plan screen, and the expense request for each bus, train or metro trip shows here.'}
          </p>
          <button type="button" className="btn dark" onClick={() => setView('setup')}>
            Go to Plan
          </button>
        </div>
        <TollClaims jobs={jobs} day={day} />
      </div>
    );
  }
  return (
    <div className="pad">
      <p className="muted exp-intro">
        {fmtDateShort(day)} · {shown.length ? `${shown.length} ${shown.length === 1 ? 'trip' : 'trips'} to claim. Type each ticket price, then copy the request into your expenses app.` : mode === 'lift' ? 'With a lift there are no fares to claim. Switch the Plan to Solo to see bus and train trips.' : 'No bus, train or metro trips in this plan.'}
      </p>
      <ul className="exp-list">
        {shown.map(({ r: req, i }) => {
          const leg = plan.legs[i];
          const keys = req.lines.map((l) => rideKey(req, l));
          return (
            <li key={leg.id}>
              <div className="exp-head">
                <b>{req.title.match(/^\d+$/) ? `#${req.title}` : req.title}</b>
                <span>
                  {where(leg.from)} → {where(leg.to)} · {fmtTime(leg.start)}
                </span>
              </div>
              <ExpenseBox
                startOpen
                req={req}
                id={`all-${leg.id}`}
                typed={req.lines.map((l, k) => exp.prices[keys[k]] ?? (l.price != null ? l.price.toFixed(2) : ''))}
                setTyped={(k, v) => saveExp({ prices: { ...exp.prices, [keys[k]]: v } })}
                ticket={{
                  label,
                  on: exp.dayTicket,
                  setOn: (on) => saveExp({ dayTicket: on }),
                  price: exp.ticketPrice,
                  setPrice: (v) => saveExp({ ticketPrice: v }),
                  claims: i === firstLocal,
                  claimedOn: firstLocal >= 0 ? where(plan.legs[firstLocal].to) : undefined,
                }}
              />
            </li>
          );
        })}
      </ul>
      <TollClaims jobs={jobs} day={day} />
    </div>
  );
}
