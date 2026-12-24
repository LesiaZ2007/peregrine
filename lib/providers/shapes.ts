// The real line a trip follows: track and sea lanes from Transitous journey plans, roads from OSRM
// (both free, open data). Used only to draw the map. Cached for a day; callers keep requests few.
import 'server-only';

const BASE = 'https://api.transitous.org/api/v5/plan';
const TTL = 24 * 60 * 60 * 1000;
const cache = new Map<string, { at: number; data: ShapeLeg[] | null }>();

export type ShapeMode = 'train' | 'bus' | 'ferry' | 'local';
export interface ShapeLeg {
  mode: ShapeMode;
  coords: [number, number][]; // [lon, lat]
}

const RAIL = new Set(['HIGHSPEED_RAIL', 'LONG_DISTANCE', 'NIGHT_RAIL', 'REGIONAL_FAST_RAIL', 'REGIONAL_RAIL', 'RAIL', 'SUBURBAN']);

/** Google encoded polyline → [lon, lat] */
export function decodePolyline(str: string, precision = 6): [number, number][] {
  const f = 10 ** precision;
  const out: [number, number][] = [];
  let i = 0, lat = 0, lon = 0;
  while (i < str.length) {
    for (const which of [0, 1]) {
      let shift = 0, result = 0, b: number;
      do {
        b = str.charCodeAt(i++) - 63;
        result |= (b & 0x1f) << shift;
        shift += 5;
      } while (b >= 0x20);
      const d = result & 1 ? ~(result >> 1) : result >> 1;
      if (which === 0) lat += d; else lon += d;
    }
    out.push([lon / f, lat / f]);
  }
  return out;
}

/** Keep at most `max` points, always keeping the ends. */
function thin(pts: [number, number][], max = 150): [number, number][] {
  if (pts.length <= max) return pts;
  const step = (pts.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, k) => pts[Math.round(k * step)]);
}

interface Raw {
  itineraries?: { legs: { mode: string; distance?: number; legGeometry?: { points: string; precision?: number } }[] }[];
}

/** Coaches and cars: the road itself, from OSRM (OpenStreetMap data). Its public server asks for at most one call a second. */
const ROAD = 'https://router.project-osrm.org/route/v1/driving';
let roadTurn: Promise<unknown> = Promise.resolve();
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const mine = roadTurn.then(work);
  roadTurn = mine.catch(() => {}).then(() => new Promise((ok) => setTimeout(ok, 1000)));
  return mine;
}

const HEADERS = { 'User-Agent': 'Peregrine trip planner (open source)' };

async function roadShape(from: [number, number], to: [number, number]): Promise<ShapeLeg[] | null> {
  const url = `${ROAD}/${from[1]},${from[0]};${to[1]},${to[0]}?overview=simplified&geometries=geojson`;
  const res = await inTurn(() => fetch(url, { headers: HEADERS, cache: 'no-store', signal: AbortSignal.timeout(12_000) }));
  if (res.status === 400) return null; // no road between them
  if (!res.ok) throw new Error(`OSRM ${res.status}`);
  const raw = (await res.json()) as { routes?: { geometry: { coordinates: [number, number][] } }[] };
  const coords = raw.routes?.[0]?.geometry.coordinates;
  return coords && coords.length > 1 ? [{ mode: 'bus', coords: thin(coords, 400) }] : null;
}

/** Asking for rail only keeps a coach from being drawn as a train. */
const RAIL_ONLY = [...RAIL].filter((m) => m !== 'RAIL').concat('SUBWAY', 'TRAM').join(',');

async function timetableShape(kind: 'train' | 'ferry', from: [number, number], to: [number, number]): Promise<ShapeLeg[] | null> {
  // only the line matters, so ask about tomorrow morning: timetables are most complete close to today
  const when = new Date(Date.now() + 24 * 60 * 60 * 1000);
  when.setUTCHours(8, 0, 0, 0);
  const params = new URLSearchParams({
    fromPlace: `${from[0]},${from[1]}`, toPlace: `${to[0]},${to[1]}`, time: when.toISOString(), numItineraries: '1', maxTravelTime: String(30 * 60),
  });
  if (kind === 'train') params.set('transitModes', RAIL_ONLY);
  const res = await fetch(`${BASE}?${params}`, { headers: HEADERS, cache: 'no-store', signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`Transitous ${res.status}`);
  const legs = legsOf((await res.json()) as Raw);
  return legs?.some((l) => l.mode === kind) ? legs : null;
}

/** The transit legs of the first journey, with their lines. */
export function legsOf(raw: Raw): ShapeLeg[] | null {
  const legs = (raw.itineraries?.[0]?.legs ?? [])
    .filter((l) => l.legGeometry?.points && l.mode !== 'WALK')
    .map((l): ShapeLeg => ({
      mode: RAIL.has(l.mode) ? 'train' : l.mode === 'FERRY' ? 'ferry' : l.mode === 'COACH' ? 'bus' : 'local',
      coords: thin(decodePolyline(l.legGeometry!.points, l.legGeometry!.precision ?? 6), 300),
    }))
    .filter((l) => l.coords.length > 1);
  return legs.length ? legs : null;
}

export type RouteKind = 'train' | 'bus' | 'ferry' | 'rideshare' | 'drive';
export const ROUTE_KINDS: RouteKind[] = ['train', 'bus', 'ferry', 'rideshare', 'drive'];

export async function routeShape(kind: RouteKind, from: [number, number], to: [number, number]): Promise<ShapeLeg[] | null> {
  const road = kind !== 'train' && kind !== 'ferry';
  const key = `${road ? 'road' : kind}|${from.join()}|${to.join()}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.data;
  const data = road ? await roadShape(from, to) : await timetableShape(kind, from, to);
  if (cache.size > 500) cache.clear();
  cache.set(key, { at: Date.now(), data });
  return data;
}
