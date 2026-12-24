import { describe, expect, it } from 'vitest';
import { flightHint } from '@/lib/airlines';
import { costTotal, stayCosts } from '@/lib/costs';
import { DEST_BY_ID } from '@/lib/catalog';
import { tripBrief } from '@/lib/brief';
import { travelPrice } from '@/lib/guess';
import { starsRows } from '@/lib/exporter';
import { migrateStored } from '@/lib/migrate';
import { travelCost } from '@/lib/pick';
import { applyGroundFare, relaxSpec, runSearch } from '@/lib/search';
import { DEFAULT_SPEC, DEFAULT_WHEN } from '@/lib/spec';
import type { HomeBase, Option, SearchSpec, Trip } from '@/lib/types';

const TODAY = '2026-11-03';
const MADRID: HomeBase = { label: 'Madrid', lat: 40.4168, lon: -3.7038, cc: 'ES', airports: ['MAD'] };
const spec = (over: Partial<SearchSpec> = {}): SearchSpec => ({ ...DEFAULT_SPEC, origins: [MADRID], live: false, ...over });
const lisbon = DEST_BY_ID.get('lisbon')!;

describe('stay costs', () => {
  const base = { stayStyle: 'hostel' as const, foodStyle: 'cheap' as const, includeSights: true, travellers: 1 };

  it('splits into beds, food, getting around and sights', () => {
    const c = stayCosts(lisbon, 2, 50, base);
    expect(c.nights).toBe(2);
    expect(c.days).toBe(2);
    expect(c.beds).toBeGreaterThan(0);
    expect(c.food).toBeGreaterThan(0);
    expect(c.local).toBeGreaterThan(0);
    expect(c.sights).toBeGreaterThan(0);
    expect(costTotal(c)).toBe(c.beds + c.food + c.local + c.sights);
  });

  it('responds to where you sleep, how you eat and sights', () => {
    const hostel = stayCosts(lisbon, 2, 50, base);
    expect(stayCosts(lisbon, 2, 50, { ...base, stayStyle: 'free' }).beds).toBe(0);
    expect(stayCosts(lisbon, 2, 50, { ...base, stayStyle: 'mid' }).beds).toBeGreaterThan(hostel.beds);
    expect(stayCosts(lisbon, 2, 50, { ...base, foodStyle: 'self' }).food).toBeLessThan(hostel.food);
    expect(stayCosts(lisbon, 2, 50, { ...base, foodStyle: 'restaurants' }).food).toBeGreaterThan(hostel.food);
    expect(stayCosts(lisbon, 2, 50, { ...base, includeSights: false }).sights).toBe(0);
  });

  it('shares hotel rooms between two travellers', () => {
    const one = stayCosts(lisbon, 2, 50, { ...base, stayStyle: 'mid' });
    const two = stayCosts(lisbon, 2, 50, { ...base, stayStyle: 'mid', travellers: 2 });
    expect(two.beds).toBeLessThan(one.beds);
  });

  it('search results carry the breakdown and it adds up', () => {
    const r = runSearch(spec(), { today: TODAY });
    for (const t of r.trips.slice(0, 10)) {
      expect(t.stayCost).toBe(costTotal(t.costs));
      expect(t.total).toBe(travelCost(t.best) + t.stayCost);
    }
  });
});

describe('flight guidance', () => {
  const h = { km: 500, fromCc: 'ES', toCc: 'PT', fromAir: 'MAD', toAir: 'LIS', fromName: 'Madrid', toName: 'Lisbon', fromLat: 40.4, fromLon: -3.7, toLat: 38.7, toLon: -9.1, depart: '2026-11-13', ret: '2026-11-15' };
  const real = (price: number): Option => ({ mode: 'flight', outMin: 200, transfers: 0, price, priceHigh: price, source: 'live', overnight: false, carrier: 'Ryanair FR1', links: [] });

  it('names other airlines and links, with no price in the hint', () => {
    const hint = flightHint(h, real(300))!;
    expect(hint.airlines.length).toBeGreaterThan(0);
    expect(hint.airlines.some((a) => a.startsWith('Ryanair'))).toBe(false);
    expect(hint.links.length).toBeGreaterThan(0);
    expect(Object.keys(hint).sort()).toEqual(['airlines', 'high', 'links', 'low', 'noRealFare']);
    expect(hint.low).toBeLessThan(hint.high);
  });

  it('still guides when there is no real fare, and stays quiet for short hops', () => {
    expect(flightHint(h, undefined)!.noRealFare).toBe(true);
    expect(flightHint({ ...h, km: 100 }, undefined)).toBeNull();
  });
});

describe('multi-mode journeys', () => {
  it('a ferry trip names the way to the port', () => {
    const r = runSearch(spec({ scope: 'places', places: ['palma'], when: { ...DEFAULT_WHEN, weekendsAhead: 1 }, maxLegHours: 14 }), { today: TODAY });
    const ferry = r.trips[0]?.options.find((o) => o.mode === 'ferry');
    expect(ferry?.legs?.map((l) => l.mode)).toEqual(['train', 'ferry']);
  });

  it('a flight to an airport far from town adds the transfer leg and its cost', () => {
    const fare = {
      from: 'MAD', depart: '2026-11-06', ret: '2026-11-08', toAirport: 'LIS', name: 'Lisbon', country: 'Portugal', lat: 38.77, lon: -9.13,
      priceUsd: 40, stops: 0, carrier: 'Ryanair', link: 'x', source: 'Ryanair' as const,
    };
    const r = runSearch(spec({ scope: 'places', places: ['evora'], when: { ...DEFAULT_WHEN, weekendsAhead: 1 }, maxLegHours: 12 }), { today: TODAY, flights: [fare] });
    const f = r.trips[0]?.options.find((o) => o.mode === 'flight');
    expect(f?.legs?.map((l) => l.mode)).toEqual(['flight', 'train']);
    expect(f?.extraEst).toBeGreaterThan(0);
  });
});

describe('fly + ferry and leg prices', () => {
  const one = { ...DEFAULT_WHEN, weekendsAhead: 1 };
  it('reaches an island by flying to the mainland and taking the ferry, with both prices', () => {
    const fare = {
      from: 'MAD', depart: '2026-11-06', ret: '2026-11-08', toAirport: 'SPU', name: 'Split', country: 'Croatia', lat: 43.54, lon: 16.3,
      priceUsd: 60, stops: 0, carrier: 'Ryanair', link: 'x', source: 'Ryanair' as const,
    };
    const r = runSearch(spec({ scope: 'places', places: ['hvar'], when: one, maxLegHours: 14, minHoursThere: 0 }), { today: TODAY, flights: [fare] });
    const ff = [...r.trips, ...r.near][0]?.options.find((o) => o.legs?.some((l) => l.mode === 'flight') && o.legs?.some((l) => l.mode === 'ferry'));
    expect(ff).toBeTruthy();
    const flightLeg = ff!.legs!.find((l) => l.mode === 'flight')!;
    const ferryLeg = ff!.legs!.find((l) => l.mode === 'ferry')!;
    expect(flightLeg.source).toBe('live');
    expect(ferryLeg.source).toBe('estimate');
    expect(ferryLeg.price).toBeGreaterThan(0);
    expect(ff!.price + (ff!.extraEst ?? 0)).toBeGreaterThan(60);
  });

  it('every multi-mode option prices each leg, and the legs add up to the total', () => {
    const r = runSearch(spec({ scope: 'places', places: ['palma', 'hvar', 'palermo'], when: one, maxLegHours: 20, minHoursThere: 0 }), { today: TODAY });
    const multi = [...r.trips, ...r.near].flatMap((t) => t.options).filter((o) => o.legs);
    expect(multi.length).toBeGreaterThan(0);
    for (const o of multi) {
      const sum = o.legs!.reduce((s, l) => s + (l.price ?? 0), 0);
      expect(o.legs!.every((l) => l.price != null)).toBe(true);
      expect(Math.abs(sum - (o.price + (o.extraEst ?? 0)))).toBeLessThanOrEqual(3);
    }
  });
});

describe('per-mode limits and other ways', () => {
  it('keeps coaches under your coach limit and says why the rest are out', () => {
    const r = runSearch(spec({ modeMaxHours: { bus: 3 }, when: { ...DEFAULT_WHEN, weekendsAhead: 1 } }), { today: TODAY });
    for (const t of r.trips) for (const o of t.options) if (o.mode === 'bus' && !o.legs) expect(o.outMin / 60).toBeLessThanOrEqual(3);
    const why = r.trips.flatMap((t) => t.blocked ?? []).find((b) => b.option.mode === 'bus');
    expect(why?.why).toMatch(/by coach \(your limit is 3 h\)/);
  });

  it('checks the coach leg of a flight + coach trip on its own', () => {
    const fare = { from: 'MAD', depart: '2026-11-06', ret: '2026-11-08', toAirport: 'LIS', name: 'Lisbon', country: 'Portugal', lat: 38.77, lon: -9.13, priceUsd: 40, stops: 0, carrier: 'Ryanair', link: 'x', source: 'Ryanair' as const };
    const base = spec({ scope: 'places', places: ['evora'], when: { ...DEFAULT_WHEN, weekendsAhead: 1 }, maxLegHours: 12 });
    const ok = runSearch({ ...base, modeMaxHours: { train: 3, bus: 3 } }, { today: TODAY, flights: [fare] });
    expect(ok.trips[0]?.options.some((o) => o.mode === 'flight')).toBe(true);
    const tight = runSearch({ ...base, modeMaxHours: { train: 0.5, bus: 0.5 } }, { today: TODAY, flights: [fare] });
    const t = tight.trips[0] ?? tight.near[0];
    expect(t?.options.some((o) => o.mode === 'flight') ?? false).toBe(false);
  });
});

describe('coach operators and price confidence', () => {
  const VIENNA: HomeBase = { label: 'Vienna', lat: 48.2082, lon: 16.3738, cc: 'AT', airports: ['VIE'] };
  const one = { ...DEFAULT_WHEN, weekendsAhead: 1 };

  it('keeps a cheaper "other coach lines" option when FlixBus is pricey', () => {
    const r = runSearch(spec({ origins: [VIENNA], scope: 'places', places: ['prague'], when: one }), { today: TODAY });
    const t = r.trips[0];
    const est = t.options.find((o) => o.mode === 'bus')!;
    expect(est.links.some((l) => l.label === 'RegioJet')).toBe(true);
    applyGroundFare(t, { mode: 'bus', priceUsd: est.price * 2.5, outMin: 260, transfers: 0, carrier: 'FlixBus', link: 'x', overnight: false }, spec({ origins: [VIENNA] }));
    const buses = t.options.filter((o) => o.mode === 'bus');
    expect(buses.map((o) => o.source).sort()).toEqual(['estimate', 'live']);
    expect(buses.find((o) => o.source === 'estimate')!.note).toMatch(/often cheaper than FlixBus/);
  });

  it('just swaps in FlixBus when it is the cheap one', () => {
    const r = runSearch(spec({ origins: [VIENNA], scope: 'places', places: ['prague'], when: one }), { today: TODAY });
    const t = r.trips[0];
    applyGroundFare(t, { mode: 'bus', priceUsd: 5, outMin: 260, transfers: 0, carrier: 'FlixBus', link: 'x', overnight: false }, spec({ origins: [VIENNA] }));
    expect(t.options.filter((o) => o.mode === 'bus')).toHaveLength(1);
  });

  it('shows a pricey live fare as it is, with no guessed "other airlines" row', () => {
    const pricey = { from: 'MAD', depart: '2026-11-06', ret: '2026-11-08', toAirport: 'LIS', name: 'Lisbon', country: 'Portugal', lat: 38.77, lon: -9.13, priceUsd: 220, stops: 0, carrier: 'Ryanair FR1', link: 'x', source: 'Ryanair' as const };
    const r = runSearch(spec({ scope: 'places', places: ['lisbon'], when: one, modes: { train: false, bus: false, rideshare: false, ferry: false, drive: false, flight: true } }), { today: TODAY, flights: [pricey] });
    const flights = r.trips[0].options.filter((o) => o.mode === 'flight');
    expect(flights.map((o) => o.source)).toEqual(['live']);
    expect(flights[0].price).toBe(220);
  });

  it('rates how sure each price is', () => {
    const fare = { from: 'MAD', depart: '2026-11-06', ret: '2026-11-08', toAirport: 'LIS', name: 'Lisbon', country: 'Portugal', lat: 38.77, lon: -9.13, priceUsd: 40, stops: 0, carrier: 'Ryanair', link: 'x', source: 'Ryanair' as const,
      outDep: '2026-11-06T18:10', outArr: '2026-11-06T18:40', inDep: '2026-11-08T19:00', inArr: '2026-11-08T21:20' };
    const live = runSearch(spec({ scope: 'places', places: ['lisbon'], when: one }), { today: TODAY, flights: [fare] });
    expect(live.trips[0].options.find((o) => o.mode === 'flight')!.sure?.level).toBe(5);
    const guess = runSearch(spec({ scope: 'places', places: ['lisbon'], when: one }), { today: TODAY });
    expect(guess.trips[0].options.find((o) => o.mode === 'flight')!.sure?.level).toBe(1);
    for (const o of guess.trips[0].options) expect(o.sure?.level).toBeGreaterThanOrEqual(1);
  });
});

describe('hidden places', () => {
  it('stay visible as greyed entries, flagged hidden', () => {
    const r = runSearch(spec({ exclude: ['toledo'], when: { ...DEFAULT_WHEN, weekendsAhead: 1 } }), { today: TODAY });
    expect(r.trips.some((t) => t.dest.id === 'toledo')).toBe(false);
    const h = r.near.find((t) => t.dest.id === 'toledo');
    expect(h?.flags).toContain('hidden');
    expect(h?.nearMiss?.[0]).toBe('hidden by you');
  });
});

describe('countries you have been to', () => {
  it('can leave them out of results', () => {
    const all = runSearch(spec(), { today: TODAY });
    expect(all.trips.some((t) => t.dest.cc === 'PT')).toBe(true);
    const r = runSearch(spec({ beenCountries: ['PT', 'MA'], skipBeenCountries: true }), { today: TODAY });
    expect(r.trips.some((t) => t.dest.cc === 'PT' || t.dest.cc === 'MA')).toBe(false);
    const kept = runSearch(spec({ beenCountries: ['PT'], skipBeenCountries: false }), { today: TODAY });
    expect(kept.trips.some((t) => t.dest.cc === 'PT')).toBe(true);
  });
});

describe('near misses', () => {
  it('relaxes limits a little', () => {
    const s = relaxSpec(spec({ budgetTotal: 100, maxLegHours: 5 }));
    expect(s.budgetTotal).toBeCloseTo(130);
    expect(s.maxLegHours).toBe(7);
  });

  it('lists places just over budget with the reason, never ones that already fit', () => {
    const s = spec({ budgetTotal: 120, when: { ...DEFAULT_WHEN, weekendsAhead: 2 } });
    const r = runSearch(s, { today: TODAY });
    expect(r.near.length).toBeGreaterThan(0);
    const fit = new Set(r.trips.map((t) => t.dest.id));
    for (const t of r.near) {
      expect(fit.has(t.dest.id)).toBe(false);
      expect(t.nearMiss?.length).toBeGreaterThan(0);
    }
    expect(r.near.some((t) => t.nearMiss!.some((x) => x.includes('over your all-in budget')))).toBe(true);
  });

  it('explains a journey that is slightly too long', () => {
    const r = runSearch(spec({ maxLegHours: 3, when: { ...DEFAULT_WHEN, weekendsAhead: 1 } }), { today: TODAY });
    expect(r.near.some((t) => t.nearMiss!.some((x) => x.includes('journey limit')))).toBe(true);
  });
});

describe('fares and dates', () => {
  const fare = (ret: string, priceUsd: number) => ({ from: 'MAD', depart: '2026-11-20', ret, toAirport: 'LIS', name: 'Lisbon', country: 'Portugal', lat: 38.77, lon: -9.13, priceUsd, stops: 0, carrier: 'Ryanair FR1', link: 'x', source: 'Ryanair' as const });
  it('keeps each return date with its own fare', () => {
    const only = { train: false, bus: false, rideshare: false, ferry: false, drive: false, flight: true };
    const r = runSearch(spec({ scope: 'places', places: ['lisbon'], modes: only, maxLegHours: 40, when: { ...DEFAULT_WHEN, kind: 'window', from: '2026-11-20', to: '2026-11-23', nightsMin: 2, nightsMax: 3 } }), { today: TODAY, flights: [fare('2026-11-22', 40), fare('2026-11-23', 90)] });
    const priceFor = (ret: string) => r.trips[0].alts.find((a) => a.window.ret === ret)?.ways?.find((w) => w.chain[0] === 'flight')?.price;
    expect(priceFor('2026-11-22')).toBe(40);
    expect(priceFor('2026-11-23')).toBe(90);
  });
});

describe('flight guesses are only ever labeled guesses', () => {
  const noFareTrip = () => {
    const r = runSearch(spec({ scope: 'places', places: ['lisbon'], when: { ...DEFAULT_WHEN, kind: 'exact', depart: '2026-11-20', ret: '2026-11-22' }, maxLegHours: 40 }), { today: TODAY });
    return JSON.parse(JSON.stringify(r.trips[0])) as Trip;
  };
  // the shape saved before flights stopped being guessed: a priced, "estimated" flight
  const oldStar = (t: Trip, onlyFlight: boolean): Trip => {
    const f = t.options.find((o) => o.mode === 'flight')!;
    const old: Option = { ...f, noFare: undefined, guessLow: undefined, guessHigh: undefined, price: 60, priceHigh: 100, source: 'estimate', carrier: 'Budget airlines (estimate)' };
    return { ...t, options: onlyFlight ? [old] : [old, ...t.options.filter((o) => o.mode !== 'flight')], best: old, total: 60 + t.stayCost } as Trip;
  };

  it('chat context marks a no-live-fare flight as a rough estimate, never as live', () => {
    const t = noFareTrip();
    const text = tripBrief(t, 'USD');
    expect(t.flightHint?.noRealFare).toBe(true);
    expect(text).toContain('rough estimate, no live fare');
    const flightPart = text.split('; ').filter((x) => x.startsWith('flight')).join(' ');
    expect(flightPart).toContain('≈');
    expect(flightPart.replace(/no live fare/g, '')).not.toMatch(/\blive\b/);
  });

  it('old saved trips turn their estimated flight into a labeled rough range on load', () => {
    const t = noFareTrip();
    const out = migrateStored('pg:saved', [{ key: 'k', savedAt: 'x', trip: oldStar(t, false), currency: 'USD' }]) as { trip: Trip }[];
    const m = out[0].trip;
    const f = m.options.find((o) => o.mode === 'flight')!;
    expect(f.noFare).toBe(true);
    expect(f.price).toBe(0);
    expect(f.guessLow).toBeGreaterThan(0);
    expect(f.guessHigh).toBeGreaterThan(f.guessLow!);
    expect(f.carrier).toBe('No live fare');
    expect(m.total).toBe(travelPrice(m.best) + (m.best.extraEst ?? 0) + m.stayCost);
    expect(m.flightHint).not.toHaveProperty('cheaperLikely');
    const plan = migrateStored('pg:plan', [{ depart: 'a', ret: 'b', tripKey: 'x', status: 'trip', checked: { price: 40, total: 90, mode: 'flight', source: 'estimate', at: 'z' } }]) as { checked: unknown }[];
    expect(plan[0].checked).toBeNull();
  });

  it('keeps a starred trip whose only way was an estimated flight, as a rough estimate in CSV and chat', () => {
    const t = noFareTrip();
    const trip = oldStar(t, true);
    const saved = migrateStored('pg:saved', [{ key: 'k', savedAt: '2026-11-01T00:00:00Z', trip, currency: 'USD' }]) as { key: string; savedAt: string; trip: Trip; currency: 'USD' }[];
    expect(saved).toHaveLength(1);
    const m = saved[0].trip;
    expect(m.best.noFare).toBe(true);
    expect(m.total).toBe(travelPrice(m.best) + m.stayCost);
    // the compare list keeps it too
    expect(migrateStored('pg:compare', [trip])).toHaveLength(1);
    const [, row] = starsRows(saved, 'USD');
    expect(row).toContain('rough estimate');
    expect(String(row[5])).toMatch(/^≈/);
    expect(String(row[8])).toMatch(/^≈/);
    expect(tripBrief(m, 'USD')).toContain('rough estimate');
  });

  it('a live-priced trip outranks a guessed one at the same cost', () => {
    const live = { from: 'MAD', depart: '2026-11-20', ret: '2026-11-22', toAirport: 'LIS', name: 'Lisbon', country: 'Portugal', lat: 38.77, lon: -9.13, stops: 0, carrier: 'Ryanair FR1', link: 'x', source: 'Ryanair' as const };
    const only = { train: false, bus: false, rideshare: false, ferry: false, drive: false, flight: true };
    const base = spec({ scope: 'places', places: ['lisbon'], modes: only, maxLegHours: 40, when: { ...DEFAULT_WHEN, kind: 'exact', depart: '2026-11-20', ret: '2026-11-22' } });
    const guessed = runSearch(base, { today: TODAY }).trips[0];
    const mid = travelPrice(guessed.best);
    const priced = runSearch(base, { today: TODAY, flights: [{ ...live, priceUsd: mid }] }).trips[0];
    expect(priced.best.noFare).toBeFalsy();
    expect(priced.score).toBeGreaterThanOrEqual(guessed.score);
  });
});
