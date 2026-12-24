import { describe, expect, it } from 'vitest';
import { GET } from '@/app/api/shapes/route';
import { monthRanges } from '@/components/TripPage';
import { flatRoute, routeKm, shapeUrl, tripRoute } from '@/lib/route';
import { changedCount, DEFAULT_SPEC } from '@/lib/spec';
import type { Mode, SearchSpec, Trip } from '@/lib/types';
import { clockText, hourAt, planTimes, shortDates, tripClock } from '@/lib/weekend';

const trip = (mode: Mode, best: object = {}) => ({
  originLat: 43.77, originLon: 11.26, dest: { lat: 45.44, lon: 10.99 },
  window: { depart: '2027-01-08', ret: '2027-01-10' }, best: { mode, outMin: 120, ...best },
}) as unknown as Trip;
const spec = (when: object = {}) => ({ ...DEFAULT_SPEC, when: { ...DEFAULT_SPEC.when, leaveAfter: '16:00', backBy: '22:00', ...when } }) as SearchSpec;

describe('the line on the globe', () => {
  it('follows the real route and knows which stretch the vehicle travels', () => {
    const r = tripRoute(trip('train'), [
      { mode: 'local', coords: [[11.2, 43.8], [11.1, 43.9]] },
      { mode: 'train', coords: [[11.1, 43.9], [11, 44.5], [11, 45.4]] },
    ]);
    expect(r.real).toBe(true);
    expect(r.pts[0]).toEqual([11.26, 43.77]);
    expect(r.pts.at(-1)).toEqual([10.99, 45.44]);
    expect(r.pts.slice(r.main[0], r.main[1] + 1)).toEqual([[11.1, 43.9], [11, 44.5], [11, 45.4]]);
  });
  it('says so when it has no real route', () => {
    const r = tripRoute(trip('bus'), null);
    expect(r.real).toBe(false);
    expect(routeKm(r)).toBeGreaterThan(180);
    expect(routeKm(r)).toBeLessThan(195);
  });
  it('lifts only the flown part of a flight', () => {
    const r = tripRoute(trip('flight', { path: [[11.26, 43.77], [11.2, 43.8], [10.9, 45.4], [10.99, 45.44]] }));
    expect(r.main).toEqual([1, 49]);
    expect(Math.max(...r.lift)).toBeGreaterThan(0);
    expect([r.lift[0], r.lift.at(-1)]).toEqual([0, 0]);
    expect(shapeUrl(trip('flight'))).toBeNull();
  });
  it('lays flat from left to right', () => {
    const f = flatRoute(tripRoute(trip('bus'), null));
    expect(f[0][0]).toBeCloseTo(0);
    expect(f.at(-1)![0]).toBeCloseTo(1000);
    expect(f.at(-1)![1]).toBeCloseTo(0);
  });
});

describe('trip times', () => {
  it('uses the timetable when there is one', () => {
    const c = tripClock(trip('bus', { times: { outDep: '2027-01-08T15:50', outArr: '2027-01-08T18:50', inDep: '2027-01-10T17:45', inArr: '2027-01-10T20:55' } }), spec());
    expect(c.known).toBe(true);
    expect(c.at.map(clockText)).toEqual(['15:50', '18:50', '17:45', '20:55']);
    expect(hourAt(c.at, 0)).toBe(c.at[0]);
    expect(hourAt(c.at, 0.25)).toBe(c.at[1]);
    expect(hourAt(c.at, 1)).toBeCloseTo(c.at[3]);
  });
  it('works times out from the settings otherwise, always in order', () => {
    expect(tripClock(trip('bus'), spec())).toEqual({ at: [16, 18, 68, 70], known: false });
    const tight = tripClock({ ...trip('bus', { outMin: 600 }), window: { depart: '2027-01-08', ret: '2027-01-08' } } as Trip, spec()).at;
    expect([...tight].sort((a, b) => a - b)).toEqual(tight);
  });
  it('names each stop of the plan', () => {
    expect(planTimes('2027-01-08', '2027-01-10').map((x) => x.when)).toEqual(['Friday evening', 'Saturday morning', 'Saturday afternoon', 'Saturday evening', 'Sunday morning', 'Sunday afternoon']);
    expect(planTimes('2027-01-08', '2027-01-09')).toHaveLength(3);
    expect(planTimes('2027-01-08', '2027-01-08')[0]).toEqual({ stop: 1, when: 'Morning' });
  });
  it('writes dates and months briefly', () => {
    expect(shortDates('2027-01-08', '2027-01-10')).toBe('8 to 10 Jan');
    expect(shortDates('2027-01-30', '2027-02-01')).toBe('30 Jan to 1 Feb');
    expect(shortDates('2027-01-08', '2027-01-08')).toBe('8 Jan');
    expect(monthRanges([4, 5, 6, 9, 10])).toBe('April to June, September and October');
  });
});

it('counts changed settings', () => {
  expect(changedCount(DEFAULT_SPEC)).toBe(0);
  expect(changedCount({ ...DEFAULT_SPEC, currency: 'USD', when: { ...DEFAULT_SPEC.when, backBy: '03:33' } })).toBe(1);
});

it('refuses route requests that make no sense', async () => {
  const ask = async (q: string) => (await GET(new Request(`http://x/api/shapes?${q}`))).status;
  expect(await ask('mode=train&from=43.7,11.2')).toBe(400);
  expect(await ask('mode=train&from=99,11.2&to=41,12')).toBe(400);
  expect(await ask('mode=rocket&from=43.7,11.2&to=41,12')).toBe(400);
});
