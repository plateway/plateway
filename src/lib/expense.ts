import { fareText } from './fares';
import { fmtTime } from './time';
import type { Job, Leg, Place, TransitMode } from './types';

/** One ride in a trip, priced on its own line: "Train: Leeds to Newcastle £53.40". */
export type ExpenseLine = {
  /** "Train", "Bus 157", "Metro". */
  what: string;
  from: string;
  to: string;
  /** A bus, metro or tram ride, which a local day ticket covers. */
  local: boolean;
  /** A capped bus fare, filled in for the driver. Trains and metros are left for the driver to type. */
  price?: number;
};

/** An expense request for one trip between jobs, laid out like the company's expenses form. */
export type ExpenseRequest = {
  title: string;
  /** "Transportation from TS1 1AA to TS5 5AA via metro, bus and train." */
  intro: string;
  lines: ExpenseLine[];
  /** "ETA to TS5 5AA is 11:23 am" */
  eta: string;
  /** The fare estimate, as a hint. */
  guide: string;
};

const MODE_WORD: Partial<Record<TransitMode, string>> = { METRO: 'metro', BUS: 'bus', RAIL: 'train', TRAM: 'tram', FERRY: 'ferry' };

const placeName = (p: Place) => p.postcode || p.area || 'my location';

/** "11:23 am", the way expense requests are usually written. */
export function fmtAmPm(ms: number): string {
  const [h, m] = fmtTime(ms).split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}

function joinWords(words: string[]): string {
  return words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

export const pounds2 = (n: number) => `£${n.toFixed(2)}`;

/** Reads a typed price such as "53.4", "£53.40" or "7,50". Undefined when it is blank or not a price. */
export function readPrice(text: string): number | undefined {
  const t = text.replace(/[£\s]/g, '').replace(',', '.');
  if (!/^\d+(\.\d{0,2})?$/.test(t)) return undefined;
  return Math.round(Number(t) * 100) / 100;
}

/**
 * The expense request for a bus, train or metro trip. The title is the job
 * number the trip is for: the job collected at the end of the trip, or the
 * last job done before the trip home. Undefined for trips with nothing to pay.
 */
export function expenseFor(legs: Leg[], index: number, jobs: Job[]): ExpenseRequest | undefined {
  const leg = legs[index];
  if (leg.kind !== 'transit' || !leg.parts || !leg.fare) return undefined;
  const words = [...new Set(leg.parts.map((p) => MODE_WORD[p.mode]).filter((w): w is string => !!w))];
  if (!words.length) return undefined;

  const jobLeg = leg.toHome ? legs.slice(0, index).reverse().find((l) => l.kind === 'job') : legs.slice(index + 1).find((l) => l.kind === 'job');
  const job = jobs.find((j) => j.id === jobLeg?.jobId);
  const title = job?.ref || (jobLeg ? `Job ${jobLeg.jobNo}` : 'Travel');

  // Trains ridden one after another are one ticket, as the fare estimate treats them.
  const caps = leg.fare.lines.filter((l) => l.basis === 'cap');
  const lines: ExpenseLine[] = [];
  let lastWasTrain = false;
  for (const part of leg.parts) {
    if (part.mode === 'WALK') continue;
    if (part.mode === 'RAIL' && lastWasTrain) {
      lines[lines.length - 1].to = part.to;
      continue;
    }
    lastWasTrain = part.mode === 'RAIL';
    const what = part.mode === 'RAIL' ? 'Train' : part.mode === 'METRO' ? 'Metro' : part.label;
    const capIdx = part.mode === 'BUS' ? caps.findIndex((c) => c.label === part.label) : -1;
    const price = capIdx >= 0 ? caps.splice(capIdx, 1)[0].high : undefined;
    lines.push({ what, from: part.from, to: part.to, price, local: part.mode === 'BUS' || part.mode === 'METRO' || part.mode === 'TRAM' });
  }

  const to = placeName(leg.to);
  return {
    title,
    intro: `Transportation from ${placeName(leg.from)} to ${to} via ${joinWords(words)}.`,
    lines,
    eta: `ETA to ${to} is ${fmtAmPm(leg.end)}`,
    guide: fareText(leg.fare),
  };
}

/** Identifies a ride across re-plans, so a typed price stays with it. */
export const rideKey = (req: ExpenseRequest, l: ExpenseLine) => `${req.title}|${l.what}|${l.from}|${l.to}`;

/** A local day ticket, as one trip's request sees it. */
export type TicketUse = {
  /** "Bus and metro". */
  label: string;
  /** True on the first trip that uses it, which claims its price. Later trips are covered. */
  claims: boolean;
  price?: number;
};

/** "Bus and metro", from the kinds of local ride a day ticket covers. */
export function ticketLabel(reqs: (ExpenseRequest | undefined)[]): string {
  const kinds = new Set<string>();
  for (const r of reqs) for (const l of r?.lines ?? []) if (l.local) kinds.add(l.what.startsWith('Bus') ? 'bus' : l.what.startsWith('Tram') ? 'tram' : 'metro');
  const words = ['bus', 'metro', 'tram'].filter((w) => kinds.has(w));
  const text = joinWords(words) || 'bus';
  return text[0].toUpperCase() + text.slice(1);
}

const hasLocal = (req: ExpenseRequest) => req.lines.some((l) => l.local);

/** The description to paste, with each ride and the price typed for it. With a day ticket, local rides share one line. */
export function describeExpense(req: ExpenseRequest, prices: (number | undefined)[], ticket?: TicketUse): string {
  const rides: string[] = [];
  let ticketDone = false;
  req.lines.forEach((l, i) => {
    if (ticket && l.local) {
      if (ticketDone) return;
      ticketDone = true;
      rides.push(ticket.claims ? `${ticket.label} day ticket:${ticket.price != null ? ` ${pounds2(ticket.price)}` : ''}` : `${ticket.label}: covered by the day ticket bought earlier`);
      return;
    }
    rides.push(`${l.what}: ${l.from} to ${l.to}${prices[i] != null ? ` ${pounds2(prices[i])}` : ''}`);
  });
  return [req.intro, ...rides, '', req.eta].join('\n');
}

/** The prices that make up a trip's amount: each ride not on a day ticket, plus the ticket on the trip that claims it. */
export function chargedPrices(req: ExpenseRequest, prices: (number | undefined)[], ticket?: TicketUse): (number | undefined)[] {
  if (!ticket || !hasLocal(req)) return prices;
  const out = prices.filter((_, i) => !req.lines[i].local);
  if (ticket.claims) out.push(ticket.price);
  return out;
}

/** The amount to request: every ride added up, or undefined while any price is missing. Zero when the day ticket covers it all. */
export function totalOf(prices: (number | undefined)[]): number | undefined {
  if (prices.some((p) => p == null)) return undefined;
  return Math.round(prices.reduce<number>((s, p) => s + (p ?? 0), 0) * 100) / 100;
}
