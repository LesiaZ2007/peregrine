// A plan for the days away: the parts of each day you're there, and checks on what comes back from the planner.
import { addDays } from './dates';
import { dayName } from './weekend';

export interface PlanItem {
  when: string; title: string; text: string; lat?: number; lon?: number;
  /** we looked and no place with this name turned up nearby */
  lost?: boolean;
  /** what English Wikipedia calls it, to find a photo */
  wiki?: string;
  /** a trip out of town that takes the whole day; it sits in that day's morning */
  day?: boolean;
}
export interface MyPlan { at: string; items: PlanItem[] }
export type Plans = Record<string, MyPlan>;
export const NO_PLANS: Plans = {};
const KEEP_PLANS = 40;
export const MAX_ITEMS = 24;

/** What people can ask for with one tap. */
export const WISHES = ['Slower days', 'Packed days', 'More food', 'Museums', 'Outdoors', 'Nightlife', 'Cheap or free', 'Fewer tourists', 'Rainy day ideas'];

const PARTS = [['morning', 10], ['afternoon', 15], ['evening', 20]] as const;

/** "Friday evening", "Saturday morning"…: every part of a day between arriving and leaving (hours since midnight on day one). */
export function planSlots(depart: string, arrive: number, leave: number): string[] {
  const out: string[] = [];
  for (let day = 0; day * 24 <= leave && day < 9; day++) {
    for (const [part, h] of PARTS) {
      if (day * 24 + h >= arrive && day * 24 + h <= leave) out.push(`${dayName(addDays(depart, day))} ${part}`);
    }
  }
  const once = [...new Set(out)].slice(0, 21);
  return once.length ? once : [`${dayName(depart)} afternoon`];
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Keeps only well-formed stops in slots we asked for, in order, without repeats. */
export function cleanItems(raw: unknown, slots: string[], max = MAX_ITEMS): PlanItem[] {
  const seen = new Set<string>();
  return (Array.isArray(raw) ? raw : [])
    .map((x) => ({ when: text(x?.when, 40), title: text(x?.title, 80), text: text(x?.text, 240) }))
    .filter((x) => {
      const id = x.title.toLowerCase();
      if (!x.title || !slots.includes(x.when) || seen.has(id)) return false;
      seen.add(id);
      return true;
    })
    .sort((a, b) => slots.indexOf(a.when) - slots.indexOf(b.when))
    .slice(0, max);
}

const words = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/ł/gi, 'l').replace(/ø/gi, 'o').replace(/æ/gi, 'ae')
  .toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Does a map's name match the one asked for? Every word of one has to be in the other, and at least half of the longer one. */
export function sameName(asked: string, found: string): boolean {
  const [a, b] = [new Set(words(asked)), new Set(words(found))];
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  return small.size > 0 && [...small].every((w) => big.has(w)) && small.size * 2 >= big.size;
}

/** Reads the spots the server found for each stop. */
export function withSpots(items: PlanItem[], raw: unknown): PlanItem[] {
  const all = (Array.isArray(raw) ? raw : []) as Partial<PlanItem>[];
  return items.map((s) => {
    const r = all.find((x) => x?.title === s.title);
    const named = typeof r?.wiki === 'string' && r.wiki ? { ...s, wiki: r.wiki.slice(0, 100) } : s;
    if (typeof r?.lat === 'number' && typeof r.lon === 'number') return { ...named, lat: r.lat, lon: r.lon };
    return r?.lost === true ? { ...named, lost: true } : named;
  });
}

/** Stops that were in the old plan keep their spot on the map. */
export function keepSpots(next: PlanItem[], known: PlanItem[]): PlanItem[] {
  return next.map((s) => {
    const k = known.find((o) => o.lat != null && o.title.toLowerCase() === s.title.toLowerCase());
    return k ? { when: s.when, title: s.title, text: k.day ? k.text : s.text, lat: k.lat, lon: k.lon, ...(k.wiki ? { wiki: k.wiki } : {}), ...(k.day && s.when.endsWith('morning') ? { day: true } : {}) } : s;
  });
}

/** Days with both a morning and an afternoon to spend: the ones a day trip fits into. */
export const fullDays = (slots: string[]): string[] =>
  [...new Set(slots.map((s) => s.split(' ')[0]))].filter((d) => slots.includes(`${d} morning`) && slots.includes(`${d} afternoon`));

/** Gives a day to a trip out of town. The evening stays as it was. */
export function withDayTrip(items: PlanItem[], day: string, trip: Omit<PlanItem, 'when' | 'day'>, slots: string[]): PlanItem[] {
  const rest = items.filter((s) => s.when !== `${day} morning` && s.when !== `${day} afternoon` && s.title.toLowerCase() !== trip.title.toLowerCase());
  return [...rest, { ...trip, when: `${day} morning`, day: true }].sort((a, b) => slots.indexOf(a.when) - slots.indexOf(b.when));
}

/** A day trip fills its day: nothing else in that morning or afternoon. */
export function clearDayTrips(items: PlanItem[]): PlanItem[] {
  const out = new Set(items.filter((s) => s.day).map((s) => s.when.split(' ')[0]));
  return items.filter((s) => s.day || !out.has(s.when.split(' ')[0]) || s.when.endsWith('evening'));
}

/** Saves one plan, dropping the oldest once there are many. */
export function savePlan(all: Plans, key: string, items: PlanItem[] | null, now = new Date().toISOString()): Plans {
  const rest = Object.entries(all).filter(([k]) => k !== key);
  if (items) rest.push([key, { at: now, items }]);
  return Object.fromEntries(rest.sort((a, b) => (a[1].at < b[1].at ? 1 : -1)).slice(0, KEEP_PLANS));
}
