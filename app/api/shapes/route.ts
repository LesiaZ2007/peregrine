import { NextResponse } from 'next/server';
import { ROUTE_KINDS, routeShape, type RouteKind } from '@/lib/providers/shapes';

/** "43.770,11.256" → [43.77, 11.256], or null */
function point(s: string | null): [number, number] | null {
  const [lat, lon] = (s ?? '').split(',').map(Number);
  if (!s || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return [Math.round(lat * 1000) / 1000, Math.round(lon * 1000) / 1000];
}

/** The real line one ground trip follows, for the map: /api/shapes?mode=train&from=43.77,11.26&to=41.9,12.5 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const mode = q.get('mode') as RouteKind;
  const from = point(q.get('from'));
  const to = point(q.get('to'));
  if (!from || !to || !ROUTE_KINDS.includes(mode)) return NextResponse.json({ shape: null }, { status: 400 });
  try {
    const shape = await routeShape(mode, from, to);
    return NextResponse.json({ shape }, { headers: { 'cache-control': 'public, max-age=86400, s-maxage=604800' } });
  } catch {
    // the map falls back to a plain dashed line; try again later
    return NextResponse.json({ shape: null }, { headers: { 'cache-control': 'no-store' } });
  }
}
