import { addDays, fmtDur, londonToEpoch, MIN, todayLondon } from './time';
import type { ChargeStop, Job } from './types';

/** Minutes spent on one charge stop (up to `now` if still running). */
export function chargeMins(stop: ChargeStop, now = Date.now()): number {
  const end = stop.endAt ?? now;
  return Math.max(0, Math.round((end - stop.startAt) / MIN));
}

/** Whole seconds elapsed on a running (or finished) charge stop. */
export function chargeSeconds(stop: ChargeStop, now = Date.now()): number {
  const end = stop.endAt ?? now;
  return Math.max(0, Math.floor((end - stop.startAt) / 1000));
}

/** The charge stop currently running on a job, if any. */
export function activeCharge(job: Pick<Job, 'charges'>): ChargeStop | undefined {
  return job.charges?.find((c) => c.endAt == null);
}

/** Total charging minutes across every stop on a job. */
export function totalChargeMins(job: Pick<Job, 'charges'>, now = Date.now()): number {
  return (job.charges ?? []).reduce((sum, c) => sum + chargeMins(c, now), 0);
}

/** Total completed charging minutes on a job (excludes a live running timer). */
export function finishedChargeMins(job: Pick<Job, 'charges'>): number {
  return (job.charges ?? []).reduce((sum, c) => (c.endAt != null ? sum + chargeMins(c) : sum), 0);
}

/** Formats seconds as HH:MM:SS for the live charging timer. */
export function fmtTimer(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hh = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

/** Compact duration label: "42 min" or "1h 06m". */
export function fmtChargeDur(mins: number): string {
  return fmtDur(mins);
}

/** Short pill label: "24m" or "1h 06m". */
export function fmtChargeShort(mins: number): string {
  const m = Math.max(0, Math.round(mins));
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

/** Updates a stop's check-in time on its UK date (used when the driver plugged in before opening the app). */
export function withStartTime(stop: ChargeStop, hhmm: string): ChargeStop {
  const day = todayLondon(stop.startAt);
  const startAt = londonToEpoch(day, hhmm);
  return { ...stop, startAt };
}

/** Updates a stop's end time on its UK date, rolling past midnight when a late-night charge ends after 00:00. */
export function withEndTime(stop: ChargeStop, hhmm: string): ChargeStop {
  const day = todayLondon(stop.startAt);
  let endAt = londonToEpoch(day, hhmm);
  if (endAt < stop.startAt && stop.startAt - endAt > 12 * 60 * MIN) {
    endAt = londonToEpoch(addDays(day, 1), hhmm);
  }
  return { ...stop, endAt };
}

/** Human-readable place label for a check-in spot. */
export function chargePlaceLabel(at: ChargeStop['at']): string {
  if (!at) return '';
  if (at.postcode && at.area) return `${at.postcode} · ${at.area}`;
  if (at.postcode) return at.postcode;
  if (at.area) return at.area;
  return `${at.lat.toFixed(4)}, ${at.lon.toFixed(4)}`;
}
