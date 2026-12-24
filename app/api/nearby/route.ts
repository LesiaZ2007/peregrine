import { NextResponse } from 'next/server';
import { nearby } from '@/lib/nearby';

/** Places close enough for a day trip, from our own list. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const [lat, lon] = [q.get('lat'), q.get('lon')].map((v) => (v ? Number(v) : NaN));
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) return NextResponse.json({ error: 'bad_params', message: 'Say where to look.' }, { status: 400 });
  return NextResponse.json({ places: nearby(lat, lon, q.get('id')?.slice(0, 60)) }, { headers: { 'cache-control': 'public, max-age=86400' } });
}
