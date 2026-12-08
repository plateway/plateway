import { addDays, fmtTime, MIN } from './time';
import { weekStart } from './pay';
import type { DriverPlan, Job, Leg, TransitPart } from './types';

/** How a stretch of the day was spent. */
export type StepKind = 'drive' | 'bus' | 'rail' | 'lift' | 'walk';

export const KINDS: { id: StepKind; label: string; colour: string }[] = [
  { id: 'drive', label: 'Driving', colour: '#257de0' },
  { id: 'bus', label: 'Bus', colour: '#f47230' },
  { id: 'rail', label: 'Train & metro', colour: '#00b894' },
  { id: 'lift', label: 'Lift', colour: '#6a4ce2' },
  { id: 'walk', label: 'Walking', colour: '#f2a600' },
];

export type DayStep = { start: number; end: number; kind: StepKind; label: string; miles: number };

/** What a worked day was made of, kept from its plan so stats can be shown later. */
export type DayLog = { date: string; leave: number; finish: number; steps: DayStep[] };

/** Walking pace used to put miles on a walk, which timetables do not give. */
const WALK_MPH = 3;

const kindOf = (p: TransitPart): StepKind => (p.mode === 'WALK' ? 'walk' : p.mode === 'BUS' ? 'bus' : 'rail');
const round1 = (n: number) => Math.round(n * 10) / 10;

/** The day's plan as steps. A bus or train trip is split into its rides and walks, sharing its miles by time. */
export function stepsFromPlan(plan: DriverPlan, jobs: Job[]): DayStep[] {
  const out: DayStep[] = [];
  for (const leg of plan.legs) {
    if (leg.kind === 'job') {
      const ref = jobs.find((j) => j.id === leg.jobId)?.ref;
      out.push({ start: leg.start, end: leg.end, kind: 'drive', label: `Job ${leg.jobNo}${ref ? ` · #${ref}` : ''}`, miles: round1(leg.miles) });
    } else if (leg.kind === 'transit' && leg.parts?.length) {
      out.push(...transitSteps(leg));
    } else {
      out.push({ start: leg.start, end: leg.end, kind: 'lift', label: leg.kind === 'lift' ? 'Lift' : 'Taxi or lift', miles: round1(leg.miles) });
    }
  }
  return out;
}

function transitSteps(leg: Leg): DayStep[] {
  const parts = leg.parts ?? [];
  const mins = (p: TransitPart) => (p.end - p.start) / MIN;
  const walkMiles = (p: TransitPart) => (mins(p) / 60) * WALK_MPH;
  const walked = parts.filter((p) => p.mode === 'WALK').reduce((s, p) => s + walkMiles(p), 0);
  const rideMins = parts.filter((p) => p.mode !== 'WALK').reduce((s, p) => s + mins(p), 0);
  const rideMiles = Math.max(0, leg.miles - walked);
  return parts.map((p) => ({
    start: p.start,
    end: p.end,
    kind: kindOf(p),
    label: p.mode === 'WALK' ? 'Walk' : p.label,
    miles: round1(p.mode === 'WALK' ? walkMiles(p) : rideMins ? (rideMiles * mins(p)) / rideMins : 0),
  }));
}

/**
 * A day's log after a new plan. Once a job is done the plan only covers the rest of the day,
 * so the steps already behind the driver are kept from the earlier log.
 */
export function mergeLog(old: DayLog | undefined, date: string, plan: DriverPlan, jobs: Job[]): DayLog {
  const kept = old?.date === date ? old.steps.filter((s) => s.end <= plan.leave) : [];
  return { date, leave: old?.date === date ? Math.min(old.leave, plan.leave) : plan.leave, finish: plan.finish, steps: [...kept, ...stepsFromPlan(plan, jobs)] };
}

export type KindTotal = { miles: number; mins: number };
export type DayStats = {
  date: string;
  /** False when no route was kept for the day: only its job miles are known. */
  logged: boolean;
  byKind: Record<StepKind, KindTotal>;
  /** Leave to home, in minutes. */
  workingMins: number;
  /** Working time not spent travelling: waiting for a bus, handovers. */
  waitMins: number;
  jobs: Job[];
};

const empty = (): Record<StepKind, KindTotal> => ({ drive: { miles: 0, mins: 0 }, bus: { miles: 0, mins: 0 }, rail: { miles: 0, mins: 0 }, lift: { miles: 0, mins: 0 }, walk: { miles: 0, mins: 0 } });

/** A day's numbers. Only days with a job marked done or aborted count as worked. */
export function dayStats(date: string, jobs: Job[], log: DayLog | undefined): DayStats | null {
  const own = jobs.filter((j) => j.date === date);
  if (!own.some((j) => j.status)) return null;
  const byKind = empty();
  if (log?.date === date && log.steps.length) {
    for (const s of log.steps) {
      byKind[s.kind].miles += s.miles;
      byKind[s.kind].mins += (s.end - s.start) / MIN;
    }
    const workingMins = (log.finish - log.leave) / MIN;
    const moving = Object.values(byKind).reduce((n, k) => n + k.mins, 0);
    return { date, logged: true, byKind: tidy(byKind), workingMins, waitMins: Math.max(0, workingMins - moving), jobs: own };
  }
  // No route kept: the job miles are all that is known.
  for (const j of own) if (j.status === 'done') byKind.drive.miles += j.paidMiles ?? j.sheetMiles ?? j.roadMiles ?? 0;
  return { date, logged: false, byKind: tidy(byKind), workingMins: 0, waitMins: 0, jobs: own };
}

function tidy(b: Record<StepKind, KindTotal>) {
  for (const k of Object.values(b)) {
    k.miles = round1(k.miles);
    k.mins = Math.round(k.mins);
  }
  return b;
}

export type Period = 'day' | 'week' | 'month';

/** Every date in the period that holds `date`: one day, Monday to Sunday, or the calendar month. */
export function datesIn(period: Period, date: string): string[] {
  if (period === 'day') return [date];
  if (period === 'week') {
    const mon = weekStart(date);
    return [...Array(7).keys()].map((i) => addDays(mon, i));
  }
  const first = `${date.slice(0, 8)}01`;
  const out: string[] = [];
  for (let d = first; d.slice(0, 7) === first.slice(0, 7); d = addDays(d, 1)) out.push(d);
  return out;
}

/** The same period before or after. */
export function shiftPeriod(period: Period, date: string, by: number): string {
  if (period === 'day') return addDays(date, by);
  if (period === 'week') return addDays(weekStart(date), 7 * by);
  const [y, m] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + by, 1));
  return t.toISOString().slice(0, 10);
}

/** Adds days together. */
export function sumDays(days: DayStats[]) {
  const byKind = empty();
  let workingMins = 0;
  let waitMins = 0;
  for (const d of days) {
    for (const k of KINDS) {
      byKind[k.id].miles += d.byKind[k.id].miles;
      byKind[k.id].mins += d.byKind[k.id].mins;
    }
    workingMins += d.workingMins;
    waitMins += d.waitMins;
  }
  return { byKind: tidy(byKind), workingMins: Math.round(workingMins), waitMins: Math.round(waitMins), worked: days.length, logged: days.filter((d) => d.logged).length };
}

/** "1h 05m" for stats, "0h 35m" under an hour so the rows line up. */
export const hm = (mins: number) => `${Math.floor(Math.round(mins) / 60)}h ${String(Math.round(mins) % 60).padStart(2, '0')}m`;

export const stepTime = (s: DayStep) => fmtTime(s.start);
