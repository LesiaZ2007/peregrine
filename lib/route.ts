// The line a trip follows across the globe, as plain numbers (no drawing code), so it can be tested.
import { geoInterpolate } from 'd3-geo';
import { haversine } from './geo';
import type { Mode, Trip } from './types';

export type ShapeLeg = { mode: 'train' | 'bus' | 'ferry' | 'local'; coords: [number, number][] };

export interface TripRoute {
  /** [lon, lat] from home to the destination */
  pts: [number, number][];
  /** height above the ground at each point, in globe radii (flights only) */
  lift: number[];
  /** which stretch of `pts` the vehicle travels, as indexes */
  main: [number, number];
  /** true when it follows a real road, track or sea lane (or is a flight, which has none) */
  real: boolean;
}

const EARTH_KM = 6371;

function curve(a: [number, number], b: [number, number], steps: number): [number, number][] {
  const at = geoInterpolate(a, b);
  return Array.from({ length: steps + 1 }, (_, i) => at(i / steps));
}

export function tripRoute(t: Trip, shape?: ShapeLeg[] | null): TripRoute {
  const home: [number, number] = [t.originLon, t.originLat];
  const dest: [number, number] = [t.dest.lon, t.dest.lat];
  const mode: Mode = t.best.mode;

  if (mode === 'flight') {
    // town, airport, airport, town (and sometimes one more hop): only the second stretch is flown
    const way = t.best.path && t.best.path.length >= 4 ? t.best.path : null;
    const from = way ? way[1] : home;
    const to = way ? way[2] : dest;
    const air = curve(from, to, 48);
    const high = Math.min(0.2, (haversine(from[1], from[0], to[1], to[0]) / EARTH_KM) * 0.16);
    const before = way ? [home] : [];
    const after = way ? [...way.slice(3, -1), dest] : [];
    return {
      pts: [...before, ...air, ...after],
      lift: [...before.map(() => 0), ...air.map((_, i) => Math.sin((i / 48) * Math.PI) * high), ...after.map(() => 0)],
      main: [before.length, before.length + 48],
      real: true,
    };
  }

  if (shape?.length) {
    const want = mode === 'train' || mode === 'ferry' ? mode : 'bus';
    const pts: [number, number][] = [home];
    let start = -1;
    let end = -1;
    for (const leg of shape) {
      if (leg.mode === want && start < 0) start = pts.length;
      pts.push(...leg.coords);
      if (leg.mode === want) end = pts.length - 1;
    }
    pts.push(dest);
    return { pts, lift: pts.map(() => 0), main: start < 0 ? [0, pts.length - 1] : [start, end], real: true };
  }
  const pts = curve(home, dest, 32);
  return { pts, lift: pts.map(() => 0), main: [0, 32], real: false };
}

export function routeKm(r: TripRoute): number {
  let km = 0;
  for (let i = 1; i < r.pts.length; i++) km += haversine(r.pts[i - 1][1], r.pts[i - 1][0], r.pts[i][1], r.pts[i][0]);
  return km;
}

/** What to ask /api/shapes for, or null for flights. */
export function shapeUrl(t: Trip): string | null {
  if (t.best.mode === 'flight') return null;
  const p = (lat: number, lon: number) => `${lat.toFixed(3)},${lon.toFixed(3)}`;
  return `/api/shapes?mode=${t.best.mode}&from=${p(t.originLat, t.originLon)}&to=${p(t.dest.lat, t.dest.lon)}`;
}

/** The route laid flat with home on the left, scaled so home to destination is 1000 wide. For the trip page. */
export function flatRoute(r: TripRoute): [number, number][] {
  const lat0 = (r.pts[0][1] + r.pts[r.pts.length - 1][1]) / 2;
  const k = Math.cos((lat0 * Math.PI) / 180);
  // unwrap longitudes so a route over the Pacific stays in one piece
  let last = r.pts[0][0];
  const flat = r.pts.map(([lon, lat], i): [number, number] => {
    let x = lon;
    while (x - last > 180) x -= 360;
    while (last - x > 180) x += 360;
    last = x;
    return [x * k, -lat - (r.lift[i] * 180) / Math.PI];
  });
  const [a, b] = [flat[0], flat[flat.length - 1]];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const turn = -Math.atan2(b[1] - a[1], b[0] - a[0]);
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  return flat.map(([x, y]) => {
    const u = x - a[0];
    const v = y - a[1];
    return [((u * c - v * s) / len) * 1000, ((u * s + v * c) / len) * 1000];
  });
}
