import { useState } from 'react';
import { Icon, Segmented } from '../components/bits';
import { money, totals } from '../lib/pay';
import { datesIn, dayStats, hm, KINDS, shiftPeriod, sumDays, type DayStats, type Period, type StepKind } from '../lib/stats';
import { fmtDate, fmtTime, MIN, todayLondon } from '../lib/time';
import { useStore } from '../store';

type Metric = 'miles' | 'hours';
const PERIODS: { id: Period; label: string }[] = [
  { id: 'day', label: 'Day' },
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
];
const METRICS: { id: Metric; label: string }[] = [
  { id: 'miles', label: 'Miles' },
  { id: 'hours', label: 'Hours' },
];

const mi = (n: number) => `${Math.round(n)} mi`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Switches between the Pay and Stats screens, which share the Pay tab. */
export function PaySwitch() {
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  return <Segmented label="Pay or stats" options={[{ id: 'pay', label: 'Pay' }, { id: 'stats', label: 'Stats' }]} value={view === 'stats' ? 'stats' : 'pay'} onChange={(v) => setView(v)} />;
}

function periodTitle(period: Period, date: string, dates: string[]) {
  const today = todayLondon();
  if (period === 'day') return { title: fmtDate(date), sub: '' };
  if (period === 'week') {
    const mine = dates.includes(today);
    return { title: mine ? 'This week' : `Week of ${fmtDate(dates[0]).replace(/^\w+ /, '')}`, sub: `${fmtDate(dates[0])} – ${fmtDate(dates[6])}` };
  }
  const [y, m] = date.split('-').map(Number);
  return { title: `${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][m - 1]} ${y}`, sub: today.slice(0, 7) === date.slice(0, 7) ? 'This month' : '' };
}

/** Miles and hours by day, week or month, split by how the driver travelled. */
export function Stats() {
  const driver = useStore((s) => s.driver);
  const logs = useStore((s) => s.dayLogs);
  const rates = useStore((s) => s.rates);
  const [period, setPeriod] = useState<Period>('week');
  const [date, setDate] = useState(() => driver.date || todayLondon());
  const [metric, setMetric] = useState<Metric>('miles');
  const [hidden, setHidden] = useState<StepKind[]>([]);
  const [picked, setPicked] = useState<string | null>(null);

  const dates = datesIn(period, date);
  const days = dates.map((d) => dayStats(d, driver.jobs, logs[d])).filter((d): d is DayStats => !!d);
  const sum = sumDays(days);
  const jobs = driver.jobs.filter((j) => dates.includes(j.date ?? ''));
  const pay = totals(jobs, rates, driver.jobs);
  const shown = KINDS.filter((k) => !hidden.includes(k.id));
  const value = (d: DayStats, k: StepKind) => (metric === 'miles' ? d.byKind[k].miles : d.byKind[k].mins / 60);
  const allMiles = KINDS.reduce((n, k) => n + sum.byKind[k.id].miles, 0);
  const { title, sub } = periodTitle(period, date, dates);
  const move = (by: number) => (setDate(shiftPeriod(period, date, by)), setPicked(null));

  return (
    <div className="pad stats">
      <PaySwitch />
      <Segmented label="Period" options={PERIODS} value={period} onChange={(p) => (setPeriod(p), setPicked(null))} />
      <div className="band-nav stats-nav">
        <button type="button" className="icon-btn small" aria-label={`Earlier ${period}`} onClick={() => move(-1)}>
          <Icon name="back" size={16} />
        </button>
        <span>
          {title}
          {sub && <small>{sub}</small>}
          {period === 'day' && days[0] && (
            <small className="num">
              {plural(days[0].jobs.filter((j) => j.status).length, 'job')} · {mi(allMiles)} · {money(pay.earned)}
            </small>
          )}
        </span>
        <button type="button" className="icon-btn small flip" aria-label={`Later ${period}`} onClick={() => move(1)}>
          <Icon name="back" size={16} />
        </button>
      </div>

      {days.length === 0 ? (
        <p className="empty">No jobs marked done {period === 'day' ? 'on this day' : `in this ${period}`}. Use the arrows to look at another {period}.</p>
      ) : period === 'day' ? (
        <DayView day={days[0]} log={logs[date]} />
      ) : (
        <>
          <div className="tiles">
            <div className="tile">
              <small>Miles</small>
              <b className="num">{mi(allMiles)}</b>
              <span>
                {Math.round(allMiles / sum.worked)} a day · {sum.worked} {sum.worked === 1 ? 'day' : 'days'}
              </span>
            </div>
            <div className="tile">
              <small>Working</small>
              <b className="num">{sum.logged ? hm(sum.workingMins) : '–'}</b>
              <span>{sum.logged ? `${hm(sum.workingMins / sum.logged)} a day` : 'Not recorded'}</span>
            </div>
          </div>
          <Segmented label="Show" flat options={METRICS} value={metric} onChange={setMetric} />
          <div className="kind-chips" role="group" aria-label="Ways of travelling to show">
            {KINDS.map((k) => {
              const on = !hidden.includes(k.id);
              return (
                <button key={k.id} type="button" className={`kind-chip${on ? '' : ' off'}`} aria-pressed={on} onClick={() => setHidden(on ? [...hidden, k.id] : hidden.filter((h) => h !== k.id))}>
                  <i style={on ? { background: k.colour } : undefined} />
                  {k.label}
                </button>
              );
            })}
          </div>
          <Bars period={period} dates={dates} days={days} shown={shown.map((k) => k.id)} value={value} metric={metric} picked={picked} onPick={setPicked} />
          <KindRows sum={sum} metric={metric} />
          <h2 className="sec-h stats-h">{period === 'week' ? 'This week' : 'This month'}</h2>
          <div className="kvs num">
            <div>
              <span>Jobs</span>
              <b>
                {pay.done} done{pay.failed ? ` · ${pay.failed} aborted` : ''}
              </b>
            </div>
            {sum.logged > 0 && (
              <>
                <div>
                  <span>Working, leave to home</span>
                  <b>{hm(sum.workingMins)}</b>
                </div>
                <div>
                  <span>Waiting and handovers</span>
                  <b>{hm(sum.waitMins)}</b>
                </div>
              </>
            )}
            <div>
              <span>Earned</span>
              <b>{money(pay.earned)}</b>
            </div>
            {sum.logged === sum.worked && sum.workingMins > 0 && (
              <div>
                <span>Per hour working</span>
                <b>{money(pay.earned / (sum.workingMins / 60))}</b>
              </div>
            )}
            {sum.byKind.drive.miles > 0 && (
              <div>
                <span>Per mile driven</span>
                <b>{money(pay.earned / sum.byKind.drive.miles)}</b>
              </div>
            )}
          </div>
          <p className="hint">
            Driving comes from your jobs. Bus, train and walking come from the route worked out for each day, so they are close, not exact.
            {sum.logged < sum.worked && ` ${sum.worked - sum.logged} of these days ${sum.worked - sum.logged === 1 ? 'was' : 'were'} worked before routes were kept, so ${sum.worked - sum.logged === 1 ? 'it shows' : 'they show'} job miles only.`}
          </p>
        </>
      )}
    </div>
  );
}

/** One bar per day, split by way of travelling. Tap a bar to read its numbers. */
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

function Bars({ period, dates, days, shown, value, metric, picked, onPick }: { period: Period; dates: string[]; days: DayStats[]; shown: StepKind[]; value: (d: DayStats, k: StepKind) => number; metric: Metric; picked: string | null; onPick: (d: string | null) => void }) {
  const W = 300;
  const H = 150;
  const left = 30;
  const byDate = new Map(days.map((d) => [d.date, d]));
  const totalOf = (d: DayStats) => shown.reduce((n, k) => n + value(d, k), 0);
  const max = Math.max(1, ...days.map(totalOf));
  const step = metric === 'miles' ? niceStep(max) : Math.max(1, Math.ceil(max / 3));
  const top = Math.ceil(max / step) * step;
  const slot = (W - left) / dates.length;
  const bw = Math.max(4, Math.min(28, slot * 0.6));
  const y = (v: number) => H - (v / top) * (H - 16);
  const pickedDay = picked ? byDate.get(picked) : undefined;
  // Short enough to sit over a phone-width bar: 149, 1h40.
  const fmt = (v: number) => (metric === 'miles' ? `${Math.round(v)}` : hm(v * 60).replace(' ', '').replace(/m$/, ''));
  const showEvery = period === 'month' ? 5 : 1;
  return (
    <div className="bars">
      <svg viewBox={`0 0 ${W} ${H + 18}`} width="100%" role="img" aria-label={`${metric === 'miles' ? 'Miles' : 'Hours'} each day`}>
        {[...Array(Math.round(top / step) + 1).keys()].map((i) => (
          <g key={i}>
            <line x1={left} x2={W} y1={y(i * step)} y2={y(i * step)} stroke={i ? '#ececea' : '#d6d6d2'} />
            <text x={left - 6} y={y(i * step) + 3} fontSize="10" fill="#7b7b75" textAnchor="end">
              {metric === 'miles' ? i * step : `${i * step}h`}
            </text>
          </g>
        ))}
        {dates.map((d, i) => {
          const day = byDate.get(d);
          const x = left + i * slot + (slot - bw) / 2;
          let base = 0;
          const segs = day ? shown.map((k) => ({ k, v: value(day, k) })).filter((s) => s.v > 0) : [];
          return (
            <g key={d}>
              {segs.map((s, j) => {
                const y0 = y(base);
                base += s.v;
                const y1 = y(base);
                const h = Math.max(0, y0 - y1 - (j < segs.length - 1 ? 2 : 0));
                const last = j === segs.length - 1;
                const r = last ? Math.min(4, bw / 2, h) : 0;
                return <path key={s.k} d={`M${x} ${y0} v${-(h - r)} ${r ? `a${r} ${r} 0 0 1 ${r} ${-r} h${bw - 2 * r} a${r} ${r} 0 0 1 ${r} ${r}` : `h${bw}`} v${h - r}z`} fill={KINDS.find((k) => k.id === s.k)!.colour} />;
              })}
              {day && period === 'week' && base > 0 && (
                <text x={x + bw / 2} y={y(base) - 4} fontSize="10.5" fontWeight="700" fill="#0b0b0b" textAnchor="middle">
                  {fmt(base)}
                </text>
              )}
              {i % showEvery === 0 && (
                <text x={left + i * slot + slot / 2} y={H + 14} fontSize="10.5" fill="#7b7b75" textAnchor="middle">
                  {period === 'week' ? fmtDate(d).slice(0, 3) : Number(d.slice(8))}
                </text>
              )}
              <rect x={left + i * slot} y={0} width={slot} height={H} fill="transparent" style={{ cursor: day ? 'pointer' : 'default' }} onClick={() => onPick(day && picked !== d ? d : null)}>
                <title>{day ? dayLine(day, shown, metric) : `${fmtDate(d)}: no jobs`}</title>
              </rect>
              {picked === d && <rect x={left + i * slot + 1} y={1} width={slot - 2} height={H - 1} fill="none" stroke="#0b0b0b" strokeWidth="1.5" rx="4" />}
            </g>
          );
        })}
      </svg>
      <p className="bars-read num" role="status">
        {pickedDay ? dayLine(pickedDay, shown, metric) : 'Tap a day to see its numbers.'}
      </p>
    </div>
  );
}

function niceStep(max: number) {
  const raw = max / 3;
  const mag = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
}

function dayLine(day: DayStats, shown: StepKind[], metric: Metric) {
  const parts = KINDS.filter((k) => shown.includes(k.id) && (metric === 'miles' ? day.byKind[k.id].miles : day.byKind[k.id].mins) > 0).map((k) => `${k.label.toLowerCase()} ${metric === 'miles' ? mi(day.byKind[k.id].miles) : hm(day.byKind[k.id].mins)}`);
  const total = KINDS.filter((k) => shown.includes(k.id)).reduce((n, k) => n + (metric === 'miles' ? day.byKind[k.id].miles : day.byKind[k.id].mins), 0);
  return `${fmtDate(day.date)} · ${metric === 'miles' ? mi(total) : hm(total)}${parts.length ? `: ${parts.join(', ')}` : ''}${!day.logged && metric === 'hours' ? ' (not recorded)' : ''}`;
}

/** Each way of travelling with its miles and hours, sized by the chosen measure. */
function KindRows({ sum, metric }: { sum: ReturnType<typeof sumDays>; metric: Metric }) {
  const of = (k: StepKind) => (metric === 'miles' ? sum.byKind[k].miles : sum.byKind[k].mins);
  const total = KINDS.reduce((n, k) => n + of(k.id), 0) || 1;
  return (
    <ul className="kind-rows num" aria-label="By way of travelling">
      {KINDS.map((k) => (
        <li key={k.id}>
          <i style={{ background: k.colour }} aria-hidden="true" />
          <b>{k.label}</b>
          <span>{mi(sum.byKind[k.id].miles)}</span>
          <span>{sum.logged ? hm(sum.byKind[k.id].mins) : '–'}</span>
          <span className="kind-bar" aria-hidden="true">
            <span style={{ width: `${(of(k.id) / total) * 100}%`, background: k.colour }} />
          </span>
        </li>
      ))}
    </ul>
  );
}

/** One day as a strip from leaving to getting home, with each part listed. */
function DayView({ day, log }: { day: DayStats; log: import('../lib/stats').DayLog | undefined }) {
  if (!day.logged || !log) {
    return (
      <>
        <div className="tiles">
          <div className="tile">
            <small>Driving</small>
            <b className="num">{mi(day.byKind.drive.miles)}</b>
            <span>on jobs</span>
          </div>
        </div>
        <p className="hint">No route was kept for this day, so only its job miles are known. Days planned from now on show the whole day here.</p>
      </>
    );
  }
  const span = log.finish - log.leave || 1;
  // Steps with the gaps between them, which are waiting or handovers.
  const strip: { from: number; to: number; colour: string; label: string }[] = [];
  let at = log.leave;
  for (const s of log.steps) {
    if (s.start > at + MIN) strip.push({ from: at, to: s.start, colour: '#e4e4e1', label: 'Waiting or handover' });
    strip.push({ from: s.start, to: s.end, colour: KINDS.find((k) => k.id === s.kind)!.colour, label: s.label });
    at = Math.max(at, s.end);
  }
  if (log.finish > at + MIN) strip.push({ from: at, to: log.finish, colour: '#e4e4e1', label: 'Waiting or handover' });
  const ticks = [0, 1, 2, 3].map((i) => log.leave + (span * i) / 3);
  return (
    <>
      <div className="tiles">
        <div className="tile">
          <small>Working</small>
          <b className="num">{hm(day.workingMins)}</b>
          <span className="num">
            {fmtTime(log.leave)} to {fmtTime(log.finish)}
          </span>
        </div>
        <div className="tile">
          <small>Driving</small>
          <b className="num">{hm(day.byKind.drive.mins)}</b>
          <span className="num">{mi(day.byKind.drive.miles)} on jobs</span>
        </div>
      </div>
      <div className="day-strip" role="img" aria-label={`The day from ${fmtTime(log.leave)} to ${fmtTime(log.finish)}`}>
        {strip.map((p, i) => (
          <span key={i} style={{ flex: Math.max(1, (p.to - p.from) / MIN), background: p.colour }} title={`${p.label}, ${Math.round((p.to - p.from) / MIN)} min`} />
        ))}
      </div>
      <div className="day-ticks num">
        {ticks.map((t, i) => (
          <span key={i}>{fmtTime(t)}</span>
        ))}
      </div>
      <ol className="day-steps num">
        {log.steps.map((s, i) => (
          <li key={i}>
            <time>{fmtTime(s.start)}</time>
            <i style={{ background: KINDS.find((k) => k.id === s.kind)!.colour }} aria-hidden="true" />
            <span>{s.label}</span>
            <em>
              {Math.round((s.end - s.start) / MIN)} min{s.miles >= 0.5 ? ` · ${Math.round(s.miles)} mi` : ''}
            </em>
          </li>
        ))}
      </ol>
      <p className="hint">Grey is waiting and handovers. Times come from the day's plan.</p>
    </>
  );
}

export const monthShort = (date: string) => MONTHS[Number(date.slice(5, 7)) - 1];
