'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { daysBetween, localToday, addDays } from '@/lib/dates';
import { rechoose } from '@/lib/pick';
import { openTrip, type SharedTrip as Shared } from '@/lib/share';
import { DEFAULT_SPEC, DEFAULT_WHEN, normalizeSpec } from '@/lib/spec';
import { EMPTY_IDS, K, useStored } from '@/lib/store';
import type { Destination, HomeBase, SearchResult, SearchSpec, Trip } from '@/lib/types';
import { useTripActions } from '@/lib/useTripActions';
import { dayName, shortDates } from '@/lib/weekend';
import HomeBasePicker from './HomeBasePicker';
import Photo from './Photo';
import TripPage from './TripPage';

interface Props { id: string; dest: Destination | null; dates: { depart: string; ret: string } | null }

async function find(spec: SearchSpec, id: string): Promise<Trip | null> {
  const ask = async (s: SearchSpec) => {
    const r = await fetch('/api/search', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...s, today: localToday() }) });
    const j = (await r.json().catch(() => null)) as (SearchResult & { message?: string }) | null;
    if (!r.ok || !j) throw new Error(j?.message ?? 'The search failed. Please try again.');
    return [...j.trips, ...j.near].find((t) => t.dest.id === id) ?? null;
  };
  const only: SearchSpec = { ...spec, scope: 'places', places: [id], tagsAny: [], tagsNone: [], exclude: [], skipVisited: false, skipBeenCountries: false, abroad: 'any', inSeasonOnly: false, minDistanceKm: 0, maxDistanceKm: 0, limit: 1 };
  const t = (await ask(only)) ?? (await ask({ ...only, budgetTotal: null, budgetTransport: null, maxLegHours: 48, maxTransfers: 9, minHoursThere: 0, modeMaxHours: {}, overnight: true }));
  return t && rechoose(t, spec, spec.sort);
}

/** A trip someone sent: looked up again, so the prices are today's, with their plan. */
export default function SharedTrip({ id, dest, dates }: Props) {
  const router = useRouter();
  const [stored] = useStored<SearchSpec>(K.spec, DEFAULT_SPEC);
  const own = useMemo(() => normalizeSpec(stored), [stored]);
  // undefined until the part behind the # has been read
  const [shared, setShared] = useState<Shared | null | undefined>(undefined);
  const [home, setHome] = useState<HomeBase[] | null>(null);
  const [got, setGot] = useState<{ key: string; trip: Trip | null; error?: string } | null>(null);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let live = true;
    const read = () => void openTrip(window.location.hash.slice(1), localToday()).then((s) => { if (live) { setHome(null); setShared(s); } });
    read();
    window.addEventListener('hashchange', read);
    return () => { live = false; window.removeEventListener('hashchange', read); };
  }, []);

  const past = !!dates && dates.depart < localToday();
  const spec = useMemo<SearchSpec | null>(() => {
    if (shared === undefined) return null;
    const base = shared?.spec ?? own;
    const when = dates && !past ? { ...base.when, kind: 'exact' as const, depart: dates.depart, ret: dates.ret }
      : { ...DEFAULT_WHEN, leaveAfter: base.when.leaveAfter, backBy: base.when.backBy };
    return { ...base, origins: home ?? base.origins, when };
  }, [shared, own, home, dates, past]);
  const key = spec && spec.origins.length ? JSON.stringify([spec, again]) : '';
  useEffect(() => {
    if (!key) return;
    let live = true;
    find((JSON.parse(key) as [SearchSpec])[0], id)
      .then((trip) => live && setGot({ key, trip }), (e: Error) => live && setGot({ key, trip: null, error: e.message }));
    return () => { live = false; };
  }, [key, id]);

  const cur = spec?.currency ?? own.currency;
  const acts = useTripActions(cur);
  const [visited, setVisited] = useStored<string[]>(K.visited, EMPTY_IDS);
  const [wishlist, setWishlist] = useStored<string[]>(K.wishlist, EMPTY_IDS);
  const flip = (l: string[]) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]);
  const close = useCallback(() => router.push('/'), [router]);

  const done = got?.key === key ? got : null;
  const t = done?.trip ?? null;
  // their plan, as long as its days are in this trip
  const plan = useMemo(() => {
    if (!t || !shared?.plan.length) return undefined;
    const days = new Set(Array.from({ length: Math.min(8, daysBetween(t.window.depart, t.window.ret) + 1) }, (_, i) => dayName(addDays(t.window.depart, i))));
    const fit = shared.plan.filter((s) => !/day/.test(s.when) || days.has(s.when.split(' ')[0]));
    return fit.length ? fit : undefined;
  }, [t, shared]);
  const mine = own.origins[0];
  const theirs = shared?.spec?.origins[0];
  const other = mine && theirs && mine.label !== theirs.label;

  if (t && spec) {
    return (
      <TripPage
        trip={t} spec={spec} close={close} plan={plan}
        note={<>
          <span>{past ? `${dates ? `${shortDates(dates.depart, dates.ret)} has passed, so these are the next dates that work.` : ''} ` : ''}Someone shared this trip with you. Prices are from just now.</span>
          {other && (home
            ? <button type="button" onClick={() => setHome(null)}>See it from {theirs.label}</button>
            : <button type="button" onClick={() => setHome(own.origins)}>See it from {mine.label}</button>)}
          {!mine && <Link href="/">Find trips from your own city</Link>}
        </>}
        starred={acts.isStarred(t)} onStar={() => acts.toggleStar(t)} compared={acts.inCompare(t)} onCompare={() => acts.toggleCompare(t)}
        been={visited.includes(id)} onBeen={() => setVisited(flip)} wished={wishlist.includes(id)} onWish={() => setWishlist(flip)}
      />
    );
  }

  const name = dest?.name ?? shared?.place?.name ?? 'this place';
  const asking = shared !== undefined && spec && !spec.origins.length;
  return (
    <div className="page wide place-page">
      <div className="place-hero">
        {dest ? <Photo dest={dest} w={960} className="place-hero-img" /> : <div className="place-hero-img photo photo-none" aria-hidden="true"><span>{name}</span></div>}
        <div className="place-hero-text">
          <h1>{name}</h1>
          <div className="sub">{dest?.country ?? shared?.place?.country}{dates && !past ? `, ${shortDates(dates.depart, dates.ret)}` : ''}</div>
          {dest && <p className="lead">{dest.blurb}</p>}
          {asking ? (
            <><p>Someone shared this trip with you. Where would you leave from?</p><HomeBasePicker value={[]} onChange={setHome} /></>
          ) : done ? (
            <>
              <p role="alert">{done.error ?? `No way to ${name} turned up on those dates.`}</p>
              <div className="row">
                <button type="button" className="btn hot" onClick={() => setAgain((n) => n + 1)}>Try again</button>
                {dest && <Link className="btn lt" href={`/place/${id}`}>Other dates</Link>}
                <Link className="btn lt" href="/">Find other trips</Link>
              </div>
            </>
          ) : <><div className="loading-bar" /><p role="status">Opening the trip and checking today’s prices…</p></>}
        </div>
      </div>
    </div>
  );
}
