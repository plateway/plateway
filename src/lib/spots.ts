import { getJson } from './http';
import type { Job, Place, Spot } from './types';

type Places = Record<string, Place | null | undefined>;

/**
 * Where a job's collection or delivery really is: the exact address when one was added for
 * that postcode, otherwise the middle of the postcode. Undefined while the postcode is looked up.
 */
export function stopAt(job: Job, which: 'collect' | 'deliver', places: Places): Place | null | undefined {
  const postcode = which === 'collect' ? job.collect : job.deliver;
  const base = places[postcode];
  const spot = which === 'collect' ? job.collectAt : job.deliverAt;
  if (!base || !spot || spot.postcode !== postcode) return base;
  return { ...base, lat: spot.lat, lon: spot.lon, label: spot.label };
}

/** The exact address for a stop, if one was added for its current postcode. */
export function spotOf(job: Job, which: 'collect' | 'deliver'): Spot | undefined {
  const spot = which === 'collect' ? job.collectAt : job.deliverAt;
  const postcode = which === 'collect' ? job.collect : job.deliver;
  return spot && spot.postcode === postcode ? spot : undefined;
}

export type AddressHit = { label: string; detail: string; lat: number; lon: number };

type PhotonFeature = {
  geometry: { coordinates: [number, number] };
  properties: { name?: string; housenumber?: string; street?: string; locality?: string; district?: string; city?: string; postcode?: string };
};

/** About a mile around the postcode: an address further off is not the one on the sheet. */
const BOX_LAT = 0.015;
const BOX_LON = 0.025;

/**
 * Finds addresses near a postcode from OpenStreetMap, through the free Photon service.
 * Only the typed text and the area around the postcode are sent.
 */
export async function searchAddress(text: string, near: Place): Promise<AddressHit[]> {
  const q = text.trim();
  if (q.length < 2) return [];
  const bbox = [near.lon - BOX_LON, near.lat - BOX_LAT, near.lon + BOX_LON, near.lat + BOX_LAT].map((n) => n.toFixed(4)).join(',');
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&bbox=${bbox}&limit=8&lang=en`;
  const res = await getJson<{ features: PhotonFeature[] }>(url, undefined, { timeoutMs: 10_000, retries: 0 });
  const seen = new Set<string>();
  const hits: AddressHit[] = [];
  for (const f of res.features ?? []) {
    const p = f.properties;
    const road = [p.housenumber, p.street].filter(Boolean).join(' ');
    const label = p.name && road && !p.name.includes(road) ? `${p.name}, ${road}` : p.name || road;
    if (!label) continue;
    const detail = [p.locality ?? p.district ?? p.city, p.postcode].filter(Boolean).join(', ');
    const key = `${label}|${detail}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const [lon, lat] = f.geometry.coordinates;
    hits.push({ label, detail, lat, lon });
  }
  return hits.slice(0, 5);
}
