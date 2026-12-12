import { NextResponse } from 'next/server';
import { rateLimited } from '@/lib/rateLimit';
import { flights, hasSerp, QuotaGuard } from '@/lib/providers/serp';

const IATA = /^[A-Z]{3}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(req: Request) {
  const limited = await rateLimited(req, 'live');
  if (limited) return limited;
  const q = new URL(req.url).searchParams;
  const from = q.get('from') ?? '';
  const to = q.get('to') ?? '';
  const depart = q.get('depart') ?? '';
  const ret = q.get('ret') ?? '';
  if (!IATA.test(from) || !IATA.test(to) || !DAY.test(depart) || !DAY.test(ret)) {
    return NextResponse.json({ error: 'bad_params' }, { status: 400 });
  }
  if (!hasSerp()) return NextResponse.json({ error: 'no_key' }, { status: 503 });
  try {
    // always priced for one adult; the app multiplies for a group
    return NextResponse.json(await flights(from, to, depart, ret));
  } catch (e) {
    if (e instanceof QuotaGuard) return NextResponse.json({ error: 'quota', message: e.message }, { status: 503 });
    console.error('live flights error:', (e as Error).message);
    return NextResponse.json({ error: 'upstream', message: 'Flight lookup failed. Try again in a moment.' }, { status: 502 });
  }
}
