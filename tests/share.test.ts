import { describe, expect, it } from 'vitest';
import { nearby } from '@/lib/nearby';
import { clearDayTrips, fullDays, keepSpots, withDayTrip, type PlanItem } from '@/lib/plan';
import { openSearch, openTrip, packSearch, packTrip, readPlan, tripDates } from '@/lib/share';
import { runSearch } from '@/lib/search';
import { DEFAULT_SPEC, DEFAULT_WHEN, normalizeSpec } from '@/lib/spec';
import type { SearchSpec } from '@/lib/types';

const TODAY = '2026-09-01';
const HOME = { label: 'Frankfurt', lat: 50.11552, lon: 8.68417, cc: 'DE', airports: ['FRA'] };
const spec = (p: Partial<SearchSpec> = {}): SearchSpec => normalizeSpec({ ...DEFAULT_SPEC, origins: [HOME], live: false, ...p });
const b64 = (s: string) => Buffer.from(s).toString('base64url');

describe('shared searches', () => {
  it('come back the same', () => {
    const s = spec({ tagsAny: ['food'], travellers: 3, budgetTotal: 180, when: { ...DEFAULT_WHEN, weekendsAhead: 7 }, modes: { ...DEFAULT_SPEC.modes, flight: false } });
    const got = openSearch(packSearch(s), TODAY)!;
    expect(got).toEqual({ ...s, origins: [{ ...HOME, lat: 50.12, lon: 8.68 }] });
  });
  it('leave out where you have been, your wishlist and your busy days', () => {
    const s = packSearch(spec({ visited: ['rome'], wishlist: ['oslo'], beenCountries: ['IT'], skipVisited: true, when: { ...DEFAULT_WHEN, blackouts: ['2026-09-12'] } }));
    const json = Buffer.from(s, 'base64url').toString();
    expect(json).not.toMatch(/rome|oslo|"IT"|2026-09-12|isited/);
  });
  it('still open links made before, which held every setting', () => {
    const old = spec({ travellers: 2, visited: ['rome'], origins: [{ ...HOME, label: 'Kraków' }] });
    const got = openSearch(b64(JSON.stringify(old)), TODAY)!;
    expect([got.travellers, got.origins[0].label, got.visited]).toEqual([2, 'Kraków', []]);
  });
  it('fall back to weekends once the dates have passed', () => {
    const s = spec({ travellers: 2, when: { ...DEFAULT_WHEN, kind: 'exact', depart: '2026-03-06', ret: '2026-03-08' } });
    const got = openSearch(packSearch(s), TODAY)!;
    expect([got.when.kind, got.travellers]).toEqual(['weekends', 2]);
  });
  it('turn away nonsense', () => {
    for (const bad of ['', '%%%', b64('null'), b64('[1'), b64('{"origins":[{"label":5}]}'), 'A'.repeat(30_000)]) expect(openSearch(bad, TODAY)).toBeNull();
    expect(openSearch(b64('{"travellers":"many","sort":"<b>"}'), TODAY)).toMatchObject({ travellers: 1, sort: 'score' });
  });
});

describe('shared trips', () => {
  const s = spec({ scope: 'places', places: ['prague'], wishlist: ['oslo'], when: { ...DEFAULT_WHEN, leaveAfter: '16:00' } });
  const trip = runSearch(s, { flights: [], today: TODAY }).trips[0];
  const plan: PlanItem[] = [{ when: 'Saturday morning', title: 'Kutná Hora', text: 'A silver town.', lat: 49.95, lon: 15.27, day: true }, { when: 'Saturday evening', title: 'Vinohrady', text: 'Dinner.' }];
  it('carry the plan and settings, not the wishlist', async () => {
    const packed = await packTrip(trip, s, plan);
    expect(packed.length).toBeLessThan(900);
    const got = (await openTrip(packed, TODAY))!;
    expect(got.plan).toEqual(plan);
    expect(got.spec!.origins[0].label).toBe('Frankfurt');
    expect(got.spec!.when.leaveAfter).toBe('16:00');
    expect(got.spec!.wishlist).toEqual([]);
  });
  it('turn away broken links and huge ones', async () => {
    for (const bad of ['', 'z', 'zAAAA', 'j%%', `j${b64('nope')}`]) expect(await openTrip(bad, TODAY)).toBeNull();
    const big = new Uint8Array(await new Response(new Blob([`{"x":"${'a'.repeat(5_000_000)}"}`]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    expect(big.length).toBeLessThan(15_000);
    expect(await openTrip(`z${Buffer.from(big).toString('base64url')}`, TODAY)).toBeNull();
  });
  it('keep only proper stops', () => {
    expect(readPlan([{ when: 'Someday', title: 'x' }, { when: 'Friday evening' }, null, { when: 'Friday evening', title: ' A\n b ', text: 7, lat: 400, lon: 1 }]))
      .toEqual([{ when: 'Friday evening', title: 'A b', text: '' }]);
    expect(readPlan('no')).toEqual([]);
  });
  it('need two sensible dates', () => {
    expect(tripDates('2026-10-02', '2026-10-04')).toEqual({ depart: '2026-10-02', ret: '2026-10-04' });
    for (const [a, b] of [['2026-10-04', '2026-10-02'], ['2026-10-04', '2027-10-02'], ['x', '2026-10-02'], [['a'], undefined]]) expect(tripDates(a, b)).toBeNull();
  });
});

describe('day trips', () => {
  const slots = ['Friday evening', 'Saturday morning', 'Saturday afternoon', 'Saturday evening', 'Sunday morning'];
  const at = (when: string, title: string): PlanItem => ({ when, title, text: '' });
  const trip = { title: 'Siena', text: 'Hill town.', lat: 43.3, lon: 11.3 };
  it('come from places close by, never the town itself', () => {
    const l = nearby(43.77, 11.25, 'florence');
    expect(l.length).toBeGreaterThan(1);
    expect(l.every((n) => n.id !== 'florence' && n.km <= 110)).toBe(true);
    expect(l.map((n) => n.km)).toEqual([...l.map((n) => n.km)].sort((a, b) => a - b));
  });
  it('only fit days with a morning and an afternoon', () => expect(fullDays(slots)).toEqual(['Saturday']));
  it('take over the day and leave the evening', () => {
    const got = withDayTrip([at('Friday evening', 'A'), at('Saturday morning', 'B'), at('Saturday afternoon', 'C'), at('Saturday evening', 'D')], 'Saturday', trip, slots);
    expect(got.map((s) => s.title)).toEqual(['A', 'Siena', 'D']);
    expect(got[1]).toMatchObject({ when: 'Saturday morning', day: true });
  });
  it('stay whole when the plan is rewritten', () => {
    const next = [at('Saturday morning', 'Siena'), at('Saturday afternoon', 'X'), at('Saturday evening', 'Y')];
    const got = clearDayTrips(keepSpots(next, [{ ...trip, when: 'Saturday morning', day: true }]));
    expect(got.map((s) => [s.title, !!s.day])).toEqual([['Siena', true], ['Y', false]]);
  });
});
