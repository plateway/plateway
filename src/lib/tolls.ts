import type { Coords, Job, LatLon } from './types';

/** A toll paid on a job, kept with the job so it can be claimed back. */
export type JobToll = {
  /** A toll from the list below, or "own:<name>" for one the driver typed. */
  key: string;
  name: string;
  amount: number;
};

/** What the driver last paid at each toll, by key, so the next one is a single tap. Their own tolls live here too. */
export type TollsUsed = Record<string, { name: string; amount: number }>;

/** A UK toll a car can pay. Prices change, so the driver can always type their own. */
export type Toll = {
  id: string;
  name: string;
  /** The price paid without an account, or null when it varies too much to guess. */
  price: number | null;
  /** The price with a pre-pay account, when it is cheaper. */
  account?: number;
  note?: string;
  /** Points on the road where the route crosses it. Tolls with none are never spotted on a route. */
  at?: LatLon[];
  /** Metres from a point that still counts as crossing. */
  within?: number;
  /** Only paid when crossing heading east, as on the Tamar Bridge into Plymouth. */
  eastOnly?: boolean;
};

/** When the prices below were last checked against each operator. */
export const TOLLS_CHECKED = 'Dec 2026';

/** Car prices. Points were checked against routed roads across each crossing. */
export const TOLLS: Toll[] = [
  { id: 'tyne', name: 'Tyne Tunnel', price: 2.6, account: 2.34, note: 'Pay by midnight the next day', at: [{ lat: 54.985, lon: -1.4861 }] },
  { id: 'dartford', name: 'Dartford Crossing', price: 3.5, account: 2.8, note: '6am to 10pm. Pay by midnight the next day', at: [{ lat: 51.4655, lon: 0.2595 }], within: 450 },
  { id: 'gateway', name: 'Mersey Gateway', price: 2.4, note: 'Also the Silver Jubilee Bridge. Pay by midnight the next day', at: [{ lat: 53.3523, lon: -2.7124 }] },
  { id: 'mersey-tunnels', name: 'Mersey Tunnels', price: 2.4, note: 'Queensway or Kingsway', at: [{ lat: 53.4024, lon: -3.0004 }, { lat: 53.4131, lon: -3.0102 }] },
  { id: 'humber', name: 'Humber Bridge', price: 2, account: 1.5, at: [{ lat: 53.7068, lon: -0.45 }] },
  { id: 'tamar', name: 'Tamar Bridge', price: 2.6, note: 'Paid going into Plymouth only', at: [{ lat: 50.4084, lon: -4.2045 }], eastOnly: true },
  { id: 'm6toll', name: 'M6 Toll', price: 12, account: 10.2, note: 'Full route. Less for one or two zones' },
  { id: 'congestion', name: 'London Congestion Charge', price: 18, note: 'Weekdays 7am to 6pm, weekends 12 to 6pm' },
  { id: 'ulez', name: 'London ULEZ', price: 12.5, note: 'Only for cars that miss the emission standard' },
  { id: 'blackwall', name: 'Blackwall or Silvertown Tunnel', price: null, note: 'Price depends on the time of day' },
];

export const tollById = (id: string) => TOLLS.find((t) => t.id === id);

export const ownKey = (name: string) => `own:${name.trim().toLowerCase().replace(/\s+/g, ' ')}`;

/** The tolls on a job, added up. */
export const tollTotal = (job: Pick<Job, 'tolls'>) => Math.round((job.tolls ?? []).reduce((s, t) => s + t.amount, 0) * 100) / 100;

const metres = (a: LatLon, b: LatLon) => {
  const k = Math.PI / 180;
  return Math.hypot((b.lon - a.lon) * Math.cos(((a.lat + b.lat) / 2) * k) * 111320, (b.lat - a.lat) * 110540);
};

/** How close a road line from a to b passes to p, in metres. */
function toSegment(p: LatLon, a: LatLon, b: LatLon): number {
  const k = Math.cos(p.lat * (Math.PI / 180)) * 111320;
  const ax = (a.lon - p.lon) * k, ay = (a.lat - p.lat) * 110540;
  const bx = (b.lon - p.lon) * k, by = (b.lat - p.lat) * 110540;
  const dx = bx - ax, dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
  return Math.hypot(ax + t * dx, ay + t * dy);
}

/** The tolls a road route crosses, by id, in the order they are crossed. */
export function tollsOnRoute(coords: Coords | undefined): string[] {
  if (!coords || coords.length < 2) return [];
  const found: { id: string; at: number }[] = [];
  for (const toll of TOLLS) {
    if (!toll.at) continue;
    const limit = toll.within ?? 250;
    let hit = -1;
    for (let i = 1; i < coords.length && hit < 0; i++) {
      const a = { lon: coords[i - 1][0], lat: coords[i - 1][1] };
      const b = { lon: coords[i][0], lat: coords[i][1] };
      if (toll.eastOnly && b.lon <= a.lon) continue;
      // Skip far-off stretches quickly before the exact check.
      if (toll.at.some((p) => metres(p, a) < limit + 20000 && toSegment(p, a, b) <= limit)) hit = i;
    }
    if (hit >= 0) found.push({ id: toll.id, at: hit });
  }
  return found.sort((x, y) => x.at - y.at).map((f) => f.id);
}

/** The toll to add for a list entry: the price the driver used last time, else the listed price. */
export function tollToAdd(id: string, used: TollsUsed): JobToll | undefined {
  const toll = tollById(id);
  const amount = used[id]?.amount ?? toll?.price;
  if (!toll || amount == null) return undefined;
  return { key: id, name: toll.name, amount };
}
