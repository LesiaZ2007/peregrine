// Older saved data (stars, compare list, plan slots) can hold flight prices that were estimates.
// Flights are only ever real fares now, so those options lose their price when the data is loaded.
import { travelPrice, typicalLowFare } from './guess';
import type { Option, Trip } from './types';

type LooseOption = Option & { alsoLive?: boolean };

/** A flight option from before flights stopped being estimated. */
function isOldFlightGuess(o: LooseOption): boolean {
  if (o.mode !== 'flight' || o.noFare) return false;
  return o.source === 'estimate' || o.alsoLive === true || (o.legs ?? []).some((l) => l.mode === 'flight' && l.source === 'estimate');
}

/** Old estimated flights become labeled rough ranges (no real price), sized from the trip's distance. */
function stripGuess(o: LooseOption, km: number): Option {
  const { alsoLive: _gone, legs: _legs, extraEst: _extra, sure: _sure, ...rest } = o;
  void _gone; void _legs; void _extra; void _sure;
  const { low, high } = typicalLowFare(km);
  return {
    ...rest,
    price: 0, priceHigh: 0, noFare: true, guessLow: low, guessHigh: high, source: 'estimate', carrier: 'No live fare',
    note: 'No live fare for these dates. Rough range from typical fares for the distance: check the links for the real price.',
    sure: { level: 1, why: 'rough estimate from typical fares for the distance; no live fare for these dates' },
  };
}

const cost = (o: Option) => travelPrice(o) + (o.extraEst ?? 0) + (o.noFare ? 12 + travelPrice(o) * 0.12 : 0);

/** Returns the trip with old estimated flight prices turned into labeled rough ranges and totals redone. */
export function migrateTrip(trip: Trip): Trip {
  const t = trip as Trip & { flightHint?: (Trip['flightHint'] & { low?: number; high?: number; cheaperLikely?: boolean }) | null };
  if (t.flightHint) {
    const { cheaperLikely: _c, ...hint } = t.flightHint;
    void _c;
    const typical = typicalLowFare(t.distanceKm);
    t.flightHint = { ...hint, low: hint.low ?? typical.low, high: hint.high ?? typical.high } as Trip['flightHint'];
  }
  const all = [...(t.options ?? []), ...(t.blocked ?? []).map((b) => b.option)] as LooseOption[];
  if (!all.some(isOldFlightGuess)) return t;

  const fix = (o: LooseOption) => (isOldFlightGuess(o) ? stripGuess(o, t.distanceKm) : o);
  // "other airlines" rows were pure guesses beside a live fare: drop them
  const options = (t.options as LooseOption[]).filter((o) => !o.alsoLive).map(fix);
  const blocked = (t.blocked ?? []).filter((b) => !(b.option as LooseOption).alsoLive).map((b) => ({ ...b, option: fix(b.option) }));
  options.sort((a, b) => cost(a) - cost(b));
  const best = options[0];
  const alts = (t.alts ?? [])
    .filter((a) => !(a.mode === 'flight' && a.source === 'estimate'))
    .map((a) => ({ ...a, ways: a.ways?.filter((w) => !(w.chain.includes('flight') && w.source === 'estimate')) }));
  return { ...t, options, blocked, best, alts, total: Math.round(travelPrice(best) + (best.extraEst ?? 0) + t.stayCost) };
}

/** Run when stored data is read, keyed by storage key. Unknown shapes pass through untouched. */
export function migrateStored(key: string, val: unknown): unknown {
  try {
    if (key === 'pg:compare' && Array.isArray(val)) return val.map((t) => migrateTrip(t as Trip));
    if (key === 'pg:saved' && Array.isArray(val)) {
      return val.map((s: { trip?: Trip }) => (s?.trip ? { ...s, trip: migrateTrip(s.trip) } : s));
    }
    if (key === 'pg:plan' && Array.isArray(val)) {
      return val.map((p: { checked?: { mode?: string; source?: string } | null }) =>
        p?.checked && p.checked.mode === 'flight' && p.checked.source === 'estimate' ? { ...p, checked: null } : p);
    }
  } catch { /* keep what was stored */ }
  return val;
}
