import { NextResponse } from 'next/server';
import { rateLimited } from '@/lib/rateLimit';
import { InputError, shortText } from '@/lib/validate';
import { journeys } from '@/lib/providers/transitous';

const num = (v: string | null) => (v == null || v === '' ? NaN : Number(v));

export async function GET(req: Request) {
  const limited = await rateLimited(req, 'live');
  if (limited) return limited;
  const q = new URL(req.url).searchParams;
  const a: [number, number] = [num(q.get('fromLat')), num(q.get('fromLon'))];
  const b: [number, number] = [num(q.get('toLat')), num(q.get('toLon'))];
  let time = '';
  try {
    time = shortText(q.get('time'), 'time', false);
  } catch (e) {
    return NextResponse.json({ error: 'bad_params', message: e instanceof InputError ? e.message : 'bad_params' }, { status: 400 });
  }
  if ([...a, ...b].some((n) => Math.abs(n) > 180)) return NextResponse.json({ error: 'bad_params' }, { status: 400 });
  if ([...a, ...b].some((n) => !Number.isFinite(n)) || Number.isNaN(Date.parse(time))) {
    return NextResponse.json({ error: 'bad_params' }, { status: 400 });
  }
  try {
    return NextResponse.json({ journeys: await journeys(a, b, new Date(time).toISOString()) });
  } catch (e) {
    return NextResponse.json({ error: 'upstream', message: 'Journey lookup failed. Try again in a moment.' }, { status: 502 });
  }
}
