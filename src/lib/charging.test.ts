import { describe, expect, it } from 'vitest';
import { activeCharge, chargeMins, chargePlaceLabel, finishedChargeMins, fmtChargeShort, fmtTimer, totalChargeMins, withEndTime, withStartTime } from './charging';
import { chargePayFor, DEFAULT_RATES, payFor } from './pay';
import { londonToEpoch, MIN } from './time';
import type { ChargeStop, Job } from './types';

describe('EV charging', () => {
  it('computes stop minutes, live totals, and formats timers cleanly', () => {
    const start = londonToEpoch('2026-12-10', '14:00');
    const doneStop: ChargeStop = { id: 'a', startAt: start, endAt: start + 42 * MIN };
    const liveStop: ChargeStop = { id: 'b', startAt: start + 60 * MIN };
    const now = start + 84 * MIN;

    expect(chargeMins(doneStop)).toBe(42);
    expect(chargeMins(liveStop, now)).toBe(24);
    expect(activeCharge({ charges: [doneStop, liveStop] })?.id).toBe('b');
    expect(totalChargeMins({ charges: [doneStop, liveStop] }, now)).toBe(66);
    expect(finishedChargeMins({ charges: [doneStop, liveStop] })).toBe(42);
    expect(fmtChargeShort(42)).toBe('42m');
    expect(fmtChargeShort(66)).toBe('1h 06m');
    expect(fmtTimer(1458)).toBe('00:24:18');
  });

  it('lets the driver adjust check-in start time earlier and handles overnight end times', () => {
    const start = londonToEpoch('2026-12-10', '14:15');
    const stop: ChargeStop = { id: 'a', startAt: start, endAt: start + 30 * MIN };
    const earlier = withStartTime(stop, '13:55');
    expect(chargeMins(earlier)).toBe(50);

    const late: ChargeStop = { id: 'late', startAt: londonToEpoch('2026-12-10', '23:50') };
    const endedNextDay = withEndTime(late, '00:25');
    expect(chargeMins(endedNextDay)).toBe(35);
  });

  it('formats check-in place labels cleanly', () => {
    expect(chargePlaceLabel({ lat: 54.9, lon: -1.5, postcode: 'NE37 3HT', area: 'Washington' })).toBe('NE37 3HT · Washington');
    expect(chargePlaceLabel({ lat: 54.9, lon: -1.5, postcode: 'NE37 3HT' })).toBe('NE37 3HT');
    expect(chargePlaceLabel({ lat: 54.9012, lon: -1.5149 })).toBe('54.9012, -1.5149');
  });

  it('adds typed charging pay or optional hourly rate to job pay', () => {
    const start = londonToEpoch('2026-12-10', '10:00');
    const job: Job = {
      id: 'j1',
      ref: '100',
      collect: 'TS1 1EG',
      deliver: 'TS17 0EY',
      carryover: false,
      sheetMiles: 20,
      charges: [{ id: 'c1', startAt: start, endAt: start + 90 * MIN }],
    };

    // Default hourly rate is £0 so pay is unchanged until typed or a rate is set.
    expect(chargePayFor(job, DEFAULT_RATES)).toBe(0);
    expect(payFor(job, DEFAULT_RATES).total).toBe(20);

    // Typed charging pay is added directly.
    const typed = { ...job, chargePay: 12.5 };
    expect(chargePayFor(typed, DEFAULT_RATES)).toBe(12.5);
    expect(payFor(typed, DEFAULT_RATES).total).toBe(32.5);

    // Optional hourly rate computes pro-rata, and typed pay still wins when set.
    const withRate = { ...DEFAULT_RATES, chargePerHour: 12 };
    expect(chargePayFor(job, withRate)).toBe(18);
    expect(payFor(job, withRate).total).toBe(38);
    expect(chargePayFor(typed, withRate)).toBe(12.5);
  });
});
