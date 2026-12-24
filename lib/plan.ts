// A plan for the days away: the parts of each day you're there, and checks on what comes back from the planner.
import { addDays } from './dates';
import { dayName } from './weekend';

export interface PlanItem { when: string; title: string; text: string; lat?: number; lon?: number }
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

/** Stops that were in the old plan keep their spot on the map. */
export function keepSpots(next: PlanItem[], known: PlanItem[]): PlanItem[] {
  return next.map((s) => {
    const k = known.find((o) => o.lat != null && o.title.toLowerCase() === s.title.toLowerCase());
    return k ? { ...s, lat: k.lat, lon: k.lon } : s;
  });
}

/** Saves one plan, dropping the oldest once there are many. */
export function savePlan(all: Plans, key: string, items: PlanItem[] | null, now = new Date().toISOString()): Plans {
  const rest = Object.entries(all).filter(([k]) => k !== key);
  if (items) rest.push([key, { at: now, items }]);
  return Object.fromEntries(rest.sort((a, b) => (a[1].at < b[1].at ? 1 : -1)).slice(0, KEEP_PLANS));
}
