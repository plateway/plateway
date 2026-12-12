import { lanePlanText } from './share';
import { chargedPrices, describeExpense, expenseFor, fmtAmPm, readPrice, ticketLabel, totalOf } from './expense';
import { describe, expect, it } from 'vitest';
import { busCap, estimateFare, fareText, sumFares } from './fares';
import { navLink } from './links';
import { stopAt } from './spots';
import { tollsOnRoute, tollToAdd, tollTotal } from './tolls';
import { readBackup } from './backup';
import { abortNote, carriedOverFrom, carryoverSync, closedAt, deliveryOf, DEFAULT_RATES, money, payCutoff, payday, payFor, payWeekOf, totals, weekStart, weekStatement } from './pay';
import { isSketch } from '../mapData';
import { allPostcodeOptions, chooseStops, pageFromText, parseJobSheets, postcodeOptions, type SheetPage } from './parseJobs';
import { pageFromBoxes } from './ocrPage';
import { bestJobOrder, planDriver, type DriverServices } from './planDriver';
import { planLift, solveLift } from './planLift';
import { normPostcode } from './postcodes';
import { fmtDate, fmtDur, fmtTime, londonToEpoch } from './time';
import { decodePolyline, pickTrip } from './transit';
import type { Job, LatLon, Leg, Place, TransitPart } from './types';

describe('time', () => {
  it('treats entered times as UK time, winter and summer', () => {
    expect(new Date(londonToEpoch('2026-11-23', '07:30')).toISOString()).toBe('2026-11-23T07:30:00.000Z');
    expect(new Date(londonToEpoch('2026-07-01', '07:30')).toISOString()).toBe('2026-07-01T06:30:00.000Z');
    expect(fmtTime(londonToEpoch('2026-07-01', '07:30'))).toBe('07:30');
  });
  it('formats', () => {
    expect(fmtDur(44)).toBe('44 min');
    expect(fmtDur(84)).toBe('1h 24m');
    expect(fmtDate('2026-11-23')).toBe('Mon 23 Nov');
  });
});

describe('postcodes', () => {
  it('normalises and rejects', () => {
    expect(normPostcode('ts38at')).toBe('TS3 8AT');
    expect(normPostcode(' ne37  3ht ')).toBe('NE37 3HT');
    expect(normPostcode('AB12CDE')).toBeNull();
    expect(normPostcode('hello')).toBeNull();
  });
  it('offers repairs for look-alike characters, as read first', () => {
    expect(postcodeOptions('TS17', 'OEY')[0]).toBe('TS17 0EY');
    expect(postcodeOptions('WE6', '1FL')).toEqual(expect.arrayContaining(['WE6 1FL', 'WF6 1FL']));
    expect(postcodeOptions('WE6', '1FL')[0]).toBe('WE6 1FL');
    expect(postcodeOptions('WES', '1FL')).toContain('WF6 1FL');
    expect(postcodeOptions('WEG', '1FL')).toContain('WF6 1FL');
    expect(postcodeOptions('TS15', '92S')[0]).toBe('TS15 9ZS');
  });
});

describe('transit', () => {
  it('decodes a polyline', () => {
    expect(decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@', 5)).toEqual([
      [-120.2, 38.5],
      [-120.95, 40.7],
      [-126.453, 43.252],
    ]);
  });
  it('picks the earliest arrival and ignores long walks when a ride exists', () => {
    const it0 = (start: string, end: string, mode: string) => ({ startTime: start, endTime: end, duration: 0, legs: [{ mode, from: { name: 'a' }, to: { name: 'b' }, startTime: start, endTime: end }] });
    const ride = it0('2026-11-23T09:10:00Z', '2026-11-23T10:00:00Z', 'BUS');
    const longWalk = it0('2026-11-23T09:00:00Z', '2026-11-23T09:55:00Z', 'WALK');
    const shortWalk = it0('2026-11-23T09:00:00Z', '2026-11-23T09:20:00Z', 'WALK');
    expect(pickTrip({ itineraries: [ride], direct: [longWalk] })?.walkOnly).toBe(false);
    expect(pickTrip({ itineraries: [ride], direct: [shortWalk] })?.walkOnly).toBe(true);
    expect(pickTrip({ itineraries: [], direct: [longWalk] })?.walkOnly).toBe(true);
    expect(pickTrip({})).toBeNull();
  });
});

describe('job order', () => {
  it('finds the order with least travel between jobs and keeps the carryover last', () => {
    // Job 0 ends next to job 2's collection; job 1 is far from everything.
    const costs = {
      fromStart: [10, 50, 40],
      between: [
        [0, 60, 5],
        [30, 0, 30],
        [60, 20, 0],
      ],
      toHome: [40, 10, 40],
      last: null,
    };
    expect(bestJobOrder(costs)).toEqual({ order: [0, 2, 1], checked: 6 });
    expect(bestJobOrder({ ...costs, last: 0 }).order).toEqual([2, 1, 0]);
  });

  it("puts yesterday's carryover first, since the driver sets off in that car", () => {
    const costs = { fromStart: [10, 50, 40], between: [[0, 60, 5], [30, 0, 30], [60, 20, 0]], toHome: [40, 10, 40], last: null };
    expect(bestJobOrder({ ...costs, first: 1 }).order).toEqual([1, 0, 2]);
    expect(bestJobOrder({ ...costs, first: 1, last: 0 }).order).toEqual([1, 2, 0]);
    expect(bestJobOrder({ ...costs, first: 2, last: 1 }).order).toEqual([2, 0, 1]);
  });
});

/* A straight-line world: places on a grid, one minute and one km per grid unit. */
const P = (postcode: string, x: number, y: number): Place => ({ postcode, lat: y, lon: x });
const dist = (a: LatLon, b: LatLon) => Math.abs(a.lat - b.lat) + Math.abs(a.lon - b.lon);
const fake: DriverServices = {
  roadTable: async (pts) => ({ secs: pts.map((a) => pts.map((b) => dist(a, b) * 60)), metres: pts.map((a) => pts.map((b) => dist(a, b) * 1000)) }),
  roadRoute: async (pts) => pts.slice(1).map((b, i) => ({ secs: dist(pts[i], b) * 60, metres: dist(pts[i], b) * 1000, coords: [[pts[i].lon, pts[i].lat], [b.lon, b.lat]] })),
  transitTrips: async (a, b, t) => ({ walkMin: 15, trips: [{ start: t + 5 * 60_000, end: t + 5 * 60_000 + dist(a, b) * 2 * 60_000, walkOnly: false, parts: [] }] }),
};
const job = (id: string, collect: string, deliver: string, carryover = false): Job => ({ id, ref: id, collect, deliver, carryover });

describe('driver plan', () => {
  const places = { S: P('S', 0, 0), A: P('A', 10, 0), B: P('B', 10, 30), C: P('C', 12, 0), D: P('D', 40, 0) };
  const leaveMs = londonToEpoch('2026-11-23', '07:00');
  const base = { start: places.S, home: places.S, leaveMs, places, autoOrder: true, handoverMin: 15 };

  it('plans a lift day: lift legs between jobs and a lift home', async () => {
    const plan = await planDriver({ ...base, mode: 'lift', jobs: [job('1', 'A', 'B')] }, fake);
    expect(plan.legs.map((l) => l.kind)).toEqual(['lift', 'job', 'lift']);
    // 10 min lift, 15 handover, 30 drive, 15 handover, 40 lift home.
    expect(fmtTime(plan.finish)).toBe('08:50');
    expect(plan.legs[2].toHome).toBe(true);
    expect(Math.round(plan.jobMins)).toBe(30);
  });

  it('allows its own time at a collection for the keys and inspection, and at a delivery', async () => {
    const plan = await planDriver({ ...base, handoverMin: 25, deliverMin: 5, mode: 'lift', jobs: [job('1', 'A', 'B')] }, fake);
    // 10 min lift, 25 inspection, 30 drive, 5 handing over, 40 lift home.
    expect(fmtTime(plan.legs[1].start)).toBe('07:35');
    expect(fmtTime(plan.finish)).toBe('08:50');
  });

  it('plans a solo day on public transport, waiting for the first departure', async () => {
    const plan = await planDriver({ ...base, mode: 'solo', jobs: [job('1', 'A', 'B')] }, fake);
    expect(plan.legs.map((l) => l.kind)).toEqual(['transit', 'job', 'transit']);
    expect(fmtTime(plan.legs[0].start)).toBe('07:05');
    expect(fmtTime(plan.legs[1].start)).toBe('07:40');
  });

  it('drives a carryover home and ends the day there', async () => {
    const plan = await planDriver({ ...base, mode: 'lift', jobs: [job('1', 'A', '', true), job('2', 'C', 'D')] }, fake);
    expect(plan.order).toEqual(['2', '1']);
    const last = plan.legs[plan.legs.length - 1];
    expect(last.kind).toBe('job');
    expect(last.to.postcode).toBe('S');
    expect(last.carryover).toBe(true);
  });

  it('offers every trip found, and plans the rest of the day from the one the driver picks', async () => {
    const bus = (label: string, from: number, mins: number) => ({ mode: 'BUS' as const, label, from: 'x', to: 'y', start: from, end: from + mins * 60_000, coords: [] as [number, number][] });
    const twoWays: DriverServices = {
      ...fake,
      transitTrips: async (_a, _b, t) => ({
        walkMin: 30,
        trips: [
          { start: t, end: t + 20 * 60_000, walkOnly: false, parts: [bus('Bus 4', t, 20)] },
          { start: t + 60 * 60_000, end: t + 80 * 60_000, walkOnly: false, parts: [bus('Bus 4', t + 60 * 60_000, 20)] },
        ],
      }),
    };
    const first = await planDriver({ ...base, mode: 'solo', jobs: [job('1', 'A', 'B')] }, twoWays);
    const gap = first.legs[0];
    expect(gap.options).toHaveLength(2);
    expect(gap.choice).toBe(gap.options![0].key);
    expect(gap.walkMin).toBe(30);
    expect(gap.driveMins).toBe(10);
    // Map lines are dropped from the spare options to keep the saved plan small.
    expect(gap.options![1].parts[0].coords).toEqual([]);
    const later = await planDriver({ ...base, mode: 'solo', jobs: [job('1', 'A', 'B')], tripChoice: { [gap.id]: gap.options![1].key } }, twoWays);
    expect(later.legs[0].choice).toBe(gap.options![1].key);
    expect(later.legs[1].start - first.legs[1].start).toBe(60 * 60_000);
    // A pick that no longer exists falls back to the first to arrive.
    const gone = await planDriver({ ...base, mode: 'solo', jobs: [job('1', 'A', 'B')], tripChoice: { [gap.id]: 'Bus 9@10:00' } }, twoWays);
    expect(gone.legs[0].choice).toBe(gap.options![0].key);
  });

  it('falls back to the road when no public transport is found, and says so', async () => {
    const plan = await planDriver({ ...base, mode: 'solo', jobs: [job('1', 'A', 'B')] }, { ...fake, transitTrips: async () => ({ trips: [], walkMin: 45 }) });
    expect(plan.legs[0].kind).toBe('unknown');
    expect(plan.warnings.join(' ')).toMatch(/No public transport/);
  });

  it('skips the leg when the next collection is where the driver already is', async () => {
    const plan = await planDriver({ ...base, mode: 'lift', autoOrder: false, jobs: [job('1', 'S', 'A'), job('2', 'A', 'S')] }, fake);
    expect(plan.legs.map((l) => l.kind)).toEqual(['job', 'job']);
  });
});

describe('lift run', () => {
  it('drops both drivers, then collects them, rather than waiting on one', () => {
    // Points: 0 start, 1 and 2 collections close together, 3 the shared delivery an hour away.
    const secs = [
      [0, 600, 900, 4200],
      [600, 0, 300, 3600],
      [900, 300, 0, 3600],
      [4200, 3600, 3600, 0],
    ];
    const sol = solveLift({
      secs,
      start: 0,
      drivers: [{ jobs: [{ c: 1, d: 3, driveSecs: 3600 }] }, { jobs: [{ c: 2, d: 3, driveSecs: 3600 }] }],
      handoverSecs: 900,
      stopSecs: 120,
      returnToStart: true,
      keepJobOrder: false,
    });
    expect(sol.proven).toBe(true);
    expect(sol.actions.map((a) => `${a.kind}${a.driver}`)).toEqual(['drop0', 'drop1', 'pick0', 'pick1']);
    expect(sol.returns).toBe(true);
  });

  it('does not go back for a driver who makes their own way home', () => {
    const secs = [
      [0, 600, 900, 4200],
      [600, 0, 300, 3600],
      [900, 300, 0, 3600],
      [4200, 3600, 3600, 0],
    ];
    const base = { secs, start: 0, handoverSecs: 900, stopSecs: 120, returnToStart: true, keepJobOrder: false };
    const both = solveLift({ ...base, drivers: [{ jobs: [{ c: 1, d: 3, driveSecs: 3600 }] }, { jobs: [{ c: 2, d: 3, driveSecs: 3600 }], ownWayHome: true }] });
    expect(both.actions.map((a) => `${a.kind}${a.driver}`)).toEqual(['drop0', 'drop1', 'pick0']);
    const alone = solveLift({ ...base, returnToStart: false, drivers: [{ jobs: [{ c: 1, d: 3, driveSecs: 3600 }], ownWayHome: true }] });
    expect(alone.actions.map((a) => a.kind)).toEqual(['drop']);
    expect(alone.returns).toBe(false);
    expect(alone.finish).toBe(600 + 120);
  });

  it('shows a driver going home alone as done when their last job is', async () => {
    const places = { S: P('S', 0, 0), A: P('A', 10, 0), B: P('B', 10, 30), C: P('C', 20, 0), D: P('D', 20, 30) };
    const plan = await planLift(
      {
        start: places.S,
        leaveMs: londonToEpoch('2026-11-23', '07:00'),
        places,
        handoverMin: 15,
        returnToStart: true,
        keepJobOrder: true,
        drivers: [{ id: 'd1', callSign: 'AA111', name: '', ownWayHome: true, jobs: [job('1', 'A', 'B'), job('2', 'C', 'D')] }],
      },
      fake,
    );
    expect(plan.stops.map((s) => s.kind)).toEqual(['start', 'drop', 'pick', 'drop', 'end']);
    const lane = plan.lanes[0];
    expect(lane.jobs.map((j) => j.ownWay)).toEqual([false, true]);
    expect(lane.finish).toBe(lane.jobs[1].readyAt);
    expect(lane.segments[lane.segments.length - 1].kind).toBe('handover');
    const text = lanePlanText({ id: 'd1', callSign: 'AA111', name: '', jobs: [] }, lane, plan, '2026-11-23');
    expect(text).toContain('Make your own way home');
    expect(text).not.toContain('Back at the start');
  });

  it('does not come back for a driver on a carryover', async () => {
    const places = { S: P('S', 0, 0), A: P('A', 10, 0), B: P('B', 10, 30), C: P('C', 20, 0) };
    const plan = await planLift(
      {
        start: places.S,
        leaveMs: londonToEpoch('2026-11-23', '07:00'),
        places,
        handoverMin: 15,
        returnToStart: false,
        keepJobOrder: false,
        drivers: [
          { id: 'd1', callSign: 'AA111', name: '', jobs: [job('1', 'A', 'B'), job('2', 'C', '', true)] },
          { id: 'd2', callSign: 'BB222', name: '', jobs: [job('3', 'C', '', true)] },
        ],
      },
      fake,
    );
    expect(plan.stops.map((s) => s.kind)).toEqual(['start', 'drop', 'drop', 'pick', 'drop']);
    expect(plan.stops[plan.stops.length - 1].onBoard).toEqual([]);
    const lane = plan.lanes[0];
    expect(lane.jobs.map((j) => j.carryover)).toEqual([false, true]);
    expect(lane.finish).toBeLessThan(plan.finish + 16 * 60_000);
  });
});

describe('job sheet reading', () => {
  const exists = () => true;

  it('reads a pasted multi-job sheet', () => {
    const text = `Driver Work and StartTimes for 17/11/2026
Note: Full details of your Job will be on your EVO Device.
Job # Registration Description Collection From Deliver To Distance (miles)
ZZ999
Sam Sample ( Your Start Time is --:--:-- )
Job1 12000001 "ON EVO" "ON EVO" TS3 8AT Example Auctions Ltd ( 74.0
Unit 1-2
WF6 1FL
Lift from :ALEX - 07000000000
Job Number :12000001/1
TelePOD Ref 158000000 TelePOD to 01210000000 J12000001/1
Job2 12000002 TS17 0EY NE37 3HT
Job3 12000003 TS15 9ZS NE37 3HT`;
    const sheet = parseJobSheets([pageFromText(text)]);
    expect(sheet.date).toBe('2026-11-17');
    expect(sheet.callSign).toBe('ZZ999');
    expect(sheet.driverName).toBe('Sam Sample');
    expect(sheet.jobs.map((j) => j.ref)).toEqual(['12000001', '12000002', '12000003']);
    expect(chooseStops(sheet.jobs[0], exists)).toMatchObject({ collect: 'TS3 8AT', deliver: 'WF6 1FL' });
    expect(chooseStops(sheet.jobs[2], exists)).toMatchObject({ collect: 'TS15 9ZS', deliver: 'NE37 3HT' });
    expect(sheet.jobs[0].liftFrom).toBe('ALEX');
    expect(sheet.jobs.map((j) => j.miles)).toEqual([74, undefined, undefined]);
    expect(sheet.jobs[0].inspection).toBeUndefined();
  });

  it('does not take ordinary words for postcodes, and reads a 9 misread as Q', () => {
    const text = `Driver Work and StartTimes for 07/12/2026
Job1 12000011 "ON EVO" "ON EVO" TS21 1HT Example Hub NE12 9SQ 40.0
Instructions: please call ahead *** CALL 1 HOUR PRIOR TO ARRIVAL*** - GOING IN BLIND***
Job2 12000012 TS15QHZ NE12 9SQ`;
    const real = new Set(['TS21 1HT', 'NE12 9SQ', 'TS15 9HZ', 'B1 1ND', 'G0 1NG']);
    const sheet = parseJobSheets([pageFromText(text)]);
    expect(sheet.jobs[0].stops.flatMap((st) => st.options)).not.toContain('B1 1ND');
    expect(chooseStops(sheet.jobs[0], (pc) => real.has(pc))).toMatchObject({ collect: 'TS21 1HT', deliver: 'NE12 9SQ' });
    expect(chooseStops(sheet.jobs[1], (pc) => real.has(pc))).toMatchObject({ collect: 'TS15 9HZ', deliver: 'NE12 9SQ' });
    expect(postcodeOptions('TS15', 'QHZ')[0]).toBe('TS15 9HZ');
    expect(postcodeOptions('TS15', 'QHZ')).toContain('TS15 0HZ');
    expect(postcodeOptions('TS21', 'THT')[0]).toBe('TS21 1HT');
  });

  it('reads a single timed job with a registration, ignoring look-alike codes', () => {
    const text = `Driver Work and StartTimes for 18/11/2026
16:00:00 12000004 AB12CDE VOLVO EX40 34 Example Drive Example Hub 35.0
TS5 5QG Yard 1
NE37 3HT`;
    const sheet = parseJobSheets([pageFromText(text)]);
    expect(sheet.jobs).toHaveLength(1);
    expect(sheet.jobs[0]).toMatchObject({ ref: '12000004', reg: 'AB12CDE', startTime: '16:00', miles: 35 });
    expect(chooseStops(sheet.jobs[0], exists)).toEqual({ collect: 'TS5 5QG', deliver: 'NE37 3HT', reg: 'AB12CDE' });
  });

  it('uses the column a postcode sits under when the delivery is read first', () => {
    const page: SheetPage = {
      words: [
        { text: 'Collection', line: 0, x: 0.4 },
        { text: 'From', line: 0, x: 0.47 },
        { text: 'Deliver', line: 0, x: 0.6 },
        { text: 'To', line: 0, x: 0.66 },
        { text: 'Distance', line: 0, x: 0.8 },
        { text: '09:00:00', line: 1, x: 0.05 },
        { text: '12000005', line: 1, x: 0.15 },
        { text: 'NE37', line: 1, x: 0.6 },
        { text: '3HT', line: 1, x: 0.65 },
        { text: 'TS5', line: 2, x: 0.4 },
        { text: '5QG', line: 2, x: 0.44 },
      ],
    };
    const sheet = parseJobSheets([page]);
    expect(chooseStops(sheet.jobs[0], exists)).toMatchObject({ collect: 'TS5 5QG', deliver: 'NE37 3HT' });
  });

  it('joins a job that runs over two screenshots and merges repeats', () => {
    const first = pageFromText('Job1 12000006 "ON EVO" TS3 8AT Example Auctions\nUnit 1-2');
    const second = pageFromText('Normanton Industrial Estate\nWF6 1FL\nJob2 12000007 TS17 0EY NE37 3HT');
    const overlap = pageFromText('Job2 12000007 TS17 0EY NE37 3HT');
    const sheet = parseJobSheets([first, second, overlap]);
    expect(sheet.jobs).toHaveLength(2);
    expect(chooseStops(sheet.jobs[0], exists)).toMatchObject({ collect: 'TS3 8AT', deliver: 'WF6 1FL' });
  });

  it('drops postcodes that do not exist', () => {
    const sheet = parseJobSheets([pageFromText('Job1 12000008 BMW X5 4DR TS3 8AT WF6 1FL')]);
    expect(chooseStops(sheet.jobs[0], (p) => p === 'TS3 8AT' || p === 'WF6 1FL')).toMatchObject({ collect: 'TS3 8AT', deliver: 'WF6 1FL' });
  });

  it('repairs postcodes a screenshot reader got slightly wrong', () => {
    const real = new Set(['TS3 8AT', 'WF6 1FL', 'TS17 0EY', 'NE37 3HT']);
    const sheet = parseJobSheets([pageFromText('Job1 12000009 "ON EVO" TS3 8AT Example Auctions\nWE6 1FL\nJob2 12000010 TS17OEY NE37 3HT')]);
    expect(allPostcodeOptions(sheet)).toEqual(expect.arrayContaining(['WF6 1FL', 'TS17 0EY']));
    expect(chooseStops(sheet.jobs[0], (p) => real.has(p))).toMatchObject({ collect: 'TS3 8AT', deliver: 'WF6 1FL' });
    const z = parseJobSheets([pageFromText('Job3 12000012 TS15 92S NE37 3HT')]);
    expect(chooseStops(z.jobs[0], (p) => p === 'TS15 9ZS' || p === 'NE37 3HT')).toMatchObject({ collect: 'TS15 9ZS', deliver: 'NE37 3HT' });
    // "TS17OEY" also looks like a registration, so it must not be reported as one.
    expect(chooseStops(sheet.jobs[1], (p) => real.has(p))).toEqual({ collect: 'TS17 0EY', deliver: 'NE37 3HT', reg: undefined });
  });

  it('joins a delivery postcode wrapped onto the line below', () => {
    // Word boxes as the screenshot reader returned them for a real sheet, with the details changed.
    const box = (text: string, x0: number, y0: number) => ({ text, x0, y0, x1: x0 + 100, y1: y0 + 40 });
    const page = pageFromBoxes(
      [
        box('Collection', 1188, 271), box('From', 1404, 273), box('Deliver', 1571, 271), box('To', 1724, 273), box('Distance', 1836, 271),
        box('ZZ999', 129, 338),
        box('Job1', 129, 629), box('12000013', 325, 629), box('TS5', 1189, 629), box('5QG', 1307, 629), box('NE37', 1571, 630),
        box('3HT', 1570, 684),
      ],
      2400,
    );
    const sheet = parseJobSheets([page]);
    expect(chooseStops(sheet.jobs[0], exists)).toMatchObject({ collect: 'TS5 5QG', deliver: 'NE37 3HT' });
    // Pasted text can wrap the same way.
    const pasted = parseJobSheets([pageFromText('Job1 12000014 TS5 5QG NE37\n3HT\nJob2 12000015 TS17 0EY NE37 3HT')]);
    expect(chooseStops(pasted.jobs[0], exists)).toMatchObject({ collect: 'TS5 5QG', deliver: 'NE37 3HT' });
  });

  it('rebuilds table rows from loose word boxes', () => {
    const page = pageFromBoxes(
      [
        { text: 'NE37', x0: 600, y0: 101, x1: 650, y1: 119 },
        { text: 'Job2', x0: 50, y0: 100, x1: 90, y1: 118 },
        { text: '3HT', x0: 655, y0: 100, x1: 690, y1: 118 },
        { text: '12000011', x0: 120, y0: 102, x1: 200, y1: 120 },
        { text: 'Job3', x0: 50, y0: 140, x1: 90, y1: 158 },
      ],
      1000,
    );
    expect(page.words.map((w) => `${w.line}:${w.text}`)).toEqual(['0:Job2', '0:12000011', '0:NE37', '0:3HT', '1:Job3']);
  });
});

describe('pay', () => {
  const j = (extra: Partial<Job>): Job => ({ id: 'x', ref: '', collect: 'A', deliver: 'B', carryover: false, ...extra });

  it('matches a real job: 221 miles paid £52.20', () => {
    const real = payFor(j({ sheetMiles: 221 }), DEFAULT_RATES);
    expect(real.total).toBe(52.2);
    expect(real.lines).toEqual([
      { label: 'Move', amount: 20 },
      { label: '161 mi over 60', amount: 32.2 },
    ]);
  });

  it('pays £20 up to sixty miles, then 20p for each mile over', () => {
    expect(payFor(j({ sheetMiles: 35 }), DEFAULT_RATES).total).toBe(20);
    expect(payFor(j({ sheetMiles: 60 }), DEFAULT_RATES).total).toBe(20);
    expect(payFor(j({ sheetMiles: 74 }), DEFAULT_RATES).total).toBe(22.8);
  });

  it('adds the inspection and any other amount', () => {
    expect(payFor(j({ sheetMiles: 74, inspection: true }), DEFAULT_RATES).total).toBe(30.8);
    expect(payFor(j({ sheetMiles: 30, inspection: true, extraPay: 5 }), DEFAULT_RATES).total).toBe(33);
  });

  it('uses typed miles over sheet miles over road miles', () => {
    expect(payFor(j({ roadMiles: 80 }), DEFAULT_RATES).total).toBe(24);
    expect(payFor(j({ roadMiles: 80, sheetMiles: 70 }), DEFAULT_RATES).total).toBe(22);
    expect(payFor(j({ roadMiles: 80, sheetMiles: 70, paidMiles: 100 }), DEFAULT_RATES).total).toBe(28);
    expect(payFor(j({}), DEFAULT_RATES)).toMatchObject({ total: 20, waiting: 'miles' });
  });

  it('pays an aborted job the move and its bonus, never the inspection or miles', () => {
    expect(payFor(j({ status: 'failed', sheetMiles: 74 }), DEFAULT_RATES)).toMatchObject({ total: 20, waiting: undefined });
    expect(payFor(j({ status: 'failed', failedPay: 25, inspection: true, sheetMiles: 120 }), DEFAULT_RATES).total).toBe(45);
  });

  it('pays a failed job completed this time its bonus on top of everything else', () => {
    expect(payFor(j({ status: 'done', failedJob: true, failedPay: 15, inspection: true, sheetMiles: 3 }), DEFAULT_RATES).total).toBe(43);
    // The bonus only counts when the job is flagged as a failed job.
    expect(payFor(j({ status: 'done', failedPay: 15, sheetMiles: 3 }), DEFAULT_RATES).total).toBe(20);
  });

  it('does not pay a carryover until it is delivered', () => {
    expect(payFor(j({ carryover: true, sheetMiles: 221 }), DEFAULT_RATES)).toMatchObject({ total: 0, waiting: 'carryover' });
  });

  it('follows changed rates', () => {
    const rates = { ...DEFAULT_RATES, perMove: 25, includedMiles: 50, perMileAfter: 0.1, inspection: 10 };
    expect(payFor(j({ sheetMiles: 74, inspection: true }), rates).total).toBe(37.4);
  });

  it('adds up a week', () => {
    const week = [j({ sheetMiles: 74, status: 'done' }), j({ sheetMiles: 30, status: 'done', inspection: true }), j({ status: 'failed', failedPay: 15 }), j({ sheetMiles: 40 })];
    expect(totals(week, DEFAULT_RATES)).toEqual({ jobs: 4, done: 2, failed: 1, todo: 1, earned: 85.8, toCome: 20, miles: 104 });
  });

  it('keeps the rate a job was settled at when rates change later', () => {
    const settled = j({ sheetMiles: 221, status: 'done', rates: DEFAULT_RATES });
    const raised = { ...DEFAULT_RATES, perMove: 25, perMileAfter: 0.3 };
    expect(payFor(settled, raised).total).toBe(52.2);
    expect(payFor(j({ sheetMiles: 221 }), raised).total).toBe(73.3);
  });

  it('formats money and finds the Monday of a week', () => {
    expect(money(21.4)).toBe('£21.40');
    expect(money(-5)).toBe('-£5.00');
    expect(weekStart('2026-11-20')).toBe('2026-11-16');
    expect(weekStart('2026-11-22')).toBe('2026-11-16');
    expect(weekStart('2026-11-23')).toBe('2026-11-23');
  });
});

describe('fares', () => {
  const part = (mode: TransitPart['mode'], label: string, miles = 0): TransitPart => ({ mode, label, from: 'a', to: 'b', start: 0, end: 0, coords: [[0, 54], [0, 54 + miles / 69.17]] });
  const leg = (parts: TransitPart[]): Leg => ({ id: 'g', kind: 'transit', from: P('A', 0, 0), to: P('B', 0, 0), start: 0, end: 0, miles: 0, mins: 0, coords: [], parts });

  it('follows the published bus fare cap by date', () => {
    expect(busCap('2026-11-23')).toBe(3);
    expect(busCap('2026-12-31')).toBe(3);
    expect(busCap('2027-01-01')).toBe(2);
    expect(busCap('2027-12-31')).toBe(2);
    expect(busCap('2028-01-01')).toBeNull();
  });

  it('prices each bus at the cap and says "up to"', () => {
    const f = estimateFare(leg([part('WALK', 'Walk'), part('BUS', 'Bus 4'), part('WALK', 'Walk'), part('BUS', 'Bus 15')]), '2026-11-23', true);
    expect(f).toMatchObject({ low: 6, high: 6, missing: [] });
    expect(fareText(f!)).toBe('up to £6');
    expect(estimateFare(leg([part('BUS', 'Bus 4')]), '2027-02-01', true)?.high).toBe(2);
  });

  it('prices trains ridden back to back as one ticket, as a range', () => {
    const f = estimateFare(leg([part('BUS', 'Bus 157'), part('RAIL', 'Northern', 9.9), part('WALK', 'Walk'), part('RAIL', 'TPE', 49.9), part('BUS', 'Bus 15')]), '2026-11-23', true)!;
    expect(f.lines.map((l) => l.label)).toEqual(['Bus 157', 'Train (Northern, TPE)', 'Bus 15']);
    // Just under 60 miles of train at 30p to 65p a mile (£17 to £39), plus two £3 buses.
    expect(f).toMatchObject({ low: 23, high: 45 });
    expect(fareText(f)).toBe('about £23 to £45');
  });

  it('never prices a short train below a minimum fare', () => {
    const f = estimateFare(leg([part('RAIL', 'Northern', 2)]), '2026-11-23', true)!;
    expect(f).toMatchObject({ low: 3, high: 5 });
  });

  it('gives no bus fare outside England or once no cap is known, and says what is missing', () => {
    expect(estimateFare(leg([part('BUS', 'Bus 4')]), '2026-11-23', false)).toMatchObject({ low: 0, high: 0, lines: [], missing: ['Bus 4'] });
    expect(estimateFare(leg([part('BUS', 'Bus 4')]), '2028-03-01', true)?.missing).toEqual(['Bus 4']);
    expect(estimateFare(leg([part('FERRY', 'Ferry')]), '2026-11-23', true)?.missing).toEqual(['Ferry']);
  });

  it('has nothing to say about a walk, a lift or a drive', () => {
    expect(estimateFare(leg([part('WALK', 'Walk')]), '2026-11-23', true)).toBeUndefined();
    expect(estimateFare({ ...leg([]), kind: 'lift', parts: undefined }, '2026-11-23', true)).toBeUndefined();
    expect(sumFares([undefined, undefined])).toBeUndefined();
  });
});

describe('backup', () => {
  const good = { app: 'plateway', version: 1, savedAt: '2026-11-20T20:00:00Z', jobs: [{ id: 'a', ref: '1', collect: 'TS3 8AT', deliver: 'WF6 1FL', carryover: false }], rates: DEFAULT_RATES };
  it('reads a good backup', () => {
    expect(readBackup(JSON.stringify(good))).toMatchObject({ jobs: [{ id: 'a' }] });
  });
  it('refuses anything else with a plain reason', () => {
    expect(readBackup('not json')).toBe("That file isn't a Plateway backup.");
    expect(readBackup(JSON.stringify({ hello: 1 }))).toBe("That file isn't a Plateway backup.");
    expect(readBackup(JSON.stringify({ ...good, version: 9 }))).toMatch(/newer version/);
    expect(readBackup(JSON.stringify({ ...good, jobs: [{ nope: true }] }))).toMatch(/damaged/);
  });
});

describe('map lines', () => {
  it('spots a train line that is only straight hops between stations', () => {
    expect(isSketch([[-1.08, 53.96], [-1.55, 54.52], [-1.23, 54.58]])).toBe(true);
    const road: [number, number][] = Array.from({ length: 200 }, (_, i) => [-1.2 - i * 0.0005, 54.5 + i * 0.0005]);
    expect(isSketch(road)).toBe(false);
  });
});

describe('map links', () => {
  const to: Place = { postcode: 'NE37 3HT', lat: 54.923578, lon: -1.514865 };
  it('builds links for each app', () => {
    expect(navLink('google', to)).toBe('https://www.google.com/maps/dir/?api=1&destination=NE37+3HT&travelmode=driving');
    expect(navLink('google', to, { by: 'transit' })).toContain('travelmode=transit');
    expect(navLink('waze', to)).toBe('https://waze.com/ul?ll=54.923578,-1.514865&navigate=yes');
    expect(navLink('apple', to)).toBe('https://maps.apple.com/?daddr=NE37+3HT&dirflg=d');
  });

  it('sends an exact address as coordinates, so the app goes to the door', () => {
    const door: Place = { ...to, lat: 54.9251, lon: -1.5102, label: 'Unit 4, Park Lane' };
    expect(navLink('google', door)).toContain('destination=54.925100%2C-1.510200');
    expect(navLink('apple', door)).toContain('daddr=54.925100%2C-1.510200');
  });
});

describe('exact addresses', () => {
  const places = { 'NE37 3HT': { postcode: 'NE37 3HT', lat: 54.92, lon: -1.51, area: 'Sunderland' }, 'TS3 8AT': { postcode: 'TS3 8AT', lat: 54.56, lon: -1.2 } };
  const job: Job = { id: 'a', ref: '', collect: 'TS3 8AT', deliver: 'NE37 3HT', carryover: false, deliverAt: { label: 'Unit 4', lat: 54.925, lon: -1.511, postcode: 'NE37 3HT' } };
  it('plans to the exact address when one was added for the postcode', () => {
    expect(stopAt(job, 'deliver', places)).toMatchObject({ postcode: 'NE37 3HT', lat: 54.925, lon: -1.511, label: 'Unit 4', area: 'Sunderland' });
    expect(stopAt(job, 'collect', places)).toEqual(places['TS3 8AT']);
  });
  it('drops back to the postcode when the postcode was changed', () => {
    expect(stopAt({ ...job, deliver: 'TS3 8AT' }, 'deliver', places)).toEqual(places['TS3 8AT']);
  });
});

describe('expense requests', () => {
  const part = (mode: TransitPart['mode'], label: string, from: string, to: string): TransitPart => ({ mode, label, from, to, start: 0, end: 0, coords: [] });
  const at = (t: string) => londonToEpoch('2026-11-18', t);
  const fare = {
    low: 10,
    high: 30,
    lines: [
      { label: 'Metro', low: 2, high: 5, basis: 'guide' as const },
      { label: 'Bus 15', low: 3, high: 3, basis: 'cap' as const },
      { label: 'Train (Northern)', low: 5, high: 20, basis: 'guide' as const },
    ],
    missing: [],
  };
  const jobs: Job[] = [
    { id: 'j1', ref: '12000001', collect: 'NE1 1AA', deliver: 'TS1 1AA', carryover: false },
    { id: 'j2', ref: '', collect: 'TS5 5AA', deliver: 'DL1 1AA', carryover: false },
  ];
  const rides = [
    part('WALK', 'Walk', 'TS1 1AA', 'Stop A'),
    part('METRO', 'Metro', 'Stop A', 'Central'),
    part('BUS', 'Bus 15', 'Central', 'Park Road'),
    part('RAIL', 'Northern', 'Park Road', 'Darlington'),
    part('RAIL', 'Northern', 'Darlington', 'Middlesbrough'),
    part('WALK', 'Walk', 'Middlesbrough', 'TS5 5AA'),
  ];
  const legs: Leg[] = [
    { id: 'g0', kind: 'transit', from: P('NE2 2AA', 0, 0), to: P('NE1 1AA', 0, 0), start: at('07:00'), end: at('07:40'), miles: 0, mins: 0, coords: [], parts: [rides[0]] },
    { id: 'j1', kind: 'job', jobId: 'j1', jobNo: 1, from: P('NE1 1AA', 0, 0), to: P('TS1 1AA', 0, 0), start: at('07:40'), end: at('09:00'), miles: 0, mins: 0, coords: [] },
    { id: 'g1', kind: 'transit', from: P('TS1 1AA', 0, 0), to: P('TS5 5AA', 0, 0), start: at('09:00'), end: at('11:23'), miles: 0, mins: 0, coords: [], parts: rides, fare },
    { id: 'j2', kind: 'job', jobId: 'j2', jobNo: 2, from: P('TS5 5AA', 0, 0), to: P('DL1 1AA', 0, 0), start: at('11:23'), end: at('12:30'), miles: 0, mins: 0, coords: [] },
    { id: 'g2', kind: 'transit', toHome: true, from: P('DL1 1AA', 0, 0), to: P('NE2 2AA', 0, 0), start: at('12:30'), end: at('14:05'), miles: 0, mins: 0, coords: [], parts: [part('RAIL', 'LNER', 'Darlington', 'Newcastle')], fare: { ...fare, lines: [fare.lines[2]] } },
  ];

  it('lists each ride on its own line, with capped bus fares filled in', () => {
    const req = expenseFor(legs, 2, jobs)!;
    expect(req.title).toBe('Job 2');
    expect(req.intro).toBe('Transportation from TS1 1AA to TS5 5AA via metro, bus and train.');
    expect(req.eta).toBe('ETA to TS5 5AA is 11:23 am');
    // Trains one after another are one ticket.
    expect(req.lines).toEqual([
      { what: 'Metro', from: 'Stop A', to: 'Central', price: undefined, local: true },
      { what: 'Bus 15', from: 'Central', to: 'Park Road', price: 3, local: true },
      { what: 'Train', from: 'Park Road', to: 'Middlesbrough', price: undefined, local: false },
    ]);
  });

  it('writes the description with the prices typed, and adds them up', () => {
    const req = expenseFor(legs, 2, jobs)!;
    expect(describeExpense(req, [2.5, 3, undefined])).toBe(
      'Transportation from TS1 1AA to TS5 5AA via metro, bus and train.\nMetro: Stop A to Central £2.50\nBus 15: Central to Park Road £3.00\nTrain: Park Road to Middlesbrough\n\nETA to TS5 5AA is 11:23 am',
    );
    expect(totalOf([2.5, 3, undefined])).toBeUndefined();
    expect(totalOf([2.5, 3, 53.4])).toBe(58.9);
    expect(readPrice('£53.40')).toBe(53.4);
    expect(readPrice('7,5')).toBe(7.5);
    expect(readPrice('')).toBeUndefined();
    expect(readPrice('abc')).toBeUndefined();
  });

  it('puts a day ticket on the first trip that uses it, and covers the rest', () => {
    const req = expenseFor(legs, 2, jobs)!;
    expect(ticketLabel([undefined, req])).toBe('Bus and metro');
    const first = { label: 'Bus and metro', claims: true, price: 7.5 };
    expect(describeExpense(req, [undefined, 3, 53.4], first)).toBe(
      'Transportation from TS1 1AA to TS5 5AA via metro, bus and train.\nBus and metro day ticket: £7.50\nTrain: Park Road to Middlesbrough £53.40\n\nETA to TS5 5AA is 11:23 am',
    );
    expect(totalOf(chargedPrices(req, [undefined, 3, 53.4], first))).toBe(60.9);
    // No price typed for the ticket yet: no total.
    expect(totalOf(chargedPrices(req, [undefined, 3, 53.4], { ...first, price: undefined }))).toBeUndefined();
    const later = { label: 'Bus and metro', claims: false };
    expect(describeExpense(req, [undefined, 3, 53.4], later)).toContain('\nBus and metro: covered by the day ticket bought earlier\nTrain:');
    expect(totalOf(chargedPrices(req, [undefined, 3, 53.4], later))).toBe(53.4);
    // A trip of buses only, covered by the ticket, costs nothing more.
    expect(totalOf(chargedPrices({ ...req, lines: req.lines.slice(0, 2) }, [undefined, 3], later))).toBe(0);
  });

  it('uses the job number from the sheet, and the last job for the trip home', () => {
    const named = jobs.map((j) => (j.id === 'j2' ? { ...j, ref: '12634444' } : j));
    expect(expenseFor(legs, 2, named)?.title).toBe('12634444');
    const home = expenseFor(legs, 4, named)!;
    expect(home.title).toBe('12634444');
    expect(describeExpense(home, [53.4])).toBe('Transportation from DL1 1AA to NE2 2AA via train.\nTrain: Darlington to Newcastle £53.40\n\nETA to NE2 2AA is 2:05 pm');
  });

  it('has nothing to claim for a walk or a job', () => {
    expect(expenseFor(legs, 0, jobs)).toBeUndefined();
    expect(expenseFor(legs, 1, jobs)).toBeUndefined();
  });

  it('writes times the way people do', () => {
    expect(fmtAmPm(at('00:05'))).toBe('12:05 am');
    expect(fmtAmPm(at('12:00'))).toBe('12:00 pm');
    expect(fmtAmPm(at('09:07'))).toBe('9:07 am');
  });
});

describe('pay weeks', () => {
  const at = (date: string, time: string) => londonToEpoch(date, time);
  it('runs Friday to Thursday (end of Thursday) and pays the Tuesday after', () => {
    // 3 Dec 2026 is a Thursday; 4 Dec is Friday.
    expect(payCutoff(at('2026-12-03', '11:59'))).toBe('2026-12-03');
    expect(payCutoff(at('2026-12-03', '23:59'))).toBe('2026-12-03');
    expect(payCutoff(at('2026-11-30', '09:00'))).toBe('2026-12-03');
    expect(payCutoff(at('2026-12-04', '00:00'))).toBe('2026-12-10');
    expect(payCutoff(at('2026-12-10', '16:30'))).toBe('2026-12-10');
    expect(payday('2026-12-03')).toBe('2026-12-08');
    expect(payday('2026-12-10')).toBe('2026-12-15');
  });

  it('counts a job as closed when it was marked, never before its own day', () => {
    const base: Job = { id: 'a', ref: '', collect: '', deliver: '', carryover: false, date: '2026-12-03' };
    expect(payCutoff(closedAt({ ...base, status: 'done', settledAt: at('2026-12-03', '10:00') }))).toBe('2026-12-03');
    expect(payCutoff(closedAt({ ...base, status: 'done', settledAt: at('2026-12-04', '10:00') }))).toBe('2026-12-10');
    // Not marked yet, or marked the day before: counted from the evening of the job's day.
    expect(payCutoff(closedAt(base))).toBe('2026-12-03');
    expect(payCutoff(closedAt({ ...base, status: 'done', settledAt: at('2026-12-02', '10:00') }))).toBe('2026-12-03');
  });

  it('rounds mileage to whole miles and matches weekly statement with tolls and fees', () => {
    const longJob: Job = { id: 'm', ref: '1', collect: 'A', deliver: 'B', carryover: false, status: 'done', roadMiles: 88.7, tolls: [{ key: 'tyne', name: 'Tyne Tunnel', amount: 2.34 }] };
    // 88.7 rounds to 89 miles -> 29 mi over 60 -> £20 + £5.80 = £25.80.
    expect(payFor(longJob, DEFAULT_RATES).total).toBe(25.8);
    // Statement adds tolls (+£2.34) and subtracts weekly admin (£5) + insurance (£6.50) = £11.50.
    expect(weekStatement([longJob], DEFAULT_RATES)).toEqual({
      jobsEarned: 25.8,
      tolls: 2.34,
      deductions: 11.5,
      net: 16.64,
      toCome: 0,
    });
    // Empty week has no deductions.
    expect(weekStatement([], DEFAULT_RATES).deductions).toBe(0);
  });

  it('pays an aborted job a week later unless its VMO is in by the cut-off', () => {
    const aborted: Job = { id: 'a', ref: '', collect: '', deliver: '', carryover: false, date: '2026-12-03', status: 'failed', settledAt: at('2026-12-03', '09:00') };
    expect(payWeekOf({ ...aborted, vmoAt: at('2026-12-03', '11:00') })).toBe('2026-12-03');
    expect(payWeekOf(aborted)).toBe('2026-12-10');
    // VMO sent after the cut-off: the next week, and never later than without one.
    expect(payWeekOf({ ...aborted, vmoAt: at('2026-12-05', '10:00') })).toBe('2026-12-10');
    expect(payWeekOf({ ...aborted, vmoAt: at('2026-12-20', '10:00') })).toBe('2026-12-10');
    expect(payWeekOf({ ...aborted, status: 'done' })).toBe('2026-12-03');
  });

  it('asks for the abort job number until it is filled in', () => {
    const aborted: Job = { id: 'a', ref: '12000001', collect: '', deliver: '', carryover: false, date: '2026-12-03', status: 'failed' };
    expect(abortNote(aborted)).toBe(' · abort no. missing');
    expect(abortNote({ ...aborted, abortRef: '  ' })).toBe(' · abort no. missing');
    expect(abortNote({ ...aborted, abortRef: '12000001' })).toBe('');
    expect(abortNote({ ...aborted, abortRef: '12000555' })).toBe(' · abort #12000555');
    expect(abortNote({ ...aborted, status: 'done' })).toBe('');
  });
});

describe('carryover pay miles', () => {
  it('measures a carryover from collection to its delivery address, not to home', async () => {
    const places = { C: P('C', 0, 0), D: P('D', 0, 6), H: P('H', 2, 0) };
    const plan = await planDriver(
      { start: places.H, home: places.H, mode: 'lift', leaveMs: 0, jobs: [{ ...job('j', 'C', 'D', true) }], places, autoOrder: true, handoverMin: 0 },
      fake,
    );
    const leg = plan.legs.find((l) => l.kind === 'job')!;
    expect(leg.toHome).toBe(true);
    expect(leg.payMiles).toBeCloseTo(6 * 0.621371, 1);
    expect(leg.miles).toBeCloseTo(2 * 0.621371, 1);
  });
});

describe('tolls', () => {
  it('spots a toll crossing on a road line, even a long straight stretch', () => {
    // The A19 through the Tyne Tunnel, as the road router draws it.
    expect(tollsOnRoute([[-1.49, 54.97], [-1.4827, 54.9791], [-1.4861, 54.9858], [-1.4873, 54.991], [-1.49, 55.0]])).toEqual(['tyne']);
    // The Humber Bridge is one 2 km segment with no point near the middle.
    expect(tollsOnRoute([[-0.4492, 53.6969], [-0.4509, 53.7168]])).toEqual(['humber']);
    // A road a few miles away is not a crossing.
    expect(tollsOnRoute([[-1.55, 54.97], [-1.55, 55.0]])).toEqual([]);
    expect(tollsOnRoute(undefined)).toEqual([]);
  });

  it('lists crossings in the order they are driven, and charges the Tamar Bridge heading east only', () => {
    const tyneThenHumber: [number, number][] = [[-1.4827, 54.9791], [-1.4873, 54.991], [-0.4492, 53.6969], [-0.4509, 53.7168]];
    expect(tollsOnRoute(tyneThenHumber)).toEqual(['tyne', 'humber']);
    expect(tollsOnRoute([...tyneThenHumber].reverse())).toEqual(['humber', 'tyne']);
    const east: [number, number][] = [[-4.2084, 50.4087], [-4.2045, 50.4084], [-4.2009, 50.4081]];
    expect(tollsOnRoute(east)).toEqual(['tamar']);
    expect(tollsOnRoute([...east].reverse())).toEqual([]);
  });

  it('adds a toll at the price paid last time, else the listed price, and adds a job’s tolls up', () => {
    expect(tollToAdd('tyne', {})).toEqual({ key: 'tyne', name: 'Tyne Tunnel', amount: 2.6 });
    expect(tollToAdd('tyne', { tyne: { name: 'Tyne Tunnel', amount: 2.34 } })?.amount).toBe(2.34);
    // No guess for a toll whose price depends on the time of day.
    expect(tollToAdd('blackwall', {})).toBeUndefined();
    expect(tollTotal({ tolls: [{ key: 'tyne', name: 'Tyne Tunnel', amount: 2.34 }, { key: 'tyne2', name: 'x', amount: 2.34 }] })).toBe(4.68);
    // Tolls are claimed back, so they never change what the job pays.
    const base = { id: 'a', ref: '', collect: 'A', deliver: 'B', carryover: false, sheetMiles: 30 };
    expect(payFor({ ...base, tolls: [{ key: 'tyne', name: 'Tyne Tunnel', amount: 2.34 }] }, DEFAULT_RATES).total).toBe(payFor(base, DEFAULT_RATES).total);
  });
});

describe('a carryover and its delivery', () => {
  const carry: Job = { id: 'c', ref: '777', collect: 'A', deliver: 'B', carryover: true, date: '2026-12-07', sheetMiles: 40 };
  const viaOffer: Job = { id: 'd', ref: '777', collect: 'H', deliver: 'B', carryover: false, date: '2026-12-08', sheetMiles: 40, carriedFrom: 'c' };
  it('are linked, by the delivery offer or by the same job number on a later day', () => {
    expect(deliveryOf(carry, [carry, viaOffer])).toBe(viaOffer);
    expect(carriedOverFrom(viaOffer, [carry, viaOffer])).toBe(carry);
    const typed = { ...viaOffer, carriedFrom: undefined };
    expect(deliveryOf(carry, [carry, typed])).toBe(typed);
    expect(carriedOverFrom(typed, [carry, typed])).toBe(carry);
    // An earlier job with the same number is not its delivery.
    expect(deliveryOf(carry, [carry, { ...typed, date: '2026-12-06' }])).toBeUndefined();
  });
  it('count as one job: once a delivery is added, the carryover is not still to do', () => {
    expect(totals([carry], DEFAULT_RATES).todo).toBe(1);
    expect(totals([carry], DEFAULT_RATES, [carry, viaOffer]).todo).toBe(0);
    expect(totals([carry, viaOffer], DEFAULT_RATES)).toMatchObject({ todo: 1, toCome: 20 });
    // Done on both days, but counted and paid once, on the delivery.
    const done = { ...viaOffer, status: 'done' as const, settledAt: 5 };
    expect(totals([{ ...carry, status: 'done', settledAt: 5 }, done], DEFAULT_RATES)).toMatchObject({ done: 1, todo: 0, earned: 20, miles: 40 });
  });
  it('is done when its delivery is done, and back to do when the delivery is put back', () => {
    const done = { ...viaOffer, status: 'done' as const, settledAt: 5 };
    expect(carryoverSync(carry, [carry, viaOffer])).toBeUndefined();
    expect(carryoverSync(carry, [carry, done])).toEqual({ status: 'done', settledAt: 5 });
    const synced = { ...carry, status: 'done' as const, settledAt: 5 };
    expect(carryoverSync(synced, [synced, done])).toBeUndefined();
    expect(carryoverSync(synced, [synced, viaOffer])).toEqual({ status: undefined, settledAt: undefined });
    // An aborted carryover is left alone.
    expect(carryoverSync({ ...carry, status: 'failed' }, [carry, done])).toBeUndefined();
  });
});
