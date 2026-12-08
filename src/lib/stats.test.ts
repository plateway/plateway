import { describe, expect, it } from 'vitest';
import { datesIn, dayStats, hm, mergeLog, shiftPeriod, stepsFromPlan, sumDays } from './stats';
import { londonToEpoch } from './time';
import type { DriverPlan, Job, Leg, Place } from './types';

const at = (t: string) => londonToEpoch('2026-12-08', t);
const P = (postcode: string): Place => ({ postcode, lat: 0, lon: 0 });
const leg = (l: Partial<Leg>): Leg => ({ id: 'x', kind: 'job', from: P('A'), to: P('B'), start: 0, end: 0, miles: 0, mins: 0, coords: [], ...l });
const part = (mode: 'WALK' | 'BUS' | 'METRO', label: string, s: string, e: string) => ({ mode, label, from: 'a', to: 'b', start: at(s), end: at(e), coords: [] as [number, number][] });

const plan = (legs: Leg[], leave: string, finish: string): DriverPlan => ({ mode: 'solo', order: [], legs, leave: at(leave), finish: at(finish), jobMiles: 0, jobMins: 0, gapMins: 0, gapMiles: 0, ordersChecked: 0, warnings: [] });

const day: Leg[] = [
  // 20 min walk, 40 min bus over 11 road miles: the walk gets 1 mile at 3 mph, the bus the other 10.
  leg({ id: 'g1', kind: 'transit', start: at('07:30'), end: at('08:30'), miles: 11, parts: [part('WALK', 'Walk', '07:30', '07:50'), part('BUS', 'Bus 4', '07:50', '08:30')] }),
  leg({ id: 'j1', kind: 'job', jobId: '1', jobNo: 1, start: at('08:45'), end: at('09:45'), miles: 31 }),
  leg({ id: 'g2', kind: 'lift', start: at('10:00'), end: at('10:30'), miles: 12 }),
];
const jobs: Job[] = [{ id: '1', ref: '12000001', collect: 'A', deliver: 'B', carryover: false, date: '2026-12-08', status: 'done', paidMiles: 31 }];

describe('stats', () => {
  it('turns a plan into steps, sharing a trip’s miles between its walk and its rides', () => {
    const steps = stepsFromPlan(plan(day, '07:30', '10:30'), jobs);
    expect(steps.map((s) => [s.kind, s.label, s.miles])).toEqual([
      ['walk', 'Walk', 1],
      ['bus', 'Bus 4', 10],
      ['drive', 'Job 1 · #12000001', 31],
      ['lift', 'Lift', 12],
    ]);
  });

  it('keeps the part of the day already done when the plan is worked out again from later on', () => {
    const first = mergeLog(undefined, '2026-12-08', plan(day, '07:30', '10:30'), jobs);
    const rest = mergeLog(first, '2026-12-08', plan([day[2]], '09:50', '10:30'), jobs);
    expect(rest.leave).toBe(at('07:30'));
    expect(rest.steps.map((s) => s.kind)).toEqual(['walk', 'bus', 'drive', 'lift']);
  });

  it('adds a worked day up, with waiting as the time not spent moving', () => {
    const log = mergeLog(undefined, '2026-12-08', plan(day, '07:30', '10:30'), jobs);
    const d = dayStats('2026-12-08', jobs, log)!;
    expect(d.byKind.drive).toEqual({ miles: 31, mins: 60 });
    expect(d.byKind.walk).toEqual({ miles: 1, mins: 20 });
    expect(d.workingMins).toBe(180);
    // 180 working, 150 moving: 15 handover before the job, 15 after.
    expect(d.waitMins).toBe(30);
    expect(sumDays([d, d])).toMatchObject({ workingMins: 360, worked: 2, logged: 2 });
  });

  it('shows job miles only for a day worked before routes were kept, and skips days with nothing done', () => {
    expect(dayStats('2026-12-08', jobs, undefined)).toMatchObject({ logged: false, workingMins: 0, byKind: { drive: { miles: 31, mins: 0 } } });
    expect(dayStats('2026-12-08', [{ ...jobs[0], status: undefined }], undefined)).toBeNull();
  });

  it('knows the dates in a day, a Monday-to-Sunday week and a month, and moves between them', () => {
    expect(datesIn('week', '2026-12-09')).toEqual(['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13']);
    expect(datesIn('month', '2026-02-10')).toHaveLength(28);
    expect(shiftPeriod('month', '2026-12-08', 1)).toBe('2027-01-01');
    expect(shiftPeriod('week', '2026-12-09', -1)).toBe('2026-11-30');
    expect(hm(65)).toBe('1h 05m');
    expect(hm(35)).toBe('0h 35m');
  });
});
