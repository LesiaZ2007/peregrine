// Rough flight estimates. A flight with no live fare carries a distance-based range, always shown
// as a labeled guess ("≈ $80–140, rough estimate"), never as a real fare.
import type { Option, Trip } from './types';

/** Typical cheap round-trip fare range on a distance, USD, for a fare booked a few weeks out. */
export function typicalLowFare(km: number): { low: number; high: number } {
  const oneWayLow = km < 3000 ? 14 + 0.028 * km : 40 + 0.045 * km;
  const oneWayHigh = km < 3000 ? 35 + 0.07 * km : 90 + 0.085 * km;
  return { low: Math.round(oneWayLow * 2), high: Math.round(oneWayHigh * 2) };
}

/** The range for an option without a live fare, or null. */
export function guessRange(o: Pick<Option, 'noFare' | 'guessLow' | 'guessHigh'>): [number, number] | null {
  return o.noFare && o.guessLow != null && o.guessHigh != null ? [o.guessLow, o.guessHigh] : null;
}

/** Travel price to add up and sort by: the real price, or the midpoint of a rough range. */
export function travelPrice(o: Pick<Option, 'noFare' | 'price' | 'guessLow' | 'guessHigh'>): number {
  const r = guessRange(o);
  return r ? Math.round((r[0] + r[1]) / 2) : o.noFare ? 0 : o.price;
}

/** True when a trip's headline price is a rough estimate rather than a real fare. */
export const isGuess = (t: Pick<Trip, 'best'>): boolean => !!t.best.noFare;
