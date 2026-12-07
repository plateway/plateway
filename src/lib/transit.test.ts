import { describe, expect, it, vi } from 'vitest';

const calls: string[] = [];
vi.mock('./http', () => ({
  ServiceError: class extends Error {},
  // Nothing within the usual 15-minute walk; a trip once 30-minute walks are allowed.
  getJson: async (url: string) => {
    calls.push(url);
    if (!url.includes('maxPostTransitTime=1800')) return { itineraries: [], direct: [] };
    const t = (m: number) => new Date(Date.UTC(2026, 11, 8, 9, m)).toISOString();
    return { itineraries: [{ startTime: t(13), endTime: t(59), duration: 2760, legs: [{ mode: 'BUS', from: { name: 'A' }, to: { name: 'B' }, startTime: t(13), endTime: t(40), routeShortName: 'X18' }, { mode: 'WALK', from: { name: 'B' }, to: { name: 'C' }, startTime: t(40), endTime: t(59) }] }] };
  },
}));

describe('public transport search', () => {
  it('tries again with longer walks when a stop is more than 15 minutes from the place', async () => {
    const { transitTrips } = await import('./transit');
    const found = await transitTrips({ lat: 54.92, lon: -1.51 }, { lat: 55.19, lon: -1.66 }, Date.UTC(2026, 11, 8, 9, 5));
    expect(found.trips[0]?.parts.map((p) => p.label)).toEqual(['Bus X18', 'Walk']);
    expect(found.walkMin).toBe(30);
    expect(calls).toHaveLength(2);
    expect(calls[0]).not.toContain('maxPostTransitTime');
  });

  it('stops at the longest walk the driver allows', async () => {
    calls.length = 0;
    const { transitTrips } = await import('./transit');
    const found = await transitTrips({ lat: 54.92, lon: -1.51 }, { lat: 55.19, lon: -1.66 }, Date.UTC(2026, 11, 8, 9, 5), 15);
    expect(found).toEqual({ trips: [], walkMin: 15 });
    expect(calls).toHaveLength(1);
  });
});
