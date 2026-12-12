// Input checks for the API routes: hand-written so no dependency is needed.
import { addDays, daysBetween, fmtDay, isDay } from './dates';
import { DEFAULT_WHEN, normalizeSpec } from './spec';
import type { Currency, HomeBase, Mode, SearchSpec, When } from './types';

/** A problem with what the caller sent; the message is safe to show. */
export class InputError extends Error {}

const MAX_ORIGINS = 10;
const MAX_ITEMS = 100;
const MAX_TEXT = 100;
const MAX_SPAN_DAYS = 366;

export const num = (v: unknown, lo: number, hi: number, fallback: number): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};
const int = (v: unknown, lo: number, hi: number, fallback: number) => Math.round(num(v, lo, hi, fallback));
const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(v as T) ? (v as T) : fallback);
const strings = (v: unknown, max = MAX_ITEMS, len = 40): string[] =>
  (Array.isArray(v) ? v : []).filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= len).slice(0, max);
const weekdays = (v: unknown, fallback: number[]) => {
  if (!Array.isArray(v)) return fallback;
  return [...new Set(v.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))];
};
const clock = (v: unknown, fallback: string) => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : fallback);

const CURRENCIES: readonly Currency[] = ['USD', 'EUR', 'GBP', 'CHF', 'CZK', 'PLN', 'HUF', 'SEK', 'NOK', 'DKK', 'RON', 'TRY', 'JPY', 'CAD', 'AUD', 'MXN'];
const MODES: readonly Mode[] = ['train', 'bus', 'flight', 'ferry', 'rideshare', 'drive'];

/** The date to treat as "today": the client's own local date if it is within a day of UTC, else UTC's. */
export function trustedToday(clientToday: unknown, utc: Date = new Date()): string {
  const server = fmtDay(utc);
  if (typeof clientToday === 'string' && isDay(clientToday) && Math.abs(daysBetween(server, clientToday)) <= 1) return clientToday;
  return server;
}

function day(v: unknown, label: string, required: boolean): string {
  if (v == null || v === '') {
    if (required) throw new InputError(`${label} is missing.`);
    return '';
  }
  if (typeof v !== 'string' || !isDay(v)) throw new InputError(`${label} is not a valid date (use YYYY-MM-DD).`);
  return v;
}

function cleanWhen(raw: unknown, today: string): When {
  const w = (raw && typeof raw === 'object' ? raw : {}) as Partial<When>;
  const kind = oneOf(w.kind, ['weekends', 'window', 'exact'] as const, DEFAULT_WHEN.kind);
  const nightsMin = int(w.nightsMin, 0, 30, DEFAULT_WHEN.nightsMin);
  const out: When = {
    kind,
    weekendsAhead: int(w.weekendsAhead, 1, 12, DEFAULT_WHEN.weekendsAhead),
    departDays: weekdays(w.departDays, DEFAULT_WHEN.departDays),
    returnDays: weekdays(w.returnDays, DEFAULT_WHEN.returnDays),
    from: day(w.from, 'Start date', false),
    to: day(w.to, 'End date', false),
    nightsMin,
    nightsMax: Math.max(nightsMin, int(w.nightsMax, 0, 30, DEFAULT_WHEN.nightsMax)),
    freeDays: weekdays(w.freeDays, []),
    depart: day(w.depart, 'Departure date', false),
    ret: day(w.ret, 'Return date', false),
    leaveAfter: clock(w.leaveAfter, DEFAULT_WHEN.leaveAfter),
    backBy: clock(w.backBy, DEFAULT_WHEN.backBy),
    blackouts: (Array.isArray(w.blackouts) ? w.blackouts : []).filter((d): d is string => typeof d === 'string' && isDay(d)).slice(0, 60),
  };
  const earliest = addDays(today, -1);
  const latest = addDays(today, MAX_SPAN_DAYS);
  const check = (a: string, b: string, what: string) => {
    if (a && a < earliest) throw new InputError(`${what} start is in the past.`);
    if (b && b > latest) throw new InputError(`${what} end is more than a year away.`);
    if (a && b && b < a) throw new InputError(`${what} ends before it starts.`);
    if (a && b && daysBetween(a, b) > MAX_SPAN_DAYS) throw new InputError(`${what} is longer than a year.`);
  };
  if (kind === 'window') {
    // A saved range that has partly passed still searches from today on.
    if (out.to && out.to < today) throw new InputError('The date range is over. Pick new dates.');
    if (out.from && out.from < today) out.from = today;
    check(out.from, out.to, 'The date range');
  }
  if (kind === 'exact') check(out.depart, out.ret, 'The trip');
  return out;
}

function cleanOrigins(v: unknown): HomeBase[] {
  if (v == null) return [];
  if (!Array.isArray(v)) throw new InputError('Home bases must be a list.');
  if (v.length > MAX_ORIGINS) throw new InputError(`Use at most ${MAX_ORIGINS} home bases.`);
  return v.map((o) => {
    const r = (o && typeof o === 'object' ? o : {}) as Partial<HomeBase>;
    const lat = Number(r.lat);
    const lon = Number(r.lon);
    if (typeof r.label !== 'string' || !r.label || r.label.length > MAX_TEXT || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      throw new InputError('A home base is missing its name or location.');
    }
    return {
      label: r.label, lat, lon,
      cc: typeof r.cc === 'string' && /^[A-Za-z]{2}$/.test(r.cc) ? r.cc.toUpperCase() : '',
      airports: strings(r.airports, 5, 3).filter((a) => /^[A-Z]{3}$/.test(a)),
    };
  });
}

/** Check and clamp a search spec from outside. Throws InputError for what can't be repaired. */
export function cleanSpec(raw: unknown, today: string): SearchSpec {
  const base = normalizeSpec(raw);
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<SearchSpec>;
  const budget = (v: unknown) => (v == null ? null : num(v, 0, 1_000_000, 0));
  const weight = (v: unknown, d: number) => num(v, 0, 10, d);
  const modeMax: SearchSpec['modeMaxHours'] = {};
  for (const m of MODES) {
    const v = (s.modeMaxHours as Record<string, unknown> | undefined)?.[m];
    if (v != null) modeMax[m] = num(v, 0, 72, 0);
  }
  return {
    ...base,
    origins: cleanOrigins(s.origins),
    airportRadiusKm: num(s.airportRadiusKm, 0, 1000, base.airportRadiusKm),
    scope: oneOf(s.scope, ['anywhere', 'regions', 'countries', 'places'] as const, 'anywhere'),
    regions: strings(s.regions) as SearchSpec['regions'],
    countries: strings(s.countries),
    places: strings(s.places),
    exclude: strings(s.exclude),
    skipVisited: bool(s.skipVisited, false),
    visited: strings(s.visited, 500),
    beenCountries: strings(s.beenCountries),
    skipBeenCountries: bool(s.skipBeenCountries, false),
    wishlist: strings(s.wishlist, 500),
    tagsAny: strings(s.tagsAny) as SearchSpec['tagsAny'],
    tagsNone: strings(s.tagsNone) as SearchSpec['tagsNone'],
    minDistanceKm: num(s.minDistanceKm, 0, 20_000, 0),
    maxDistanceKm: num(s.maxDistanceKm, 0, 20_000, base.maxDistanceKm),
    abroad: oneOf(s.abroad, ['any', 'only', 'domestic'] as const, 'any'),
    inSeasonOnly: bool(s.inSeasonOnly, false),
    when: cleanWhen(s.when, today),
    modes: Object.fromEntries(MODES.map((m) => [m, bool((s.modes as Record<string, unknown> | undefined)?.[m], base.modes[m])])) as SearchSpec['modes'],
    maxLegHours: num(s.maxLegHours, 0, 72, base.maxLegHours),
    modeMaxHours: modeMax,
    maxTransfers: int(s.maxTransfers, 0, 10, base.maxTransfers),
    overnight: bool(s.overnight, base.overnight),
    minHoursThere: num(s.minHoursThere, 0, 400, base.minHoursThere),
    travellers: int(s.travellers, 1, 9, 1),
    currency: oneOf(s.currency, CURRENCIES, 'EUR'),
    budgetTransport: budget(s.budgetTransport),
    budgetTotal: budget(s.budgetTotal),
    stayStyle: oneOf(s.stayStyle, ['free', 'hostel', 'budget', 'mid'] as const, base.stayStyle),
    foodStyle: oneOf(s.foodStyle, ['self', 'cheap', 'restaurants'] as const, base.foodStyle),
    includeSights: bool(s.includeSights, true),
    under26: bool(s.under26, base.under26),
    railcard: bool(s.railcard, false),
    checkedBag: bool(s.checkedBag, false),
    weights: {
      price: weight(s.weights?.price, base.weights.price), time: weight(s.weights?.time, base.weights.time),
      interest: weight(s.weights?.interest, base.weights.interest), hoursThere: weight(s.weights?.hoursThere, base.weights.hoursThere),
      comfort: weight(s.weights?.comfort, base.weights.comfort),
    },
    sort: oneOf(s.sort, ['score', 'price', 'total', 'time', 'hoursThere', 'distance'] as const, 'score'),
    live: bool(s.live, true),
    limit: int(s.limit, 1, 100, base.limit),
  };
}

/** A short string from a query parameter, or throw. */
export function shortText(v: string | null, label: string, required = true): string {
  const s = v ?? '';
  if (s.length > MAX_TEXT) throw new InputError(`${label} is too long.`);
  if (required && !s) throw new InputError(`${label} is missing.`);
  return s;
}
