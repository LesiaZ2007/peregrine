// Each of these was a real mistake in the numbers: a trip that looked cheaper, longer or easier than it is.
import { describe, expect, it } from 'vitest';
import { bestCrossing } from '@/lib/ferries';
import { bestPair, type RideTimes } from '@/lib/pairs';
import { rechoose, travelCost } from '@/lib/pick';
import { applyGroundFare, flightFits, runSearch } from '@/lib/search';
import { DEFAULT_SPEC, normalizeSpec } from '@/lib/spec';
import type { FlightFare, GroundFare, HomeBase, Mode, SearchSpec } from '@/lib/types';

const TODAY = '2026-12-23';
const PRAGUE: HomeBase = { label: 'Prague', lat: 50.0755, lon: 14.4378, cc: 'CZ', airports: ['PRG'] };
const FLORENCE: HomeBase = { label: 'Florence', lat: 43.7696, lon: 11.2558, cc: 'IT', airports: ['FLR', 'PSA'] };
const only = (...m: Mode[]) => Object.fromEntries((['train', 'bus', 'flight', 'ferry', 'rideshare', 'drive'] as Mode[]).map((x) => [x, m.includes(x)])) as SearchSpec['modes'];
const spec = (p: Partial<SearchSpec> = {}) => normalizeSpec({
  ...DEFAULT_SPEC, origins: [PRAGUE], when: { ...DEFAULT_SPEC.when, kind: 'exact', depart: '2027-01-15', ret: '2027-01-17' }, ...p,
});
const find = (id: string, p: Partial<SearchSpec> = {}, flights: FlightFare[] = []) =>
  runSearch(spec({ scope: 'places', places: [id], maxDistanceKm: 0, ...p }), { today: TODAY, flights });
const fare = (p: Partial<FlightFare> = {}): FlightFare => ({
  from: 'PRG', depart: '2027-01-15', ret: '2027-01-17', toAirport: 'BRI', name: 'Bari', country: 'Italy', lat: 41.1, lon: 16.8, priceUsd: 100, stops: 0,
  carrier: 'Air', link: 'x', source: 'Ryanair', outDep: '2027-01-15T18:00', outArr: '2027-01-15T20:00', inDep: '2027-01-17T17:00', inArr: '2027-01-17T19:00', ...p,
});
const flix = (p: Partial<GroundFare> = {}): GroundFare => ({ mode: 'bus', priceUsd: 40, outMin: 120, transfers: 0, carrier: 'FlixBus', link: 'x', overnight: false, ...p });

describe('times', () => {
  const w = { depart: '2027-01-15', ret: '2027-01-17', nights: 2, spanHours: 57, label: '' };
  it('landing after midnight is late, not early', () => {
    expect(flightFits(fare({ inArr: '2027-01-18T00:15' }), w, spec())).toBe(false);
    expect(flightFits(fare(), w, spec())).toBe(true);
  });
  it('a fare without times is marked unchecked and never sold as certain', () => {
    const o = find('bari', { modes: only('flight') }, [fare({ outDep: undefined, outArr: undefined, inDep: undefined, inArr: undefined })]).trips[0].best;
    expect(o.timesUnchecked).toBe(true);
    expect(o.sure!.level).toBeLessThan(5);
  });
  it('counts the journey to a far airport before a flight', () => {
    expect(flightFits(fare({ outDep: '2027-01-15T16:30' }), w, spec())).toBe(true);
    expect(flightFits(fare({ outDep: '2027-01-15T16:30' }), w, spec(), 90)).toBe(false);
  });
  it('a long coach ride gives no free hours and no free bed', () => {
    const t = find('krakow', { modes: only('bus') }).trips[0];
    expect(t.hoursThere).toBe(Math.round(57 - (t.best.outMin / 60) * 2));
    expect(t.costs.nights).toBe(2);
  });
  it('real coach times set the hours there', () => {
    const t = find('dresden', { modes: only('bus') }).trips[0];
    expect(applyGroundFare(t, flix({ hoursThere: 31 }), spec())).toBe(true);
    expect(t.hoursThere).toBe(31);
  });
});

describe('coach pairs', () => {
  const r = (dep: string, arr: string, priceEur: number): RideTimes => ({ dep: `${dep}:00`, arr: `${arr}:00`, priceEur, transfers: 0, durationMin: (Date.parse(`${arr}Z`) - Date.parse(`${dep}Z`)) / 60000 });
  const rules = { depart: '2027-01-16', ret: '2027-01-16', leaveAfter: '07:00', backBy: '23:00', overnight: true, minHoursThere: 0, maxLegHours: 10 };
  it('never returns before arriving', () => {
    expect(bestPair([r('2027-01-16T14:00', '2027-01-16T16:00', 5)], [r('2027-01-16T11:00', '2027-01-16T13:00', 5)], rules)).toBeNull();
  });
  it('a 1 am bus home does not win by a few euros', () => {
    const p = bestPair([r('2027-01-15T18:00', '2027-01-15T20:00', 10)], [r('2027-01-17T01:00', '2027-01-17T03:00', 8), r('2027-01-17T18:00', '2027-01-17T20:00', 12)], { ...rules, depart: '2027-01-15', ret: '2027-01-17' })!;
    expect(p.back.priceEur).toBe(12);
    expect(p.hoursThere).toBe(46);
  });
  it('sleeping on board only counts when you wake up there', () => {
    const p = bestPair([r('2027-01-15T22:00', '2027-01-16T06:00', 10)], [r('2027-01-17T18:00', '2027-01-17T22:00', 8)], { ...rules, depart: '2027-01-15', ret: '2027-01-17' })!;
    expect(p.nightsAboard).toBe(1);
    expect(bestPair([r('2027-01-15T22:00', '2027-01-16T06:00', 10)], [r('2027-01-17T18:00', '2027-01-17T22:00', 8)], { ...rules, depart: '2027-01-15', ret: '2027-01-17', overnight: false })).toBeNull();
  });
});

describe('ferries', () => {
  const spot = (h: HomeBase) => ({ lat: h.lat, lon: h.lon, land: 'eurasia' });
  it('Florence to Tunis is a day at sea, not an hour and a half', () => {
    expect(bestCrossing(spot(FLORENCE), { lat: 36.8065, lon: 10.1815, land: 'africa' })!.hours).toBeGreaterThan(20);
    expect(find('tunis', { origins: [FLORENCE], modes: only('train', 'ferry') }).trips).toHaveLength(0);
  });
  it('Florence to Palermo counts the whole way down to the ship', () => {
    const o = [...find('palermo', { origins: [FLORENCE], modes: only('train', 'ferry'), maxLegHours: 24, minHoursThere: 0 }).trips][0].best;
    expect(o.outMin / 60).toBeGreaterThan(8);
    expect(o.legs!.some((l) => /Messina|Palermo/.test(l.note))).toBe(true);
  });
  it('islands in one group are not joined by road', () => {
    expect(find('rhodes', { origins: [{ label: 'Mykonos', lat: 37.4467, lon: 25.3289, cc: 'GR', airports: [] }], modes: only('train', 'bus', 'drive'), minHoursThere: 0, maxLegHours: 30 }).trips).toHaveLength(0);
  });
  it('flying to an island by way of a port includes the ferry, and needs ferries allowed', () => {
    const o = find('hvar', { modes: only('flight', 'ferry'), minHoursThere: 0 }).trips[0].best;
    expect(o.noFare).toBe(true);
    expect(o.note).toMatch(/ferry/);
    expect(find('hvar', { modes: only('flight'), minHoursThere: 0 }).trips).toHaveLength(0);
    expect(find('hvar', { modes: only('flight'), minHoursThere: 0 }, [fare({ toAirport: 'SPU', name: 'Split', country: 'Croatia', lat: 43.5, lon: 16.4 })]).trips).toHaveLength(0);
  });
});

describe('choosing', () => {
  it('a cheaper flight with a stop does not erase the direct one', () => {
    const t = find('bari', { modes: only('flight'), maxTransfers: 0 }, [fare(), fare({ priceUsd: 85, stops: 1 })]).trips[0];
    expect(t.best.price).toBe(100);
    expect(t.blocked!.some((b) => b.option.price === 85)).toBe(true);
  });
  it('a budget is checked against every way there, not just the favourite', () => {
    const all = find('dresden', { modes: only('train', 'bus', 'rideshare') }).trips[0];
    const least = Math.min(...all.options.map((o) => o.fit!.total));
    expect(find('dresden', { modes: only('train', 'bus', 'rideshare'), budgetTotal: least }).trips).toHaveLength(1);
  });
  it('sorting by price leads with the cheapest way', () => {
    const s = spec();
    const t = rechoose(find('dresden', { modes: only('train', 'bus', 'rideshare') }).trips[0], s, 'price');
    expect(travelCost(t.best)).toBe(Math.min(...t.options.map(travelCost)));
    expect(t.total).toBe(travelCost(t.best) + t.stayCost);
  });
  it('a guessed shared car cannot outrank a real coach fare', () => {
    const t = find('dresden', { modes: only('bus', 'rideshare') }).trips[0];
    applyGroundFare(t, flix({ priceUsd: 48 }), spec());
    expect(t.best.source).toBe('live');
  });
  it('a real fare that breaks the budget leaves the trip untouched', () => {
    const s = spec({ budgetTotal: 1000 });
    const t = find('dresden', { modes: only('bus') }).trips[0];
    const before = structuredClone(t);
    expect(applyGroundFare(t, flix({ priceUsd: 2000 }), s)).toBe(true); // the other coach lines still fit
    const u = structuredClone(before);
    expect(applyGroundFare(u, flix({ priceUsd: 2000 }), { ...s, budgetTotal: 1 })).toBe(false);
    expect(u).toEqual(before);
  });
  it('a checked bag costs money', () => {
    const a = find('bari', { modes: only('flight') }, [fare()]).trips[0];
    const b = find('bari', { modes: only('flight'), checkedBag: true }, [fare()]).trips[0];
    expect(b.total - a.total).toBe(70);
  });
});
