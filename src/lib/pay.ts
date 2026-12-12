import { finishedChargeMins } from './charging';
import { addDays, fmtTime, londonToEpoch, todayLondon } from './time';
import { tollTotal } from './tolls';
import type { Job } from './types';

/**
 * What a job pays. The defaults are rates a UK trade-plate driver described;
 * every figure can be changed in the app, because rates differ and change.
 */
export type Rates = {
  /** Pounds for each move, covering the first `includedMiles`. */
  perMove: number;
  includedMiles: number;
  /** Pounds for each mile beyond `includedMiles`. */
  perMileAfter: number;
  /** Pounds added when the job is an inspection. */
  inspection: number;
  /** The usual bonus offered on top of the move for an aborted job. The driver types the actual figure. */
  failedMin: number;
  failedMax: number;
  /** Optional pounds per hour paid while charging an EV. 0 means leave blank until typed on a job. */
  chargePerHour?: number;
  /** Weekly administration charge deducted from each pay statement. */
  adminFee?: number;
  /** Weekly insurance premium deducted from each pay statement. */
  insuranceFee?: number;
};

/** Checked against a real statement: £20/move, 20p/mi over 60 (whole miles), £8 inspection, £5 admin + £6.50 insurance/wk. */
export const DEFAULT_RATES: Rates = { perMove: 20, includedMiles: 60, perMileAfter: 0.2, inspection: 8, failedMin: 10, failedMax: 35, chargePerHour: 0, adminFee: 5, insuranceFee: 6.5 };

/** Weekly fixed deductions (admin + insurance) taken off a pay statement. */
export function weeklyDeductions(rates: Rates): number {
  return pence((rates.adminFee ?? 0) + (rates.insuranceFee ?? 0));
}

export type PayLine = { label: string; amount: number };

export type Pay = {
  total: number;
  lines: PayLine[];
  /** Set when the figure is not final, with the reason. */
  waiting?: 'carryover' | 'miles';
};

const pence = (n: number) => Math.round(n * 100) / 100;

/** The miles a job is paid on: what the driver typed, else the job sheet, else the road distance. */
export function paidMiles(job: Job): number | null {
  return job.paidMiles ?? job.sheetMiles ?? job.roadMiles ?? null;
}

/** What a job line says about an aborted job's abort number: nothing when it matches the job number, the new number when it differs, and a nudge when it is missing. */
export function abortNote(job: Job): string {
  if (job.status !== 'failed') return '';
  const code = job.abortRef?.trim();
  if (!code) return ' · abort no. missing';
  return code === job.ref ? '' : ` · abort #${code}`;
}

/** EV charging pay on a job: what the driver typed, else completed charge minutes × hourly rate (when set). */
export function chargePayFor(job: Pick<Job, 'charges' | 'chargePay'>, rates: Rates): number {
  if (job.chargePay != null) return pence(job.chargePay);
  const perHour = rates.chargePerHour ?? 0;
  if (!(perHour > 0)) return 0;
  const mins = finishedChargeMins(job);
  return mins > 0 ? pence((mins / 60) * perHour) : 0;
}

/** Pays a job at the rate it was settled at, or at the current rate if it is still to do. */
export function payFor(job: Job, current: Rates): Pay {
  const rates = job.rates ?? current;
  const chargeAmt = chargePayFor(job, rates);
  const chargeLine: PayLine[] = chargeAmt ? [{ label: 'EV charging', amount: chargeAmt }] : [];
  const extra: PayLine[] = job.extraPay ? [{ label: 'Other', amount: job.extraPay }] : [];
  const finish = (lines: PayLine[], waiting?: Pay['waiting']): Pay => ({ lines, total: pence(lines.reduce((s, l) => s + l.amount, 0)), waiting });

  // An aborted job pays the move and any bonus offered, but never the inspection or miles.
  if (job.status === 'failed') {
    const bonus: PayLine[] = job.failedPay ? [{ label: 'Bonus', amount: job.failedPay }] : [];
    return finish([{ label: 'Move', amount: rates.perMove }, ...bonus, ...chargeLine, ...extra]);
  }
  // A carryover is paid when the car is delivered, not on the day it goes home.
  if (job.carryover) return finish([...chargeLine, ...extra], 'carryover');


  const lines: PayLine[] = [{ label: 'Move', amount: rates.perMove }];
  const miles = paidMiles(job);
  const billMiles = miles != null ? Math.round(miles) : null;
  if (billMiles != null && billMiles > rates.includedMiles) {
    const over = billMiles - rates.includedMiles;
    lines.push({ label: `${over} mi over ${rates.includedMiles}`, amount: pence(over * rates.perMileAfter) });
  }
  if (job.inspection) lines.push({ label: 'Inspection', amount: rates.inspection });
  // A failed job that is completed this time pays its bonus on top.
  if (job.failedJob && job.failedPay) lines.push({ label: 'Failed job bonus', amount: job.failedPay });
  return finish([...lines, ...chargeLine, ...extra], miles == null ? 'miles' : undefined);
}

export function money(n: number): string {
  const sign = n < 0 ? '-' : '';
  return `${sign}£${Math.abs(n).toFixed(2)}`;
}

/** The Monday of the week a date falls in. */
export function weekStart(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return addDays(date, day === 0 ? -6 : 1 - day);
}

/**
 * Pay weeks: Friday through Thursday (week ending Thursday), paid the Tuesday after.
 */
export const PAY_WEEK = { cutoffDay: 4, cutoffTime: '23:59', paidDaysAfter: 5 };

/** The Thursday whose noon cut-off a moment falls under, as YYYY-MM-DD. */
export function payCutoff(ms: number): string {
  const date = todayLondon(ms);
  const [y, m, d] = date.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  let ahead = (PAY_WEEK.cutoffDay - dow + 7) % 7;
  if (ahead === 0 && fmtTime(ms) > PAY_WEEK.cutoffTime) ahead = 7;
  return addDays(date, ahead);
}

/** The day a pay week is paid. */
export const payday = (cutoff: string) => addDays(cutoff, PAY_WEEK.paidDaysAfter);

/**
 * When a job counts as closed: when it was marked done or failed, but never before its own day.
 * A job not yet marked, or marked on an earlier date, counts from the evening of its day.
 */
export function closedAt(job: Job): number {
  const evening = job.date ? londonToEpoch(job.date, '18:00') : Date.now();
  if (job.status && job.settledAt && (!job.date || todayLondon(job.settledAt) >= job.date)) return job.settledAt;
  return evening;
}

/**
 * The pay week (its Thursday cut-off) a job is paid in. An aborted job needs its
 * VMO in by the cut-off to be paid with the rest; without it, it is paid a week later.
 */
export function payWeekOf(job: Job): string {
  const closed = closedAt(job);
  const normal = payCutoff(closed);
  if (job.status !== 'failed') return normal;
  const late = addDays(normal, 7);
  if (job.vmoAt == null) return late;
  const withVmo = payCutoff(Math.max(closed, job.vmoAt));
  return withVmo < late ? withVmo : late;
}

export type Totals = {
  jobs: number;
  done: number;
  failed: number;
  todo: number;
  /** Pay for jobs marked done or failed. */
  earned: number;
  /** Pay still to come from jobs not yet marked. */
  toCome: number;
  /** Miles on jobs marked done. */
  miles: number;
};

/**
 * The delivery of a carryover: the job added for it with "Deliver today", or a later job with the same
 * job number. A carryover and its delivery are one job, paid once, on the day it is delivered.
 */
export function deliveryOf(job: Job, jobs: Job[]): Job | undefined {
  if (!job.carryover) return undefined;
  return jobs.find((j) => j.carriedFrom === job.id) ?? (job.ref ? jobs.find((j) => j.id !== job.id && !j.carryover && j.ref === job.ref && (j.date ?? '') > (job.date ?? '')) : undefined);
}

/**
 * What a carryover's status should be, given its delivery: done when the delivery is done, still to do
 * when it is not. Undefined when nothing needs to change.
 */
export function carryoverSync(job: Job, all: Job[]): Pick<Job, 'status' | 'settledAt'> | undefined {
  const delivery = deliveryOf(job, all);
  if (!delivery || job.status === 'failed') return undefined;
  if (delivery.status === 'done') return job.status === 'done' && job.settledAt === delivery.settledAt ? undefined : { status: 'done', settledAt: delivery.settledAt };
  return job.status === 'done' ? { status: undefined, settledAt: undefined } : undefined;
}

/** The carryover a delivery finishes, if it is one. */
export function carriedOverFrom(job: Job, jobs: Job[]): Job | undefined {
  if (job.carryover) return undefined;
  return (job.carriedFrom ? jobs.find((j) => j.id === job.carriedFrom) : undefined) ?? (job.ref ? jobs.find((j) => j.id !== job.id && j.carryover && j.ref === job.ref && (j.date ?? '') < (job.date ?? '')) : undefined);
}

/** Totals for some jobs. `all` is every job, so a carryover already delivered is not counted as still to do. */
export function totals(jobs: Job[], rates: Rates, all: Job[] = jobs): Totals {
  const t: Totals = { jobs: jobs.length, done: 0, failed: 0, todo: 0, earned: 0, toCome: 0, miles: 0 };
  for (const job of jobs) {
    // A carryover with a delivery added is counted once, as that delivery.
    if (deliveryOf(job, all)) continue;
    const pay = payFor(job, rates).total;
    if (job.status === 'done') {
      t.done++;
      t.earned += pay;
      t.miles += paidMiles(job) ?? 0;
    } else if (job.status === 'failed') {
      t.failed++;
      t.earned += pay;
    } else {
      t.todo++;
      t.toCome += pay;
    }
  }
  t.earned = pence(t.earned);
  t.toCome = pence(t.toCome);
  t.miles = Math.round(t.miles * 10) / 10;
  return t;
}

export type WeekStatement = {
  /** Pay from done and aborted jobs before tolls and weekly deductions. */
  jobsEarned: number;
  /** Tolls recorded on closed jobs in the week (paid on the statement as TOL/DR). */
  tolls: number;
  /** Weekly admin + insurance deductions (only applied when the week has closed jobs). */
  deductions: number;
  /** Estimated statement payout: jobsEarned + tolls - deductions. */
  net: number;
  /** Pay still to come from jobs not yet closed (including any tolls on them). */
  toCome: number;
};

/** Weekly self-bill statement estimate: closed job pay + tolls − weekly admin and insurance fees. */
export function weekStatement(jobs: Job[], rates: Rates, all: Job[] = jobs): WeekStatement {
  const t = totals(jobs, rates, all);
  let tolls = 0;
  let tollsToCome = 0;
  for (const job of jobs) {
    if (deliveryOf(job, all)) continue;
    const amt = tollTotal(job);
    if (!amt) continue;
    if (job.status === 'done' || job.status === 'failed') tolls += amt;
    else tollsToCome += amt;
  }
  tolls = pence(tolls);
  tollsToCome = pence(tollsToCome);
  const deductions = t.done + t.failed > 0 ? weeklyDeductions(rates) : 0;
  const net = pence(t.earned + tolls - deductions);
  return { jobsEarned: t.earned, tolls, deductions, net, toCome: pence(t.toCome + tollsToCome) };
}
