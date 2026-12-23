// Pick an outbound and a return ride together, so the trip they make is one you can really take.
export interface RideTimes { dep: string; arr: string; priceEur: number; transfers: number; durationMin: number }

/** Local "YYYY-MM-DDTHH:MM…" as a comparable number of hours. NaN if missing. */
export const wallHours = (iso?: string): number => (iso && iso.length >= 16 ? Date.parse(`${iso.slice(0, 16)}:00Z`) / 3_600_000 : NaN);

const clock = (iso: string) => Number(iso.slice(11, 13)) + Number(iso.slice(14, 16)) / 60;
/** On the road through the small hours, or setting off in them. */
export const isNight = (r: Pick<RideTimes, 'dep' | 'arr'>) => r.dep.slice(0, 10) !== r.arr.slice(0, 10) || clock(r.dep) < 5;
/** A bed you don't pay for: you set off in the evening and arrive in the morning. */
export const sleepsAboard = (dep: string, arr: string) => dep.slice(0, 10) < arr.slice(0, 10) && clock(arr) >= 4;

export interface PairRules {
  depart: string; ret: string; leaveAfter: string; backBy: string;
  overnight: boolean; minHoursThere: number; maxLegHours: number;
}

/** What an hour less at the destination is worth, EUR: stops a 1 am bus home winning by a few euros. */
const HOUR_VALUE = 1;

export function bestPair<T extends RideTimes>(out: T[], back: T[], q: PairRules): { out: T; back: T; hoursThere: number; nightsAboard: number } | null {
  const free = wallHours(`${q.depart}T${q.leaveAfter}`);
  const home = wallHours(`${q.ret}T${q.backBy}`);
  const ok = (r: T) => r.durationMin / 60 <= q.maxLegHours && (q.overnight || !isNight(r));
  const outs = out.filter((r) => ok(r) && wallHours(r.dep) >= free);
  const backs = back.filter((r) => ok(r) && wallHours(r.arr) <= home);
  let best: ReturnType<typeof bestPair<T>> = null;
  let bestCost = Infinity;
  for (const o of outs) for (const b of backs) {
    const there = wallHours(b.dep) - wallHours(o.arr);
    if (there <= 0 || there < q.minHoursThere) continue;
    const cost = o.priceEur + b.priceEur - there * HOUR_VALUE;
    if (cost < bestCost) {
      bestCost = cost;
      best = { out: o, back: b, hoursThere: Math.round(there), nightsAboard: Number(sleepsAboard(o.dep, o.arr)) + Number(sleepsAboard(b.dep, b.arr)) };
    }
  }
  return best;
}
