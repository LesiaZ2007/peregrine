// Links to a search or a trip. Everything is in the link itself: nothing is stored on a server.
import { isDay, daysBetween } from './dates';
import type { PlanItem } from './plan';
import { DEFAULT_SPEC, DEFAULT_WHEN } from './spec';
import type { SearchSpec, Trip } from './types';
import { cleanSpec, InputError } from './validate';

const MAX_PACKED = 24_000;
const MAX_JSON = 120_000;

const toB64 = (bytes: Uint8Array) => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromB64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** What stays yours: where you've been, what you wish for, the days you're busy. */
const PRIVATE = new Set(['visited', 'beenCountries', 'wishlist', 'skipVisited', 'skipBeenCountries', 'blackouts']);

function changed<T extends object>(a: T, b: T): Partial<T> {
  return Object.fromEntries(Object.entries(a).filter(([k, v]) => k in b && !PRIVATE.has(k) && JSON.stringify(v) !== JSON.stringify(b[k as keyof T]))) as Partial<T>;
}

/** Only the settings that differ from the defaults, without anything personal. Home is a town, not an address. */
export function slimSpec(spec: SearchSpec): Record<string, unknown> {
  const out: Record<string, unknown> = changed(spec, DEFAULT_SPEC);
  for (const [k, base] of [['when', DEFAULT_WHEN], ['modes', DEFAULT_SPEC.modes], ['weights', DEFAULT_SPEC.weights]] as const) {
    const d = changed(spec[k] as object, base as object);
    if (Object.keys(d).length) out[k] = d; else delete out[k];
  }
  if (spec.origins.length) out.origins = spec.origins.map((o) => ({ ...o, lat: Number(o.lat.toFixed(2)), lon: Number(o.lon.toFixed(2)) }));
  return out;
}

/** Checks settings that came from someone else's link. Dates that have passed fall back to the usual weekends. */
export function readSpec(raw: unknown, today: string): SearchSpec | null {
  if (!raw || typeof raw !== 'object') return null;
  const own = Object.fromEntries(Object.entries(raw).filter(([k]) => !PRIVATE.has(k)));
  try {
    return cleanSpec(own, today);
  } catch (e) {
    if (!(e instanceof InputError)) return null;
    try { return cleanSpec({ ...own, when: undefined }, today); } catch { return null; }
  }
}

export const packSearch = (spec: SearchSpec): string => toB64(new TextEncoder().encode(JSON.stringify(slimSpec(spec))));
export function openSearch(s: string, today: string): SearchSpec | null {
  if (s.length > MAX_PACKED) return null;
  try { return readSpec(JSON.parse(new TextDecoder().decode(fromB64(s))), today); } catch { return null; }
}
export const searchUrl = (origin: string, spec: SearchSpec) => `${origin}/?s=${packSearch(spec)}`;

/* ---- one trip: the place and dates are in the address, the settings and the plan behind the # ---- */
export interface SharedTrip {
  spec: SearchSpec | null;
  plan: PlanItem[];
  /** a place that isn't in our own list */
  place?: { name: string; country: string; lat: number; lon: number };
}

const SLOT = /^((Sun|Mon|Tues|Wednes|Thurs|Fri|Satur)day( (morning|afternoon|evening))?|Morning|Afternoon|Evening)$/;
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const spot = (lat: unknown, lon: unknown) => typeof lat === 'number' && typeof lon === 'number' && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;

/** A plan from someone else's link: well-formed stops only. */
export function readPlan(raw: unknown): PlanItem[] {
  return (Array.isArray(raw) ? raw : []).slice(0, 24).flatMap((x): PlanItem[] => {
    const r = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
    const title = text(r.title, 80);
    if (!title || typeof r.when !== 'string' || !SLOT.test(r.when)) return [];
    const wiki = text(r.wiki, 100);
    return [{
      when: r.when, title, text: text(r.text, 240),
      ...(spot(r.lat, r.lon) ? { lat: r.lat as number, lon: r.lon as number } : {}),
      ...(wiki ? { wiki } : {}), ...(r.lost === true ? { lost: true } : {}), ...(r.day === true ? { day: true } : {}),
    }];
  });
}

async function pipe(bytes: Uint8Array, through: CompressionStream | DecompressionStream, max: number): Promise<Uint8Array> {
  const reader = new Blob([bytes as BlobPart]).stream().pipeThrough(through as ReadableWritablePair<Uint8Array, BufferSource>).getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > max) { await reader.cancel(); throw new Error('too big'); }
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

export async function packTrip(t: Trip, spec: SearchSpec, plan: PlanItem[]): Promise<string> {
  // only the home this trip leaves from
  const from = spec.origins.filter((o) => o.label === t.originLabel);
  const s = slimSpec({ ...spec, origins: from.length ? from : spec.origins });
  // the dates are in the address; what's left of "when" is how early you can leave and be back
  const { leaveAfter, backBy } = (s.when ?? {}) as { leaveAfter?: string; backBy?: string };
  delete s.when;
  for (const k of ['scope', 'places', 'regions', 'countries', 'exclude', 'tagsAny', 'tagsNone']) delete s[k];
  const d = t.dest;
  const json = JSON.stringify({
    s: { ...s, ...(leaveAfter || backBy ? { when: { ...(leaveAfter ? { leaveAfter } : {}), ...(backBy ? { backBy } : {}) } } : {}) },
    ...(plan.length ? { p: plan } : {}),
    ...(d.adHoc ? { d: { name: d.name, country: d.country, lat: d.lat, lon: d.lon } } : {}),
  });
  const bytes = new TextEncoder().encode(json);
  if (typeof CompressionStream === 'undefined') return `j${toB64(bytes)}`;
  return `z${toB64(await pipe(bytes, new CompressionStream('deflate-raw'), MAX_JSON))}`;
}

export async function openTrip(packed: string, today: string): Promise<SharedTrip | null> {
  if (packed.length < 2 || packed.length > MAX_PACKED) return null;
  try {
    const bytes = fromB64(packed.slice(1));
    const json = packed[0] === 'z' ? await pipe(bytes, new DecompressionStream('deflate-raw'), MAX_JSON) : bytes;
    const j = JSON.parse(new TextDecoder().decode(json)) as { s?: unknown; p?: unknown; d?: Record<string, unknown> };
    const name = text(j.d?.name, 100);
    return {
      spec: readSpec(j.s, today), plan: readPlan(j.p),
      ...(name && spot(j.d!.lat, j.d!.lon) ? { place: { name, country: text(j.d!.country, 60), lat: j.d!.lat as number, lon: j.d!.lon as number } } : {}),
    };
  } catch {
    return null;
  }
}

export const tripUrl = async (origin: string, t: Trip, spec: SearchSpec, plan: PlanItem[]) =>
  `${origin}/trip/${encodeURIComponent(t.dest.id)}?from=${t.window.depart}&to=${t.window.ret}#${await packTrip(t, spec, plan)}`;

/** The two dates in a trip's address, if they make sense. */
export function tripDates(from: unknown, to: unknown): { depart: string; ret: string } | null {
  if (typeof from !== 'string' || typeof to !== 'string' || !isDay(from) || !isDay(to)) return null;
  const n = daysBetween(from, to);
  return n >= 0 && n <= 30 ? { depart: from, ret: to } : null;
}
