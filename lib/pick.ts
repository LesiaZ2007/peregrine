// Judge every way of doing a trip on its own (hours there, cost, limits), then choose the one to show.
// Light enough for the browser, so changing the sort re-chooses too.
import { costTotal, stayCosts } from './costs';
import { travelPrice } from './guess';
import { money } from './money';
import type { Destination, Mode, Option, OptionFit, SearchSpec, SortKey, Trip, TripWindow } from './types';

/** Everything you pay to travel: the fare (or the middle of a rough range) plus transfers, ferries and bags. */
export const travelCost = (o: Pick<Option, 'noFare' | 'price' | 'guessLow' | 'guessHigh' | 'extraEst'>) => travelPrice(o) + (o.extraEst ?? 0);

export function fitOption(o: Option, dest: Destination, w: TripWindow, spec: SearchSpec): OptionFit {
  // without a timetable this is the most you could have: leave the minute you're free, be home just in time
  const hoursThere = o.hoursThere ?? Math.round(w.spanHours - (o.outMin / 60) * 2);
  const costs = stayCosts(dest, Math.max(0, w.nights - (o.nightsAboard ?? 0)), Math.max(hoursThere, 4), spec);
  const stayCost = costTotal(costs);
  return { hoursThere, costs, stayCost, total: travelCost(o) + stayCost };
}

const MODE_WORD: Record<Mode, string> = { flight: 'air', train: 'train', bus: 'coach', ferry: 'ferry', rideshare: 'rideshare', drive: 'car' };

/** Why an option breaks your limits, or null if it doesn't. */
export function whyBlocked(o: Option, spec: SearchSpec, fit?: OptionFit): string | null {
  const h = o.outMin / 60 - spec.maxLegHours;
  if (h > 0) return `${Math.ceil(h * 2) / 2} h over your journey limit`;
  if (o.transfers > spec.maxTransfers) return `${o.transfers} changes (you allow ${spec.maxTransfers})`;
  if (!spec.overnight && o.overnight) return 'travels overnight';
  const price = travelCost(o);
  if (spec.budgetTransport != null && price > spec.budgetTransport) return `${money(price - spec.budgetTransport, spec.currency)} over your travel budget`;
  // per-mode limits ("no more than 4 h on a coach"), checked leg by leg where legs are known
  const lim = spec.modeMaxHours ?? {};
  const parts: { mode: Mode; min: number }[] = o.legs?.length
    ? o.legs.filter((l) => l.min != null).map((l) => ({ mode: l.mode, min: l.min! }))
    : [{ mode: o.mode, min: o.outMin }];
  for (const p of parts) {
    const max = lim[p.mode];
    if (max != null && max > 0 && p.min / 60 > max) return `${Math.round((p.min / 60) * 2) / 2} h by ${MODE_WORD[p.mode]} (your limit is ${max} h)`;
  }
  if (!fit) return null;
  if (fit.hoursThere < spec.minHoursThere) return `${Math.max(0, fit.hoursThere)} h there (you want ${spec.minHoursThere})`;
  if (spec.budgetTotal != null && fit.total > spec.budgetTotal) return `${money(fit.total - spec.budgetTotal, spec.currency)} over your all-in budget`;
  return null;
}

/** How far a price without a real fare behind it may be off, as money. */
function doubt(o: Option): number {
  const p = travelPrice(o);
  if (o.noFare) return 12 + p * 0.12;
  if (o.source === 'live') return o.timesUnchecked ? 6 : 0;
  if (o.mode === 'drive') return 0;
  return o.mode === 'rideshare' ? 5 + p * 0.3 : 3 + p * 0.2;
}

/** Cost of an option for picking "the best": money plus what time and hassle are worth to you. */
export function effort(o: Option, spec: SearchSpec, spanHours?: number): number {
  const w = spec.weights;
  const perHour = 3 + 18 * (w.time / Math.max(0.1, w.price + w.time));
  const travelH = (o.outMin / 60) * 2;
  // hours lost to waiting for a departure that suits the timetable, not you
  const idle = o.hoursThere != null && spanHours != null ? Math.max(0, spanHours - travelH - o.hoursThere) : 0;
  return travelCost(o) + travelH * perHour + idle * perHour * 0.15 + o.transfers * 4 * (0.5 + w.comfort) + doubt(o);
}

/** Lower is better: how an option scores under the chosen sort. */
export function optionCost(o: Option, spec: SearchSpec, sort: SortKey, spanHours: number): number {
  const fit = o.fit!;
  switch (sort) {
    case 'price': return travelCost(o);
    case 'total': return fit.total;
    case 'time': return o.outMin;
    case 'hoursThere': return -fit.hoursThere;
    default: return effort(o, spec, spanHours) + fit.stayCost;
  }
}

/** Best first. Once a real coach fare is known, a guessed coach or shared-car price can't outrank it. */
export function rankOptions(options: Option[], spec: SearchSpec, sort: SortKey, spanHours: number): Option[] {
  const realRoad = options.some((o) => o.mode === 'bus' && o.source === 'live');
  const second = (o: Option) => Number(realRoad && o.source === 'estimate' && (o.mode === 'bus' || o.mode === 'rideshare'));
  return [...options].sort((a, b) =>
    second(a) - second(b) || optionCost(a, spec, sort, spanHours) - optionCost(b, spec, sort, spanHours) || travelCost(a) - travelCost(b));
}

/** The figures a trip shows, taken from one of its options. */
export function headline(o: Option) {
  return { best: o, hoursThere: o.fit!.hoursThere, costs: o.fit!.costs, stayCost: o.fit!.stayCost, total: o.fit!.total };
}

/** Re-choose which way a trip leads with, for a new sort. Trips saved before options carried figures stay as they are. */
export function rechoose(t: Trip, spec: SearchSpec, sort: SortKey): Trip {
  if (!t.options.length || t.options.some((o) => !o.fit)) return t;
  const options = rankOptions(t.options, spec, sort, t.window.spanHours);
  return options[0] === t.best ? t : { ...t, options, ...headline(options[0]) };
}
