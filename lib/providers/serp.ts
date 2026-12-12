// Live flight fares through SerpApi (Google Travel Explore + Google Flights).
// Free plan is a few hundred searches a month, so everything is cached and capped.
import 'server-only';

const BASE = 'https://serpapi.com/search.json';
const TTL = 24 * 60 * 60 * 1000;
/** Below this many searches left in the month, no new SerpApi lookups are made. */
export const QUOTA_RESERVE = 40;
const MEM_CAP = 500;
// In-memory layer (per isolate / per Node process). Insertion order doubles as LRU order.
const cache = new Map<string, { at: number; data: unknown }>();

export const hasSerp = () => Boolean(process.env.SERPAPI_KEY);

/** Thrown instead of calling SerpApi when the monthly allowance is nearly used up. */
export class QuotaGuard extends Error {
  constructor() { super('Google fares are paused to keep some of the free monthly lookups in reserve'); }
}

/** The Workers shared edge cache, when running there (undefined on Vercel and plain Node). */
function edge(): Cache | undefined {
  return typeof caches !== 'undefined' && 'default' in caches ? (caches as unknown as { default: Cache }).default : undefined;
}

/** Synthetic URL for a lookup: normalized params, never the API key. */
function cacheUrl(params: Record<string, string>): string {
  const qs = new URLSearchParams(Object.entries(params).sort(([a], [b]) => (a < b ? -1 : 1)));
  return `https://serp-cache.invalid/v1?${qs}`;
}

/** `at` is when the data was really fetched: moving an entry to the LRU end must not renew it. */
function remember(key: string, data: unknown, at = Date.now()) {
  cache.delete(key);
  cache.set(key, { at, data });
  while (cache.size > MEM_CAP) cache.delete(cache.keys().next().value as string);
}

async function get<T>(params: Record<string, string>): Promise<{ data: T; cached: boolean }> {
  const key = cacheUrl(params);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) {
    remember(key, hit.data, hit.at);
    return { data: hit.data as T, cached: true };
  }
  cache.delete(key);
  const shared = edge();
  if (shared) {
    try {
      const res = await shared.match(key);
      if (res) {
        const at = Number(res.headers.get('x-fetched-at')) || 0;
        if (at && Date.now() - at < TTL) {
          const data = (await res.json()) as T;
          remember(key, data, at);
          return { data, cached: true };
        }
      }
    } catch { /* a cache miss is fine */ }
  }
  // only a real network call costs a search, so only that is held back by the reserve
  // Fails closed: an unknown allowance counts as "don't spend". There is no shared atomic counter
  // here (no KV on the free plan), so parallel isolates can overshoot by a few; the reserve covers that.
  const q = await quota();
  if (!q || q.left < QUOTA_RESERVE) throw new QuotaGuard();
  const qs = new URLSearchParams({ ...params, api_key: process.env.SERPAPI_KEY ?? '' });
  const res = await fetch(`${BASE}?${qs}`, { cache: 'no-store', signal: AbortSignal.timeout(25_000) });
  if (!res.ok) throw new Error(`SerpApi ${res.status}`);
  const data = (await res.json()) as T & { error?: string };
  if (data.error) throw new Error('SerpApi could not answer that search');
  if (quotaCache) quotaCache.left = Math.max(0, quotaCache.left - 1);
  remember(key, data);
  if (shared) {
    try {
      await shared.put(key, new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json', 'x-fetched-at': String(Date.now()), 'cache-control': `public, max-age=${TTL / 1000}` } }));
    } catch { /* caching is best effort */ }
  }
  return { data, cached: false };
}

export interface ExploreHit {
  name: string;
  country: string;
  lat: number;
  lon: number;
  airport?: string;
  price?: number;
  durationMin?: number;
  stops?: number;
  airline?: string;
  thumb?: string;
  link: string;
}

interface ExploreRaw {
  destinations?: {
    name: string; country: string; gps_coordinates: { latitude: number; longitude: number };
    destination_airport?: { code: string }; flight_price?: number; flight_duration?: number;
    number_of_stops?: number; airline?: string; thumbnail?: string; link: string;
  }[];
}

/** Everywhere you can fly from `from` on these dates, cheapest fare each (round trip, USD). */
export async function explore(from: string, depart: string, ret: string) {
  const { data, cached } = await get<ExploreRaw>({
    engine: 'google_travel_explore', departure_id: from, outbound_date: depart, return_date: ret,
    currency: 'USD', hl: 'en', gl: 'us',
  });
  const hits: ExploreHit[] = (data.destinations ?? []).map((d) => ({
    name: d.name, country: d.country, lat: d.gps_coordinates.latitude, lon: d.gps_coordinates.longitude,
    airport: d.destination_airport?.code, price: d.flight_price, durationMin: d.flight_duration,
    stops: d.number_of_stops, airline: d.airline, thumb: d.thumbnail, link: d.link,
  }));
  return { hits, cached };
}

export interface FlightOffer {
  price: number;
  airline: string;
  logo?: string;
  stops: number;
  durationMin: number;
  departTime: string;
  arriveTime: string;
  from: string;
  to: string;
}
interface FlightsRaw {
  best_flights?: FlightRaw[];
  other_flights?: FlightRaw[];
  search_metadata?: { google_flights_url?: string };
}
interface FlightRaw {
  price?: number; total_duration?: number; airline_logo?: string;
  flights: { airline: string; departure_airport: { id: string; time: string }; arrival_airport: { id: string; time: string } }[];
}

/** Concrete round-trip offers for one route and date pair. */
/** Prices are always for ONE adult; the UI multiplies for a group. */
export async function flights(from: string, to: string, depart: string, ret: string) {
  const { data, cached } = await get<FlightsRaw>({
    engine: 'google_flights', departure_id: from, arrival_id: to, outbound_date: depart,
    return_date: ret, type: '1', adults: '1', currency: 'USD', hl: 'en',
  });
  const raw = [...(data.best_flights ?? []), ...(data.other_flights ?? [])];
  const offers: FlightOffer[] = raw
    .filter((f) => f.price && f.flights?.length)
    .map((f) => {
      const a = f.flights[0];
      const z = f.flights[f.flights.length - 1];
      return {
        price: f.price!, airline: a.airline, logo: f.airline_logo, stops: f.flights.length - 1,
        durationMin: f.total_duration ?? 0, departTime: a.departure_airport.time, arriveTime: z.arrival_airport.time,
        from: a.departure_airport.id, to: z.arrival_airport.id,
      };
    })
    .sort((x, y) => x.price - y.price)
    .slice(0, 8);
  return { offers, cached, url: data.search_metadata?.google_flights_url };
}

let quotaCache: { at: number; left: number; total: number } | null = null;
const QUOTA_TTL = 60 * 60 * 1000;
export async function quota() {
  if (!hasSerp()) return null;
  if (quotaCache && Date.now() - quotaCache.at < QUOTA_TTL) return quotaCache;
  try {
    const res = await fetch(`https://serpapi.com/account.json?api_key=${process.env.SERPAPI_KEY}`, { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    if (!res.ok) return quotaCache;
    const a = (await res.json()) as { plan_searches_left?: number; searches_per_month?: number };
    quotaCache = { at: Date.now(), left: a.plan_searches_left ?? 0, total: a.searches_per_month ?? 0 };
    return quotaCache;
  } catch {
    // the error text can carry the request URL, which holds the key: say nothing about it
    return quotaCache;
  }
}
