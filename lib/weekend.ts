// When things happen on a trip: the clock behind the trip page's slider, and names for the plan's stops.
import { addDays, daysBetween, hours, shortDay, weekday } from './dates';
import type { SearchSpec, Trip } from './types';

const DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const dayName = (day: string) => DAY[weekday(day)];

export interface Clock {
  /** hours since midnight on the day you leave: leave home, arrive, leave there, back home */
  at: [number, number, number, number];
  /** from a real timetable, not worked out from your settings */
  known: boolean;
}

export function tripClock(t: Trip, spec: SearchSpec): Clock {
  const x = t.best.times;
  if (x) {
    const h = (iso: string) => daysBetween(t.window.depart, iso.slice(0, 10)) * 24 + hours(iso.slice(11, 16));
    const at: Clock['at'] = [h(x.outDep), h(x.outArr), h(x.inDep), h(x.inArr)];
    if (at.every(Number.isFinite) && at[2] > at[1]) return { at, known: true };
  }
  const go = hours(spec.when.leaveAfter || '09:00');
  const home = daysBetween(t.window.depart, t.window.ret) * 24 + hours(spec.when.backBy || '22:00');
  const leg = t.best.outMin / 60;
  const arrive = go + leg;
  return { at: [go, arrive, Math.max(arrive, home - leg), Math.max(home, arrive)], known: false };
}

/** Slider position (0 to 1) to hours: the first quarter is the way there, the last quarter the way back. */
export function hourAt([a, b, c, d]: Clock['at'], p: number): number {
  if (p < 0.25) return a + (b - a) * p * 4;
  if (p < 0.75) return b + (c - b) * (p - 0.25) * 2;
  return c + (d - c) * (p - 0.75) * 4;
}

export const clockText = (h: number) => {
  const m = (Math.round(h * 60) % 1440 + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

/**
 * Which of a guide's six stops fit these dates, and what to call each. Stops are written as
 * first evening, next morning, afternoon, evening, last morning, last afternoon.
 */
export function planTimes(depart: string, ret: string): { stop: number; when: string }[] {
  const nights = daysBetween(depart, ret);
  if (nights <= 0) return ['Morning', 'Afternoon', 'Evening'].map((when, i) => ({ stop: i + 1, when }));
  const first = dayName(depart);
  const second = dayName(addDays(depart, 1));
  const out = [{ stop: 0, when: `${first} evening` }, { stop: 1, when: `${second} morning` }, { stop: 2, when: `${second} afternoon` }];
  if (nights === 1) return out;
  const third = dayName(addDays(depart, 2));
  return [...out, { stop: 3, when: `${second} evening` }, { stop: 4, when: `${third} morning` }, { stop: 5, when: `${third} afternoon` }];
}

/** "8 to 10 Jan", "30 Jan to 1 Feb", or one day */
export function shortDates(depart: string, ret: string): string {
  const [a, b] = [shortDay(depart), shortDay(ret)].map((x) => x.split(' ').slice(1));
  if (depart === ret) return b.join(' ');
  return `${a[1] === b[1] ? a[0] : a.join(' ')} to ${b.join(' ')}`;
}
