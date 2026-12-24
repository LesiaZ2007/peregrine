// Server-side gathering of real fares from free sources.
import 'server-only';
import { airport } from './catalog';
import { cityId, flixLink, rides, type Ride } from './providers/flixbus';
import { roundTrips, ryanairLink } from './providers/ryanair';
import { explore, hasSerp } from './providers/serp';
import { bestPair, isNight, wallHours } from './pairs';
import type { LiveRequest } from './search';
import type { FlightFare, GroundFare } from './types';

export const EUR_PER_USD = 0.87;
const eurToUsd = (eur: number) => eur / EUR_PER_USD;

export interface LiveStats { calls: number; cached: number; errors: string[]; partial?: boolean }

/** Raised for work that never started because the search's time budget ran out. */
export class OutOfTime extends Error {}

async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>, until = Infinity): Promise<PromiseSettledResult<R>[]> {
  const out: PromiseSettledResult<R>[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const k = i++;
        if (Date.now() > until) { out[k] = { status: 'rejected', reason: new OutOfTime('out of time') }; continue; }
        try {
          out[k] = { status: 'fulfilled', value: await fn(items[k]) };
        } catch (e) {
          out[k] = { status: 'rejected', reason: e };
        }
      }
    }),
  );
  return out;
}

/**
 * Gather real fares. After `until` (epoch ms) no new lookups start and whatever has arrived is returned,
 * with stats.partial set.
 */
export async function gatherFlights(
  plan: { ryanair: LiveRequest[]; google: LiveRequest[] },
  until = Infinity,
): Promise<{ fares: FlightFare[]; stats: LiveStats }> {
  const stats: LiveStats = { calls: 0, cached: 0, errors: [] };
  const fares: FlightFare[] = [];

  const take = {
    ryanair: (r: LiveRequest, x: Awaited<ReturnType<typeof roundTrips>>) => {
      x.cached ? stats.cached++ : stats.calls++;
      for (const f of x.fares) {
        const a = airport(f.to);
        if (!a) continue;
        fares.push({
          from: f.from, depart: r.depart, ret: r.ret, toAirport: f.to, name: f.city, country: f.country,
          lat: a.lat, lon: a.lon, priceUsd: eurToUsd(f.priceEur), stops: 0, carrier: `Ryanair ${f.flights}`,
          link: ryanairLink(f), source: 'Ryanair', outDep: f.outDep, outArr: f.outArr, inDep: f.inDep, inArr: f.inArr,
        });
      }
    },
    google: (r: LiveRequest, x: Awaited<ReturnType<typeof explore>>) => {
      x.cached ? stats.cached++ : stats.calls++;
      for (const h of x.hits) {
        if (!h.price) continue;
        fares.push({
          from: r.from, depart: r.depart, ret: r.ret, toAirport: h.airport, name: h.name, country: h.country,
          lat: h.lat, lon: h.lon, priceUsd: h.price, airMin: h.durationMin, stops: h.stops ?? 0, carrier: h.airline ?? 'Airline',
          link: h.link, source: 'Google Flights', thumb: h.thumb,
        });
      }
    },
  };
  const fail = (who: string) => (e: unknown) => {
    if (e instanceof OutOfTime) { stats.partial = true; return; }
    stats.errors.push(`${who}: ${(e as Error).message}`);
  };

  const all = Promise.all([
    pool(plan.ryanair, 6, (r) => roundTrips(r.from, r.depart, r.ret, until).then((x) => take.ryanair(r, x)).catch((e) => { fail('Ryanair')(e); throw e; }), until),
    hasSerp()
      ? pool(plan.google, 3, (r) => explore(r.from, r.depart, r.ret).then((x) => take.google(r, x)).catch((e) => { fail('Google Flights')(e); throw e; }), until)
      : Promise.resolve([]),
  ]).then((groups) => {
    if (groups.some((g) => g.some((x) => x.status === 'rejected' && x.reason instanceof OutOfTime))) stats.partial = true;
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cutoff = Number.isFinite(until)
    ? new Promise<'late'>((res) => { timer = setTimeout(() => res('late'), Math.max(0, until - Date.now()) + 2_000); })
    : null;
  const done = await (cutoff ? Promise.race([all.then(() => 'done' as const), cutoff]) : all.then(() => 'done' as const));
  clearTimeout(timer);
  if (done === 'late') stats.partial = true;
  stats.errors = [...new Set(stats.errors)];
  // copy: lookups still in flight must not change what the caller sees
  return { fares: [...fares], stats: { ...stats, errors: [...stats.errors] } };
}

export interface BusQuery {
  fromName: string; fromLat: number; fromLon: number;
  toName: string; toLat: number; toLon: number;
  depart: string; ret: string; leaveAfter: string; backBy: string; overnight: boolean;
  minHoursThere?: number; maxLegHours?: number;
}

/** Best-value real FlixBus round trip that fits your hours, or null if there's no service. */
export async function busFare(q: BusQuery, until = Infinity): Promise<{ fare: GroundFare | null; out: Ride[]; back: Ride[] }> {
  const [a, b] = await Promise.all([cityId(q.fromName, q.fromLat, q.fromLon, until), cityId(q.toName, q.toLat, q.toLon, until)]);
  if (!a || !b) return { fare: null, out: [], back: [] };
  const [outAll, backAll] = await Promise.all([rides(a, b, q.depart, until), rides(b, a, q.ret, until)]);
  const out = outAll.filter((r) => wallHours(r.dep) >= wallHours(`${q.depart}T${q.leaveAfter}`));
  const back = backAll.filter((r) => wallHours(r.arr) <= wallHours(`${q.ret}T${q.backBy}`));
  const pair = bestPair(out, back, { ...q, minHoursThere: q.minHoursThere ?? 0, maxLegHours: q.maxLegHours ?? Infinity });
  if (!pair) return { fare: null, out, back };
  const { out: o, back: r } = pair;
  return {
    out, back,
    fare: {
      mode: 'bus',
      priceUsd: eurToUsd(o.priceEur + r.priceEur),
      outMin: Math.round((o.durationMin + r.durationMin) / 2),
      transfers: Math.max(o.transfers, r.transfers),
      carrier: 'FlixBus',
      note: `out ${o.dep.slice(11, 16)}, back ${r.dep.slice(11, 16)}`,
      link: flixLink(a, b, q.depart, q.ret),
      overnight: isNight(o) || isNight(r),
      hoursThere: pair.hoursThere,
      nightsAboard: pair.nightsAboard,
      times: { outDep: o.dep.slice(0, 16), outArr: o.arr.slice(0, 16), inDep: r.dep.slice(0, 16), inArr: r.arr.slice(0, 16) },
    },
  };
}

export { pool };
