// The search engine. Pure: live fares are passed in, so it runs the same in tests.
// Flights are ONLY ever real fares. When no live fare exists, the flight option has no price
// at all ("No live fare" plus search links) and is left out of totals and price sorting.
// Ground modes start as estimates and get swapped for real fares (e.g. FlixBus) when a provider has them.
import { flightHint } from './airlines';
import { guessRange, travelPrice, typicalLowFare } from './guess';
import { airport, matchPlace, nearestAirports } from './catalog';
import { sureness } from './confidence';
import { COUNTRIES } from './data/countries';
import { DESTINATIONS } from './data/destinations';
import { daysBetween, fmtDay, monthOf, tripWindows, weekday } from './dates';
import { estimateModes, ferryLegPrice, type Leg } from './estimate';
import { bestCrossing, sameGround, type Crossing } from './ferries';
import { haversine } from './geo';
import { linksFor } from './links';
import { money } from './money';
import { wallHours } from './pairs';
import { fitOption, headline, optionCost, rankOptions, travelCost, whyBlocked } from './pick';
import type {
  Destination, FlightFare, GroundFare, HomeBase, Mode, Option, SearchResult, SearchSpec, Trip, TripWindow,
} from './types';

export const MAX_GOOGLE_CALLS = 6;
export const MAX_RYANAIR_CALLS = 24;
/** time to get to the airport + security before a flight, and out the other end */
const AIRPORT_BEFORE_H = 2;
const AIRPORT_AFTER_H = 1;

export interface LiveRequest {
  from: string;
  depart: string;
  ret: string;
}

/** The origin airports for a home base: chosen ones, else the nearest within the radius. */
export function originAirports(o: HomeBase, radiusKm: number): string[] {
  if (o.airports.length) return o.airports;
  return nearestAirports(o.lat, o.lon, radiusKm, 2).map((a) => a.code);
}

/** Which flight-fare calls a search wants. Ryanair is free; Google (SerpApi) is quota-capped. */
export function planLive(spec: SearchSpec, windows: TripWindow[]): { ryanair: LiveRequest[]; google: LiveRequest[] } {
  if (!spec.modes.flight) return { ryanair: [], google: [] };
  const allAirs = [...new Set(spec.origins.flatMap((o) => originAirports(o, spec.airportRadiusKm)))];
  const ryanair: LiveRequest[] = [];
  for (const w of windows) for (const from of allAirs) {
    if (ryanair.length < MAX_RYANAIR_CALLS) ryanair.push({ from, depart: w.depart, ret: w.ret });
  }
  const google: LiveRequest[] = [];
  if (spec.live) {
    const firstAirs = [...new Set(spec.origins.map((o) => originAirports(o, spec.airportRadiusKm)[0]).filter(Boolean))];
    for (const w of windows) for (const from of firstAirs) {
      if (google.length < MAX_GOOGLE_CALLS) google.push({ from, depart: w.depart, ret: w.ret });
    }
  }
  return { ryanair, google };
}

function inScope(d: Destination, spec: SearchSpec, firstMonth: number): boolean {
  const ccs = new Set(spec.origins.map((o) => o.cc));
  if (spec.exclude.includes(d.id) || spec.exclude.includes(d.cc)) return false;
  if (spec.skipVisited && spec.visited.includes(d.id)) return false;
  if (spec.skipBeenCountries && spec.beenCountries.includes(d.cc)) return false;
  switch (spec.scope) {
    case 'regions': if (!spec.regions.includes(d.region)) return false; break;
    case 'countries': if (!spec.countries.includes(d.cc)) return false; break;
    case 'places': if (!spec.places.includes(d.id)) return false; break;
  }
  if (spec.abroad === 'only' && ccs.has(d.cc)) return false;
  if (spec.abroad === 'domestic' && !ccs.has(d.cc)) return false;
  if (spec.tagsAny.length && d.adHoc) return false;
  if (spec.tagsAny.length && !spec.tagsAny.some((t) => d.tags.includes(t))) return false;
  if (spec.tagsNone.some((t) => d.tags.includes(t))) return false;
  if (spec.inSeasonOnly && d.months.length && !d.months.includes(firstMonth)) return false;
  return true;
}

function interestOf(d: Destination, spec: SearchSpec, month: number): { score: number; why: string[] } {
  const why: string[] = [];
  let s = 0.25 + Math.min(d.tags.length, 7) * 0.04;
  if (spec.tagsAny.length) {
    const hit = spec.tagsAny.filter((t) => d.tags.includes(t));
    s += (hit.length / spec.tagsAny.length) * 0.4;
    if (hit.length) why.push(hit.join(', ').replace(/-/g, ' '));
  }
  if (d.months.includes(month)) { s += 0.15; why.push('good time of year'); }
  if (spec.wishlist.includes(d.id)) { s += 0.3; why.push('on your wishlist'); }
  if (d.adHoc) s -= 0.1;
  return { score: Math.max(0, Math.min(1, s)), why };
}

/**
 * Does a real flight's timing fit "free from" and "home by"? Compares full dates and times, so landing
 * after midnight is late. `before` is minutes from home to the airport, `after` from the airport home.
 * null when the source gave no times: it can't be checked.
 */
export function flightFits(f: FlightFare, w: TripWindow, spec: SearchSpec, toAirportMin = 0): boolean | null {
  const out = wallHours(f.outDep);
  const back = wallHours(f.inArr);
  const t = toAirportMin / 60;
  if (!Number.isNaN(out) && out - AIRPORT_BEFORE_H - t < wallHours(`${w.depart}T${spec.when.leaveAfter}`)) return false;
  if (!Number.isNaN(back) && back + AIRPORT_AFTER_H + t > wallHours(`${w.ret}T${spec.when.backBy}`)) return false;
  return Number.isNaN(out) || Number.isNaN(back) ? null : true;
}

/** Hours on the ground from real flight times, when we have them. */
function groundHours(f: FlightFare | undefined, w: TripWindow, fallback: number): number {
  if (!f?.outArr || !f.inDep) return fallback;
  const h = wallHours(f.inDep) - wallHours(f.outArr);
  if (Number.isNaN(h) || h <= 0) return fallback;
  return Math.round(h - AIRPORT_AFTER_H - AIRPORT_BEFORE_H);
}

/** Getting between a town and an airport that's a real trip away (over 25 km). */
function transfer(lat: number, lon: number, code: string | undefined, cc: string): { min: number; usd: number; mode: 'train' | 'bus'; km: number } | null {
  const a = code ? airport(code) : undefined;
  if (!a) return null;
  const km = haversine(lat, lon, a.lat, a.lon);
  if (km <= 25) return null;
  const mode = (COUNTRIES[cc]?.railScore ?? 0) >= 2 ? 'train' : 'bus';
  return { min: Math.round((km * 1.25) / 65 * 60 + 15), usd: Math.round((4 + km * 0.07) * 2), mode, km: Math.round(km) };
}

/** A hold bag both ways on a budget airline, USD: a middling guess, always shown as one. */
const BAG_USD = 70;

const word = (m: 'train' | 'bus') => (m === 'train' ? 'train' : 'coach');
const about = (min: number) => `about ${Math.round(min / 6) / 10} h`;

/** The parts of a flying trip around the flight itself: getting to and from airports, and a bag. */
function around(leg: Leg, fromAir: string | undefined, toAir: string | undefined, spec: SearchSpec) {
  const before = transfer(leg.fromLat, leg.fromLon, fromAir, leg.fromCc);
  const after = transfer(leg.toLat, leg.toLon, toAir, leg.toCc);
  const est = 'estimate' as const;
  return {
    before, after,
    pre: before ? [{ mode: before.mode, note: `${word(before.mode)} to ${fromAir}, ${before.km} km, ${about(before.min)}`, price: before.usd, source: est, min: before.min }] : [],
    post: [
      ...(spec.checkedBag ? [{ mode: 'flight' as const, note: 'checked bag, both ways', price: BAG_USD, source: est }] : []),
      ...(after ? [{ mode: after.mode, note: `${word(after.mode)} from ${toAir} to ${leg.toName}, ${after.km} km, ${about(after.min)}`, price: after.usd, source: est, min: after.min }] : []),
    ],
    usd: (before?.usd ?? 0) + (after?.usd ?? 0) + (spec.checkedBag ? BAG_USD : 0),
    min: (before?.min ?? 0) + (after?.min ?? 0),
  };
}

function flightOption(f: FlightFare, leg: Leg, w: TripWindow, spec: SearchSpec): Option {
  const air = f.airMin ?? Math.round((leg.km / 780) * 60 + 35);
  const airTotal = air + (AIRPORT_BEFORE_H + AIRPORT_AFTER_H) * 60;
  const timed = !!(f.outDep && f.outArr && f.inDep && f.inArr);
  const times = timed ? `out ${f.outDep!.slice(11, 16)}, back ${f.inDep!.slice(11, 16)}` : 'departure times not checked';
  const toAir = f.toAirport ?? leg.toAir;
  const x = around(leg, f.from, toAir, spec);
  const there = groundHours(f, w, NaN) - ((x.after?.min ?? 0) * 2) / 60;
  return {
    mode: 'flight',
    legs: x.usd
      ? [...x.pre, { mode: 'flight', note: `fly ${f.from} → ${toAir ?? leg.toName}`, price: Math.round(f.priceUsd), source: 'live', min: airTotal }, ...x.post]
      : undefined,
    extraEst: x.usd || undefined,
    outMin: airTotal + x.min,
    transfers: f.stops,
    stops: f.stops,
    price: Math.round(f.priceUsd),
    priceHigh: Math.round(f.priceHighUsd ?? f.priceUsd),
    source: 'live',
    overnight: false,
    carrier: f.carrier,
    note: [f.source, times, spec.checkedBag ? '' : 'hand luggage'].filter(Boolean).join(' · '),
    hoursThere: Number.isFinite(there) ? Math.round(there) : undefined,
    ...(timed
      ? { times: { outDep: f.outDep!.slice(0, 16), outArr: f.outArr!.slice(0, 16), inDep: f.inDep!.slice(0, 16), inArr: f.inArr!.slice(0, 16) } }
      : { timesUnchecked: true }),
    path: airPath(leg, f.from, toAir),
    links: [{ label: f.source === 'Ryanair' ? 'Book on Ryanair' : 'Google Travel', url: f.link }, ...linksFor('flight', { ...leg, fromAir: f.from, toAir })],
  };
}

/**
 * No live source has a fare for this route and these dates. The option has no real price
 * (noFare, price 0); it carries a rough distance-based range that is always shown as a guess,
 * nudged up for late booking and Friday departures. Transfers and bags are part of the range.
 */
function noFareOption(leg: Leg, w: TripWindow, leadDays: number, spec: SearchSpec): Option {
  const { low, high } = typicalLowFare(leg.km);
  const lead = leadDays < 7 ? 1.5 : leadDays < 21 ? 1.15 : 1;
  const dow = weekday(w.depart) === 5 ? 1.1 : 1;
  const air = Math.round((leg.km / 780) * 60 + 35);
  const x = around(leg, leg.fromAir, leg.toAir, spec);
  const stops = leg.km > 3500 ? 1 : 0;
  return {
    mode: 'flight',
    outMin: air + (AIRPORT_BEFORE_H + AIRPORT_AFTER_H) * 60 + x.min,
    transfers: stops,
    stops,
    price: 0,
    priceHigh: 0,
    noFare: true,
    guessLow: Math.round(low * lead * dow) + x.usd,
    guessHigh: Math.round(high * lead * dow) + x.usd,
    source: 'estimate',
    overnight: false,
    carrier: 'No live fare',
    note: ['No live fare for these dates.', x.usd ? `Includes ${[x.before || x.after ? 'getting to and from the airports' : '', spec.checkedBag ? 'a checked bag' : ''].filter(Boolean).join(' and ')}.` : ''].filter(Boolean).join(' '),
    path: airPath(leg, leg.fromAir, leg.toAir),
    links: linksFor('flight', { ...leg, fromAir: leg.fromAir, toAir: leg.toAir }),
  };
}

interface Gateway { name: string; lat: number; lon: number; cc: string; sea: Crossing }

/** If an airport is across the water from the place, the airport's town and the ferry that links them. */
function gatewayFor(code: string | undefined, dest: Destination): Gateway | null {
  const a = code ? airport(code) : undefined;
  if (!a) return null;
  let near: Destination | null = null;
  let best = 80;
  for (const d of DESTINATIONS) {
    const km = haversine(a.lat, a.lon, d.lat, d.lon);
    if (km < best) { best = km; near = d; }
  }
  if (!near || sameGround(near, dest)) return null;
  const sea = bestCrossing(near, dest);
  return sea && sea.toPortKm <= 150 && sea.fromPortKm <= 60 ? { name: near.name, lat: near.lat, lon: near.lon, cc: near.cc, sea } : null;
}

/** town → departure airport → arrival airport → town, as [lon, lat] */
function airPath(leg: Leg, fromAir?: string, toAir?: string): [number, number][] {
  const a = fromAir ? airport(fromAir) : undefined;
  const b = toAir ? airport(toAir) : undefined;
  return [
    [leg.fromLon, leg.fromLat],
    ...(a ? [[a.lon, a.lat] as [number, number]] : []),
    ...(b ? [[b.lon, b.lat] as [number, number]] : []),
    [leg.toLon, leg.toLat],
  ];
}

/** The same trip seen as flying to the gateway town. */
const legTo = (leg: Leg, g: Gateway, toAir?: string): Leg => ({ ...leg, toName: g.name, toLat: g.lat, toLon: g.lon, toCc: g.cc, toAir });

/**
 * Fly to a gateway, then take the ferry (e.g. fly to Split, ferry to Hvar). The crossing is an
 * estimate, and it is always in the price and the hours, whether or not the flight has a real fare.
 */
function addFerry(base: Option, gate: Gateway, dest: Destination): Option {
  const sail = ferryLegPrice(gate.sea.hours);
  // getting to the port and waiting for the boat
  const min = Math.round(gate.sea.hours * 60 + 45 + ((gate.sea.toPortKm + gate.sea.fromPortKm) * 1.25) / 65 * 60);
  const path: Option['path'] = [...(base.path ?? []).slice(0, -1), [gate.lon, gate.lat], [dest.lon, dest.lat]];
  const common = {
    ...base,
    outMin: base.outMin + min,
    transfers: base.transfers + 1,
    path,
    hoursThere: base.hoursThere != null ? Math.round(base.hoursThere - (min / 60) * 2) : undefined,
    links: [...base.links, { label: 'Ferryhopper', url: 'https://www.ferryhopper.com/' }, { label: 'Direct Ferries', url: 'https://www.directferries.com/' }],
  };
  if (base.noFare) {
    return { ...common, guessLow: (base.guessLow ?? 0) + sail, guessHigh: (base.guessHigh ?? 0) + sail, note: `${base.note} Then the ferry from ${gate.sea.from}, included in the range.` };
  }
  return {
    ...common,
    legs: [
      ...(base.legs ?? [{ mode: 'flight' as const, note: `fly to ${gate.name}`, price: base.price, source: base.source, min: base.outMin }]),
      { mode: 'ferry', note: `ferry ${gate.sea.from} → ${dest.name}, ${about(min)} with the wait`, price: sail, source: 'estimate', min },
    ],
    extraEst: (base.extraEst ?? 0) + sail,
    carrier: `${base.carrier} + ferry`,
    note: `${base.note} · then ferry from ${gate.sea.from}`,
  };
}

/** Of the real fares for one trip: the best that breaks no limit, plus a cheaper one if there is one. */
function pickFlights(all: Option[], dest: Destination, w: TripWindow, spec: SearchSpec): Option[] {
  if (!all.length) return [];
  const judged = all.map((o) => {
    const fit = fitOption(o, dest, w, spec);
    return { o, ok: whyBlocked(o, spec, fit) === null, cost: optionCost({ ...o, fit }, spec, 'score', w.spanHours) };
  }).sort((a, b) => Number(b.ok) - Number(a.ok) || a.cost - b.cost);
  const first = judged[0].o;
  const cheaper = judged.slice(1).map((j) => j.o).filter((o) => travelCost(o) < travelCost(first)).sort((a, b) => travelCost(a) - travelCost(b))[0];
  return cheaper ? [first, cheaper] : [first];
}

export interface SearchInput {
  today?: string;
  flights?: FlightFare[];
}

interface Candidate {
  trip: Trip;
  cost: number;
}

/**
 * Judge every option on its own, drop the ones that break a limit (kept in `blocked` with the reason),
 * and lead with the best of the rest. Changes nothing and returns false when none fits.
 */
export function settleTrip(t: Trip, spec: SearchSpec): boolean {
  const ccs = [...new Set([t.dest.cc, ...spec.origins.filter((o) => o.label === t.originLabel).map((o) => o.cc)])];
  const judged = [...t.options, ...(t.blocked ?? []).map((b) => b.option)]
    .map((o) => ({ ...o, sure: sureness(o, t.distanceKm, ccs), fit: fitOption(o, t.dest, t.window, spec) }))
    .map((option) => ({ option, why: whyBlocked(option, spec, option.fit) }));
  const ok = judged.filter((j) => j.why === null).map((j) => j.option);
  if (!ok.length) return false;
  t.options = rankOptions(ok, spec, spec.sort, t.window.spanHours);
  t.blocked = judged.filter((j): j is { option: (typeof judged)[number]['option']; why: string } => j.why !== null);
  Object.assign(t, headline(t.options[0]));
  return true;
}

/** Loosen the hard limits a little, to find places that only just miss. */
export function relaxSpec(spec: SearchSpec): SearchSpec {
  return {
    ...spec,
    budgetTotal: spec.budgetTotal == null ? null : spec.budgetTotal * 1.3,
    budgetTransport: spec.budgetTransport == null ? null : spec.budgetTransport * 1.3,
    maxLegHours: spec.maxLegHours + 2,
    minHoursThere: Math.max(0, spec.minHoursThere - 8),
    maxTransfers: spec.maxTransfers + 1,
    maxDistanceKm: spec.maxDistanceKm > 0 ? spec.maxDistanceKm * 1.25 : 0,
    minDistanceKm: spec.minDistanceKm * 0.8,
  };
}

/** Why a trip found with relaxed limits breaks the real ones. Empty if it doesn't. */
export function nearReasons(t: Trip, spec: SearchSpec): string[] {
  const r: string[] = [];
  const usd = (v: number) => money(v, spec.currency);
  if (spec.budgetTotal != null && t.total > spec.budgetTotal) r.push(`${usd(t.total - spec.budgetTotal)} over your all-in budget`);
  const travel = travelCost(t.best);
  if (spec.budgetTransport != null && travel > spec.budgetTransport) r.push(`${usd(travel - spec.budgetTransport)} over your travel budget`);
  const h = t.best.outMin / 60 - spec.maxLegHours;
  if (h > 0) r.push(`${Math.ceil(h * 2) / 2} h longer than your journey limit`);
  if (t.hoursThere < spec.minHoursThere) r.push(`${spec.minHoursThere - t.hoursThere} h short of your time there`);
  if (t.best.transfers > spec.maxTransfers) r.push('one change more than you allow');
  if (spec.maxDistanceKm > 0 && t.distanceKm > spec.maxDistanceKm) r.push(`${t.distanceKm - spec.maxDistanceKm} km past your max distance`);
  if (t.distanceKm < spec.minDistanceKm) r.push(`${Math.round(spec.minDistanceKm - t.distanceKm)} km closer than your min distance`);
  return r;
}

export function runSearch(spec: SearchSpec, input: SearchInput = {}): SearchResult {
  const main = searchCore(spec, input);
  if (!main.windows.length || !spec.origins.length) return main;
  // places you hid stay visible, greyed, alongside the near misses
  const hiddenIds = new Set(spec.exclude.filter((x) => !/^[A-Z]{2}$/.test(x)));
  const loose = searchCore(relaxSpec({ ...spec, exclude: spec.exclude.filter((x) => !hiddenIds.has(x)) }), input);
  const have = new Set(main.trips.map((t) => t.dest.id));
  const near: Trip[] = [];
  const hidden: Trip[] = [];
  for (const t of loose.trips) {
    if (have.has(t.dest.id)) continue;
    if (hiddenIds.has(t.dest.id)) {
      t.nearMiss = ['hidden by you', ...nearReasons(t, spec)];
      t.flags = [...t.flags, 'hidden'];
      hidden.push(t);
      continue;
    }
    const why = nearReasons(t, spec);
    if (!why.length) continue;
    t.nearMiss = why;
    near.push(t);
  }
  main.near = [...near.slice(0, 30), ...hidden];
  return main;
}

function searchCore(spec: SearchSpec, input: SearchInput): SearchResult {
  const today = input.today ?? fmtDay(new Date());
  const windows = tripWindows(spec.when, today);
  const empty = (note: string): SearchResult => ({ trips: [], near: [], considered: 0, windows, live: { used: false, calls: 0, cached: 0, errors: [] }, notes: [note] });
  if (!windows.length) return empty('No dates fit those settings. Loosen the days or blackouts.');
  if (!spec.origins.length) return empty('Add a home base to start from.');
  const firstMonth = monthOf(windows[0].depart);

  // real flight fares → destination id → depart|return dates → every fare, so limits are applied before price
  const fareBy = new Map<string, Map<string, FlightFare[]>>();
  const extra = new Map<string, Destination>();
  // a fare belongs to one exact pair of dates: windows can share a departure and differ in return
  const winBy = new Map(windows.map((w) => [`${w.depart}|${w.ret}`, w]));
  for (const f of input.flights ?? []) {
    const w = winBy.get(`${f.depart}|${f.ret}`);
    if (!w || !f.priceUsd) continue;
    // a fare into an airport serves every place that uses that airport (Lisbon, Sintra, Évora…)
    const served = f.toAirport ? DESTINATIONS.filter((d) => d.airports.includes(f.toAirport!)) : [];
    const places = served.length ? served : [matchPlace(f.name, f.country, f.lat, f.lon, f.thumb, f.toAirport)].filter((d): d is Destination => !!d);
    for (const d of places) {
      if (d.adHoc) extra.set(d.id, d);
      const m = fareBy.get(d.id) ?? new Map<string, FlightFare[]>();
      const k = `${f.depart}|${f.ret}`;
      m.set(k, [...(m.get(k) ?? []), f]);
      fareBy.set(d.id, m);
    }
  }

  const pool = [...DESTINATIONS, ...extra.values()].filter((d) => inScope(d, spec, firstMonth));
  const trips: Trip[] = [];
  const maxKm = spec.maxDistanceKm > 0 ? spec.maxDistanceKm : Infinity;

  for (const dest of pool) {
    let best: Candidate | null = null;
    const alts: Trip['alts'] = [];

    for (const o of spec.origins) {
      const km = haversine(o.lat, o.lon, dest.lat, dest.lon);
      if (km < Math.max(spec.minDistanceKm, 25) || km > maxKm) continue;
      const fromAirs = originAirports(o, spec.airportRadiusKm);
      const originLand = nearestLand(o);

      for (const w of windows) {
        const leg: Leg = {
          fromName: o.label, toName: dest.name, fromLat: o.lat, fromLon: o.lon, toLat: dest.lat, toLon: dest.lon,
          fromCc: o.cc, toCc: dest.cc, fromLand: originLand, toLand: dest.land, toRegion: dest.region,
          fromAir: fromAirs[0], toAir: dest.airports[0], km, depart: w.depart, ret: w.ret,
        };
        const options = estimateModes(leg, {
          travellers: spec.travellers, under26: spec.under26, railcard: spec.railcard, checkedBag: spec.checkedBag,
          leadDays: daysBetween(today, w.depart), departWeekday: weekday(w.depart),
        }, spec.modes);
        if (spec.modes.flight) {
          const lead = daysBetween(today, w.depart);
          const near = (f: FlightFare) => {
            const a = airport(f.from);
            return fromAirs.includes(f.from) || (!!a && haversine(o.lat, o.lon, a.lat, a.lon) <= spec.airportRadiusKm);
          };
          const fares = (fareBy.get(dest.id)?.get(`${w.depart}|${w.ret}`) ?? [])
            .filter((f) => near(f) && flightFits(f, w, spec, transfer(o.lat, o.lon, f.from, o.cc)?.min) !== false);
          const live = fares.flatMap((f) => {
            // airport across the water (e.g. Split's airport for Hvar): it's fly + ferry, not fly + coach
            const gate = gatewayFor(f.toAirport, dest);
            if (!gate) return [flightOption(f, leg, w, spec)];
            return spec.modes.ferry ? [addFerry(flightOption(f, legTo(leg, gate, f.toAirport), w, spec), gate, dest)] : [];
          });
          options.unshift(...pickFlights(live, dest, w, spec));

          if (!live.length) {
            // no live fare: still list flying where flights are likely, but only as a labeled guess
            const plausible = fromAirs[0] && dest.airports[0] && fromAirs[0] !== dest.airports[0] &&
              // short hops rarely have flights; water in the way is the exception
              (km >= 450 || (km > 150 && originLand !== dest.land)) &&
              (airport(fromAirs[0])?.size ?? 0) >= 1 && (airport(dest.airports[0])?.size ?? 1) >= 1;
            const gate = plausible ? gatewayFor(dest.airports[0], dest) : null;
            if (plausible && !gate) options.push(noFareOption(leg, w, lead, spec));
            else if (gate && spec.modes.ferry) options.push(addFerry(noFareOption(legTo(leg, gate, dest.airports[0]), w, lead, spec), gate, dest));

            // islands: fly to a nearby port town with a real fare, then the ferry
            if (spec.modes.ferry && dest.land !== originLand) {
              const viaPort = DESTINATIONS.flatMap((g) => {
                if (sameGround(g, dest) || !g.airports.length || haversine(g.lat, g.lon, dest.lat, dest.lon) > 300) return [];
                const sea = bestCrossing(g, dest, 6);
                if (!sea || sea.toPortKm > 60 || sea.fromPortKm > 60) return [];
                const gate: Gateway = { name: g.name, lat: g.lat, lon: g.lon, cc: g.cc, sea };
                return (fareBy.get(g.id)?.get(`${w.depart}|${w.ret}`) ?? [])
                  .filter((f) => near(f) && flightFits(f, w, spec) !== false)
                  .map((f) => addFerry(flightOption(f, legTo(leg, gate, f.toAirport), w, spec), gate, dest));
              });
              options.unshift(...pickFlights(viaPort, dest, w, spec).slice(0, 1));
            }
          }
        }

        const t: Trip = {
          key: `${dest.id}|${w.depart}`, dest, originLabel: o.label, originLat: o.lat, originLon: o.lon,
          distanceKm: Math.round(km), window: w, options, best: options[0], hoursThere: 0, stayCost: 0, total: 0,
          interest: 0, score: 0, reasons: [], flags: [], alts,
          costs: { beds: 0, food: 0, local: 0, sights: 0, nights: 0, days: 0 }, flightHint: null,
        };
        if (!settleTrip(t, spec)) continue;
        if (spec.modes.flight) {
          t.flightHint = flightHint(
            { km, fromCc: o.cc, toCc: dest.cc, fromAir: fromAirs[0], toAir: dest.airports[0], fromName: o.label, toName: dest.name,
              fromLat: o.lat, fromLon: o.lon, toLat: dest.lat, toLon: dest.lon, depart: w.depart, ret: w.ret },
            t.options.find((x) => x.mode === 'flight' && x.source === 'live'),
          );
        }

        const prev = alts.find((a) => a.window.depart === w.depart && a.window.ret === w.ret);
        if (!prev || t.total < prev.total) {
          if (prev) alts.splice(alts.indexOf(prev), 1);
          const chainOf = (o: Option) => (o.legs?.map((l) => l.mode) ?? [o.mode]).filter((m, i, a) => i === 0 || a[i - 1] !== m);
          alts.push({
            window: w, mode: t.best.mode, price: travelCost(t.best), total: t.total, source: t.best.source, ...(t.best.noFare ? { guess: true, range: guessRange(t.best) ?? undefined } : {}),
            ways: [
              ...t.options.map((o) => ({ chain: chainOf(o), price: travelPrice(o) + (o.extraEst ?? 0), outMin: o.outMin, source: o.source, ok: true, ...(o.noFare ? { guess: true, range: guessRange(o) ?? undefined } : {}) })),
              ...(t.blocked ?? []).map((b) => ({ chain: chainOf(b.option), price: travelPrice(b.option) + (b.option.extraEst ?? 0), outMin: b.option.outMin, source: b.option.source, ok: false, ...(b.option.noFare ? { guess: true, range: guessRange(b.option) ?? undefined } : {}) })),
            ],
          });
        }
        const cost = optionCost(t.best, spec, spec.sort, w.spanHours);
        if (!best || cost < best.cost) best = { trip: t, cost };
      }
    }
    if (best) {
      best.trip.alts = alts.sort((a, b) => a.window.depart.localeCompare(b.window.depart) || a.window.ret.localeCompare(b.window.ret));
      trips.push(best.trip);
    }
  }

  scoreTrips(trips, spec, firstMonth);
  sortTrips(trips, spec.sort);
  const notes: string[] = [];
  if (extra.size) notes.push(`${extra.size} extra place${extra.size > 1 ? 's' : ''} turned up in live flight fares.`);
  return {
    trips: trips.slice(0, spec.limit),
    near: [],
    considered: pool.length,
    windows,
    live: { used: (input.flights?.length ?? 0) > 0, calls: 0, cached: 0, errors: [] },
    notes,
  };
}

/**
 * Swap an estimated ground option for a real fare, then re-judge the trip. All or nothing: returns false
 * and leaves the trip untouched when nothing fits any more, so the caller can drop it.
 */
export function applyGroundFare(t: Trip, fare: GroundFare, spec: SearchSpec): boolean {
  const all = [...t.options, ...(t.blocked ?? []).map((b) => b.option)];
  const est = all.find((o) => o.mode === fare.mode && o.source === 'estimate');
  const real: Option = {
    mode: fare.mode, outMin: fare.outMin, transfers: fare.transfers, price: Math.round(fare.priceUsd),
    priceHigh: Math.round(fare.priceUsd), source: 'live', overnight: fare.overnight, carrier: fare.carrier, note: fare.note,
    hoursThere: fare.hoursThere, nightsAboard: fare.nightsAboard, times: fare.times,
    links: [{ label: `Book on ${fare.carrier}`, url: fare.link }, ...(est?.links.filter((l) => l.label !== fare.carrier) ?? [])],
  };
  // FlixBus isn't every coach company: if its fare is well above the usual coach price here and other
  // lines run, keep the estimate alongside it (it can't outrank the real fare, see rankOptions)
  const keepEst = est && est.carrier && real.price > est.price * 1.15;
  const others: Option[] = keepEst
    ? [{ ...est, carrier: est.carrier?.replace(/, FlixBus…$/, ''), note: `other coach lines are often cheaper than ${fare.carrier} here${est.note ? ` · ${est.note.replace(/, FlixBus$/, '')}` : ''}` }]
    : [];
  const next: Trip = { ...t, blocked: [], options: [real, ...others, ...all.filter((o) => o.mode !== fare.mode)] };
  if (!settleTrip(next, spec)) return false;
  Object.assign(t, next);
  const alt = t.alts.find((a) => a.window.depart === t.window.depart && a.window.ret === t.window.ret);
  if (alt) {
    Object.assign(alt, {
      mode: t.best.mode, price: travelCost(t.best), total: t.total, source: t.best.source,
      guess: t.best.noFare ? true : undefined, range: guessRange(t.best) ?? undefined,
    });
    // the date-by-way table should show the real fare too
    alt.ways = [
      ...(alt.ways ?? []).filter((w) => !(w.chain.length === 1 && w.chain[0] === fare.mode)),
      { chain: [fare.mode], price: real.price, outMin: real.outMin, source: 'live', ok: t.options.some((o) => o.mode === fare.mode && o.source === 'live') },
    ];
  }
  return true;
}

/** Landmass of a home base: borrowed from the nearest catalog place. */
function nearestLand(o: HomeBase): string {
  let land = 'eurasia';
  let near = Infinity;
  for (const d of DESTINATIONS) {
    const km = haversine(o.lat, o.lon, d.lat, d.lon);
    if (km < near) { near = km; land = d.land; }
  }
  if (near > 400) {
    const sameCc = DESTINATIONS.find((d) => d.cc === o.cc);
    if (sameCc) land = sameCc.land;
  }
  return land;
}

function norm(vals: number[], v: number, invert: boolean): number {
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  if (hi === lo) return 1;
  const x = (v - lo) / (hi - lo);
  return invert ? 1 - x : x;
}

export function scoreTrips(trips: Trip[], spec: SearchSpec, month: number) {
  if (!trips.length) return;
  const totals = trips.map((t) => t.total);
  const times = trips.map((t) => t.best.outMin);
  const there = trips.map((t) => t.hoursThere);
  const minTotal = Math.min(...totals);
  const w = spec.weights;
  const sum = w.price + w.time + w.interest + w.hoursThere + w.comfort || 1;
  for (const t of trips) {
    const it = interestOf(t.dest, spec, month);
    t.interest = it.score;
    const comfort = Math.max(0, 1 - t.best.transfers * 0.22 - (t.best.overnight ? 0.15 : 0));
    const s =
      w.price * norm(totals, t.total, true) +
      w.time * norm(times, t.best.outMin, true) +
      w.interest * it.score +
      w.hoursThere * norm(there, t.hoursThere, false) +
      w.comfort * comfort;
    // a rough estimate ranks a little behind a real fare at the same cost
    t.score = Math.max(0, Math.round((100 * s) / sum) - (t.best.noFare ? 8 : t.best.source === 'live' ? (t.best.timesUnchecked ? 2 : 0) : 4));
    const reasons: string[] = [];
    if (t.total === minTotal) reasons.push('cheapest overall');
    if (t.best.source === 'live') reasons.push(`real ${t.best.mode === 'flight' ? 'fare' : `${t.best.carrier ?? ''} fare`}`.replace('  ', ' '));
    if (t.best.nightsAboard) reasons.push('sleep on the way, save a bed');
    reasons.push(...it.why);
    t.reasons = reasons;
    t.flags = [
      ...(t.dest.adHoc ? ['new'] : []),
      ...(spec.wishlist.includes(t.dest.id) ? ['wish'] : []),
      ...(spec.visited.includes(t.dest.id) ? ['been'] : []),
    ];
  }
}

export function sortTrips(trips: Trip[], key: SearchSpec['sort']) {
  const by: Record<SearchSpec['sort'], (t: Trip) => number> = {
    score: (t) => -t.score,
    price: (t) => travelCost(t.best),
    total: (t) => t.total,
    time: (t) => t.best.outMin,
    hoursThere: (t) => -t.hoursThere,
    distance: (t) => t.distanceKm,
  };
  trips.sort((a, b) => by[key](a) - by[key](b) || a.total - b.total);
}
