// Older saved data (stars, compare list, plan slots) can hold flight prices that were estimates.
// Flights are only ever real fares now, so those options lose their price when the data is loaded.
import type { Option, Trip } from './types';

type LooseOption = Option & { alsoLive?: boolean };

/** A flight option from before flights stopped being estimated. */
function isOldFlightGuess(o: LooseOption): boolean {
  if (o.mode !== 'flight' || o.noFare) return false;
  return o.source === 'estimate' || o.alsoLive === true || (o.legs ?? []).some((l) => l.mode === 'flight' && l.source === 'estimate');
}

function stripGuess(o: LooseOption): Option {
  const { alsoLive: _gone, legs: _legs, extraEst: _extra, sure: _sure, ...rest } = o;
  void _gone; void _legs; void _extra; void _sure;
  return {
    ...rest,
    price: 0, priceHigh: 0, noFare: true, source: 'estimate', carrier: 'No live fare',
    note: 'No live fare for these dates. Check the links for prices.',
    sure: { level: 1, why: 'no live fare for these dates, so no price is shown' },
  };
}

/** Returns the trip with guessed flight prices removed and totals redone, or null if nothing priced is left. */
export function migrateTrip(trip: Trip, keepPriceless = false): Trip | null {
  const t = trip as Trip & { flightHint?: (Trip['flightHint'] & { low?: number; high?: number; cheaperLikely?: boolean }) | null };
  if (t.flightHint) {
    const { low: _l, high: _h, cheaperLikely: _c, ...hint } = t.flightHint;
    void _l; void _h; void _c;
    t.flightHint = hint as Trip['flightHint'];
  }
  const all = [...(t.options ?? []), ...(t.blocked ?? []).map((b) => b.option)] as LooseOption[];
  if (!all.some(isOldFlightGuess)) return t;

  // "other airlines" rows were pure guesses beside a live fare: drop them
  const options = (t.options as LooseOption[]).filter((o) => !o.alsoLive).map((o) => (isOldFlightGuess(o) ? stripGuess(o) : o));
  const priced = options.filter((o) => !o.noFare);
  if (!priced.length && !keepPriceless) return null;
  const blocked = (t.blocked ?? []).filter((b) => !(b.option as LooseOption).alsoLive).map((b) => (isOldFlightGuess(b.option) ? { ...b, option: stripGuess(b.option) } : b));
  if (!priced.length) {
    // a saved star must not vanish: keep it, honestly marked as having no live fare
    const only = options[0];
    return { ...t, options, blocked: (t.blocked ?? []).filter((b) => !(b.option as LooseOption).alsoLive).map((b) => (isOldFlightGuess(b.option) ? { ...b, option: stripGuess(b.option) } : b)), best: only, alts: [], total: Math.round(t.stayCost) };
  }
  const wasBest = t.best && isOldFlightGuess(t.best as LooseOption);
  const best = wasBest ? priced.reduce((m, o) => (o.price + (o.extraEst ?? 0) < m.price + (m.extraEst ?? 0) ? o : m)) : (priced.find((o) => o.mode === t.best.mode && o.carrier === t.best.carrier) ?? t.best);
  // flights first by price like a fresh search: priceless ones last
  options.sort((a, b) => Number(!!a.noFare) - Number(!!b.noFare) || (a === best ? -1 : b === best ? 1 : 0));
  const alts = (t.alts ?? [])
    .filter((a) => !(a.mode === 'flight' && a.source === 'estimate'))
    .map((a) => ({ ...a, ways: a.ways?.filter((w) => !(w.chain.includes('flight') && w.source === 'estimate')) }));
  return { ...t, options, blocked, best, alts, total: Math.round(best.price + (best.extraEst ?? 0) + t.stayCost) };
}

/** Run when stored data is read, keyed by storage key. Unknown shapes pass through untouched. */
export function migrateStored(key: string, val: unknown): unknown {
  try {
    if (key === 'pg:compare' && Array.isArray(val)) return val.map((t) => migrateTrip(t as Trip)).filter(Boolean);
    if (key === 'pg:saved' && Array.isArray(val)) {
      return val.flatMap((s: { trip?: Trip }) => {
        if (!s?.trip) return [s];
        const trip = migrateTrip(s.trip, true);
        return trip ? [{ ...s, trip }] : [s];
      });
    }
    if (key === 'pg:plan' && Array.isArray(val)) {
      return val.map((p: { checked?: { mode?: string; source?: string } | null }) =>
        p?.checked && p.checked.mode === 'flight' && p.checked.source === 'estimate' ? { ...p, checked: null } : p);
    }
  } catch { /* keep what was stored */ }
  return val;
}
