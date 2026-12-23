import { NextResponse } from 'next/server';
import { monthOf, tripWindows } from '@/lib/dates';
import { rateLimited } from '@/lib/rateLimit';
import { InputError, cleanSpec, trustedToday } from '@/lib/validate';
import { busFare, gatherFlights, pool } from '@/lib/live';
import { hasSerp, quota } from '@/lib/providers/serp';
import { applyGroundFare, planLive, runSearch, scoreTrips, sortTrips } from '@/lib/search';

/** How many top results get real FlixBus prices fetched per search. */
const BUS_ENRICH = 16;
/** Outgoing requests one FlixBus price can take: destination city lookup + two ride searches. */
const BUS_REQUESTS = 3;

/**
 * Optional cap on outgoing requests per search (set MAX_SUBREQUESTS where the host limits them,
 * e.g. 50 on Cloudflare's free Workers plan). Unset means no cap.
 */
function busLimit(flightRequests: number): number {
  const max = Number(process.env.MAX_SUBREQUESTS);
  if (!Number.isFinite(max) || max <= 0) return BUS_ENRICH;
  // leave room for the flight calls, the SerpApi quota check and the home-base city lookup
  const left = max - flightRequests - (hasSerp() ? 1 : 0) - 1;
  return Math.max(0, Math.min(BUS_ENRICH, Math.floor(left / BUS_REQUESTS)));
}

/** Total time one search may take; after that it returns what it has, with a note. */
const SEARCH_BUDGET_MS = 20_000;

export async function POST(req: Request) {
  const limited = await rateLimited(req, 'search');
  if (limited) return limited;
  try {
    return await search(req);
  } catch (e) {
    if (e instanceof InputError) return NextResponse.json({ error: 'bad_params', message: e.message }, { status: 400 });
    console.error('search error:', (e as Error).message);
    return NextResponse.json({ error: 'server', message: 'The search failed. Please try again.' }, { status: 500 });
  }
}

async function search(req: Request) {
  const started = Date.now();
  const until = started + SEARCH_BUDGET_MS;
  const raw = await req.json().catch(() => null);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new InputError('Send the search settings as a JSON object.');
  const today = trustedToday((raw as { today?: unknown }).today);
  const spec = cleanSpec(raw, today);
  const windows = tripWindows(spec.when, today);
  const plan = planLive(spec, windows);
  if ((raw as { demo?: unknown }).demo === true) {
    plan.google = [];
  }
  const { fares, stats } = await gatherFlights(plan, until);
  const busMax = busLimit(plan.ryanair.length + (hasSerp() ? plan.google.length : 0));
  const result = runSearch(spec, { flights: fares, today });
  // swap estimated coach fares for real FlixBus fares on the leading results
  if (spec.modes.bus && result.trips.length) {
    const targets = result.trips.filter((t) => t.options.some((o) => o.mode === 'bus' && o.source === 'estimate')).slice(0, busMax);
    const got = await pool(targets, 6, (t) =>
      busFare({
        fromName: t.originLabel, fromLat: t.originLat, fromLon: t.originLon,
        toName: t.dest.name, toLat: t.dest.lat, toLon: t.dest.lon,
        depart: t.window.depart, ret: t.window.ret, leaveAfter: spec.when.leaveAfter, backBy: spec.when.backBy,
        overnight: spec.overnight, minHoursThere: spec.minHoursThere, maxLegHours: spec.maxLegHours,
      }, until),
      until,
    );
    let failed = 0;
    const dropped = new Set<string>();
    got.forEach((g, i) => {
      if (g.status === 'rejected') { failed++; return; }
      const bus = targets[i].options.find((o) => o.mode === 'bus');
      if (g.value.fare) {
        // with the real price or times nothing fits any more: the trip isn't one to suggest
        if (!applyGroundFare(targets[i], g.value.fare, spec)) dropped.add(targets[i].key);
      }
      else if (bus) bus.note = 'no FlixBus service that fits; other coach lines may run, check the links';
    });
    if (failed && Date.now() <= until) stats.errors.push('FlixBus prices could not be fetched for some places.');
    result.trips = result.trips.filter((t) => !dropped.has(t.key));
    scoreTrips(result.trips, spec, monthOf(windows[0]?.depart ?? today));
    sortTrips(result.trips, spec.sort);
  }

  if (stats.partial || Date.now() > until) result.notes.push('The search ran out of time, so some live prices are missing. Search again for more.');
  result.live = { used: fares.length > 0, calls: stats.calls, cached: stats.cached, errors: stats.errors };
  if (spec.modes.flight && !fares.length) result.notes.push('No live flight fares came back for these dates, so flights show only a rough estimate. Check the flight links on a place.');
  if (spec.live && !hasSerp()) result.notes.push('Google flight fares are off (no SerpApi key); Ryanair fares are still live.');
  return NextResponse.json({ ...result, quota: await quota() });
}
