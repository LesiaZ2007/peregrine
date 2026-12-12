import { NextResponse } from 'next/server';
import { busFare } from '@/lib/live';
import { rateLimited } from '@/lib/rateLimit';
import { InputError, shortText } from '@/lib/validate';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;

/** Real FlixBus departures and the cheapest round trip that fits, for one trip. */
export async function GET(req: Request) {
  const limited = await rateLimited(req, 'live');
  if (limited) return limited;
  const q = new URL(req.url).searchParams;
  const n = (k: string) => Number(q.get(k));
  let s: (k: string) => string;
  try {
    s = (k) => shortText(q.get(k), k, false);
    s('fromName'); s('toName');
  } catch (e) {
    return NextResponse.json({ error: 'bad_params', message: e instanceof InputError ? e.message : 'bad_params' }, { status: 400 });
  }
  const query = {
    fromName: s('fromName'), fromLat: n('fromLat'), fromLon: n('fromLon'),
    toName: s('toName'), toLat: n('toLat'), toLon: n('toLon'),
    depart: s('depart'), ret: s('ret'), leaveAfter: s('leaveAfter') || '00:00', backBy: s('backBy') || '23:59',
    overnight: s('overnight') !== '0',
  };
  if (Math.abs(query.fromLat) > 90 || Math.abs(query.toLat) > 90 || Math.abs(query.fromLon) > 180 || Math.abs(query.toLon) > 180) {
    return NextResponse.json({ error: 'bad_params' }, { status: 400 });
  }
  if (!query.fromName || !query.toName || !DAY.test(query.depart) || !DAY.test(query.ret) || !TIME.test(query.leaveAfter) || !TIME.test(query.backBy)
    || [query.fromLat, query.fromLon, query.toLat, query.toLon].some((v) => !Number.isFinite(v))) {
    return NextResponse.json({ error: 'bad_params' }, { status: 400 });
  }
  try {
    return NextResponse.json(await busFare(query));
  } catch (e) {
    return NextResponse.json({ error: 'upstream', message: 'Coach lookup failed. Try again in a moment.' }, { status: 502 });
  }
}
