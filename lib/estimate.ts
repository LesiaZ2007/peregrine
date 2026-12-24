// Rough, honest estimates for ground and sea modes. Every number here is a model, and the UI
// labels it "est." with links to check. Live sources replace it where we have them.
// Flights are never estimated.
import { COUNTRIES } from './data/countries';
import { bestCrossing, sameGround, type Crossing } from './ferries';
import { linksFor } from './links';
import { coachOperators, railOperators } from './operators';
import type { Hop, Mode, Option, Region } from './types';

export interface Leg {
  fromName: string;
  toName: string;
  fromLat: number;
  fromLon: number;
  toLat: number;
  toLon: number;
  fromCc: string;
  toCc: string;
  fromLand: string;
  toLand: string;
  fromRegion?: Region;
  toRegion?: Region;
  fromAir?: string;
  toAir?: string;
  /** km between the two airports' cities, used for the flight */
  km: number;
  depart: string;
  ret: string;
}

export interface Profile {
  travellers: number;
  under26: boolean;
  railcard: boolean;
  checkedBag: boolean;
  /** days until departure, drives the last-minute premium */
  leadDays: number;
  departWeekday: number;
}

/** Fare level by region: multiplier on a western-Europe baseline. */
const PRICE_LEVEL: Partial<Record<Region, number>> = {
  'iberia': 0.85, 'france-benelux': 1, 'british-isles': 1.25, 'dach': 1.15, 'italy-malta': 0.8,
  'central-europe': 0.5, 'nordics': 1.3, 'baltics': 0.6, 'balkans': 0.45, 'greece-cyprus': 0.75,
  'turkey-caucasus': 0.35, 'eastern-europe': 0.35, 'north-africa': 0.35, 'middle-east': 0.7,
  'sub-saharan-africa': 0.5, 'north-america': 1.4, 'caribbean-central-america': 0.6,
  'south-america': 0.45, 'east-asia': 1.0, 'southeast-asia': 0.3, 'south-asia': 0.2, 'oceania': 1.3,
};
const BLABLA = new Set<Region>([
  'iberia', 'france-benelux', 'british-isles', 'dach', 'italy-malta', 'central-europe', 'balkans',
  'baltics', 'eastern-europe', 'turkey-caucasus', 'south-america', 'caribbean-central-america', 'south-asia',
]);

function regionOf(cc: string, r?: Region): Region | undefined {
  return r ?? COUNTRIES[cc]?.region;
}
function level(l: Leg): number {
  const a = PRICE_LEVEL[regionOf(l.fromCc, l.fromRegion) ?? 'france-benelux'] ?? 1;
  const b = PRICE_LEVEL[regionOf(l.toCc, l.toRegion) ?? 'france-benelux'] ?? 1;
  return (a + b) / 2;
}
const round = (n: number) => Math.max(1, Math.round(n));
const hrs = (h: number) => (h < 1 ? `${Math.round(h * 60)} min` : `${Math.round(h * 2) / 2} h`);
/** return price for a foot passenger on a crossing of `h` hours */
export const ferryLegPrice = (h: number, lvl = 1) => Math.round((14 + h * 8) * (0.7 + lvl * 0.3) * 2);
/** A road or rail journey with a short crossing in it: every part shown, summing to the total. */
function withCrossing(groundRt: number, c: Crossing, lvl: number, mode: Mode, word: string, groundMin: number): Hop[] {
  const km = Math.max(1, c.toPortKm + c.fromPortKm);
  const part = (share: number) => ({ price: Math.round(groundRt * share), min: Math.round(groundMin * share), source: 'estimate' as const });
  const before = c.toPortKm / km;
  return [
    { mode, note: `${word} to ${c.from}`, ...part(before) },
    { mode: 'ferry', note: `ferry ${c.from} → ${c.to}, about ${hrs(c.hours)}`, price: ferryLegPrice(c.hours, lvl), source: 'estimate', min: Math.round(c.hours * 60) },
    { mode, note: `${word} from ${c.to}`, ...part(1 - before) },
  ];
}

/** Fares rise close to departure and on Fridays/Sundays. */
function demand(p: Profile): number {
  const lead = p.leadDays < 4 ? 1.45 : p.leadDays < 10 ? 1.2 : p.leadDays < 21 ? 1.05 : 1;
  const dow = p.departWeekday === 5 || p.departWeekday === 0 ? 1.1 : 1;
  return lead * dow;
}

function option(mode: Mode, l: Leg, outMin: number, oneWay: number, spread: number, transfers: number, extra: Partial<Option> = {}): Option {
  const rt = oneWay * 2;
  return {
    mode,
    outMin: Math.round(outMin),
    transfers,
    price: round(rt),
    priceHigh: round(rt * spread),
    source: 'estimate',
    overnight: false,
    links: linksFor(mode, l),
    ...extra,
  };
}

export function estimateModes(l: Leg, p: Profile, modes: Record<Mode, boolean>): Option[] {
  const out: Option[] = [];
  const d = l.km;
  const lvl = level(l);
  const dem = demand(p);
  const fromC = COUNTRIES[l.fromCc];
  const toC = COUNTRIES[l.toCc];
  const rail = Math.min(fromC?.railScore ?? 1, toC?.railScore ?? 1);
  const bus = Math.min(fromC?.busScore ?? 1, toC?.busScore ?? 1);
  const a = { lat: l.fromLat, lon: l.fromLon, land: l.fromLand };
  const b = { lat: l.toLat, lon: l.toLon, land: l.toLand };
  const sameLand = sameGround(a, b);
  // a crossing short enough to be part of a train, coach or car journey
  const hop = sameLand ? null : bestCrossing(a, b, 2);
  const overland = sameLand || hop !== null;
  /** straight-line km you cover on the ground, round by the ports if there's a crossing */
  const g = hop ? hop.toPortKm + hop.fromPortKm : d;
  const hopMin = hop ? hop.hours * 60 + 30 : 0;
  const hopRt = hop ? ferryLegPrice(hop.hours, lvl) : 0;

  // Flights are never estimated: they only appear with a real fare (see search.ts).

  /** price and time of a ground mode, plus the crossing if there is one */
  const ground = (mode: Mode, word: string, min: number, oneWay: number, spread: number, transfers: number, extra: Partial<Option>) =>
    option(mode, l, min + hopMin, oneWay + hopRt / 2, spread, transfers + (hop ? 1 : 0), {
      ...extra, legs: hop ? withCrossing(oneWay * 2, hop, lvl, mode, word, min) : undefined,
    });

  if (modes.train && overland && rail > 0 && g < 1800) {
    const km = g * 1.25;
    const speed = [45, 55, 80, 125][rail];
    const min = (km / speed) * 60 + 30;
    let fare = Math.max(9, km * 0.11 * lvl) * dem;
    if (p.under26) fare *= 0.75;
    if (p.railcard) fare *= 0.7;
    const night = min + hopMin > 8 * 60 && km > 600;
    out.push(ground('train', 'train', min, fare, 2.2, Math.min(4, Math.floor(km / 450) + (rail < 2 ? 1 : 0)), {
      links: [...railOperators([l.fromCc, l.toCc]), ...linksFor('train', l)],
      overnight: night, note: night ? 'may run into the night: check the timetable' : undefined,
    }));
  }

  if (modes.bus && overland && bus > 0 && g < 2200) {
    const km = g * 1.2;
    const min = (km / 68) * 60 + 20;
    const fare = Math.max(7, km * 0.045 * (0.5 + lvl / 2)) * (0.85 + dem * 0.15);
    const night = min + hopMin > 7 * 60;
    const ops = coachOperators([l.fromCc, l.toCc]);
    out.push(ground('bus', 'coach', min, fare, 1.9, Math.floor(km / 900), {
      overnight: night,
      carrier: ops.length ? `${ops.map((x) => x.label).join(', ')}, FlixBus…` : undefined,
      note: [night ? 'may run into the night' : '', ops.length ? `coach lines here: ${ops.map((x) => x.label).join(', ')}, FlixBus` : ''].filter(Boolean).join(' · ') || undefined,
      links: [...ops, ...linksFor('bus', l)],
    }));
  }

  // longer sailings are their own way of travelling, always between two ports a ship really links
  const sea = modes.ferry && !overland ? bestCrossing(a, b) : null;
  if (sea) {
    const byTrain = modes.train && rail > 0;
    const toPort: Mode = byTrain || !modes.bus ? 'train' : 'bus';
    const [speed, perKm, word] = toPort === 'train' ? [[45, 55, 80, 125][Math.max(1, rail)], 0.11, 'train'] : [68, 0.055, 'coach'];
    const land = (km: number) => (km > 15
      ? { price: Math.round(Math.max(3, km * 1.25 * (perKm as number) * lvl) * 2), min: Math.round(((km * 1.25) / (speed as number)) * 60 + 10) }
      : null);
    const before = land(sea.toPortKm);
    const after = land(sea.fromPortKm);
    const sail = ferryLegPrice(sea.hours, lvl);
    const legs: Hop[] = [
      ...(before ? [{ mode: toPort, note: `${word} to ${sea.from}`, source: 'estimate' as const, ...before }] : []),
      { mode: 'ferry', note: `sail ${sea.from} → ${sea.to}, about ${hrs(sea.hours)}`, price: sail, source: 'estimate', min: Math.round(sea.hours * 60) },
      ...(after ? [{ mode: toPort, note: `${word} from ${sea.to}`, source: 'estimate' as const, ...after }] : []),
    ];
    const total = legs.reduce((n, x) => n + (x.price ?? 0), 0);
    const min = legs.reduce((n, x) => n + (x.min ?? 0), 0) + 90;
    out.push(option('ferry', l, min, total / 2, 1.7, legs.length - 1, {
      overnight: sea.hours >= 8, note: sea.hours >= 8 ? 'long sailing, cabin extra; not every day' : 'check sailing days', legs,
    }));
  }

  if (modes.rideshare && overland && g < 1100 && g > 40 && BLABLA.has(regionOf(l.fromCc, l.fromRegion) as Region)) {
    const km = g * 1.3;
    out.push(ground('rideshare', 'shared car', (km / 82) * 60 + 25, Math.max(5, km * 0.055 * (0.6 + lvl * 0.4)), 1.5, 0, {
      note: 'seat in a shared car, times depend on drivers',
    }));
  }

  // driving can use a longer car ferry too
  const carSea = sameLand ? null : hop ?? bestCrossing(a, b, 10);
  if (modes.drive && (sameLand || carSea)) {
    const km = (carSea ? carSea.toPortKm + carSea.fromPortKm : d) * 1.3;
    if (km < 1950) {
      const share = Math.min(Math.max(1, p.travellers), 4);
      const road = (km * 0.14 * (0.7 + lvl * 0.3)) / share;
      const boat = carSea ? (60 + carSea.hours * 25) / share : 0;
      const roadMin = (km / 85) * 60 + 15;
      out.push(option('drive', l, roadMin + (carSea ? carSea.hours * 60 + 60 : 0), road + boat, 1.3, 0, {
        note: `fuel and tolls split ${share} way${share > 1 ? 's' : ''}`,
        legs: carSea ? [
          { mode: 'drive', note: 'fuel and tolls, both ways', price: Math.round(road * 2), source: 'estimate', min: Math.round(roadMin) },
          { mode: 'ferry', note: `car ferry ${carSea.from} → ${carSea.to}, about ${hrs(carSea.hours)}`, price: Math.round(boat * 2), source: 'estimate', min: Math.round(carSea.hours * 60) },
        ] : undefined,
      }));
    }
  }

  return out;
}
