'use client';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { openSearch, packSearch, searchUrl } from '@/lib/share';
import { DEFAULT_SPEC, normalizeSpec } from '@/lib/spec';
import Link from 'next/link';
import { rechoose, travelCost } from '@/lib/pick';
import { localToday, shortDay } from '@/lib/dates';
import { chatContext } from '@/lib/brief';
import { money, toUsd } from '@/lib/money';
import { EMPTY_IDS, EMPTY_PRESETS, K, useStored, type SavedPreset } from '@/lib/store';
import { DEMO_SPEC } from '@/lib/demo';
import { useTripActions } from '@/lib/useTripActions';
import { MODES, type SearchResult, type SearchSpec, type SortKey, type Trip } from '@/lib/types';
import type { Idea } from '@/lib/ideas';
import { useRoutes } from '@/lib/useRoutes';
import ChatDock from './ChatDock';
import Globe, { type GlobeRef } from './globe/Globe';
import HomeBasePicker from './HomeBasePicker';
import Ideas from './Ideas';
import { MODE_WORD } from './icons';
import { SORT, tagName, type CatalogEntry, type CountryEntry, type SecId } from './PlanForm';
import Settings from './Settings';
import ShareButton from './ShareButton';
import TripPage from './TripPage';
import TripRow from './TripRow';

type Res = SearchResult & { quota: { left: number; total: number } | null };

const NARROW = '(max-width: 900px)';
const NONE: Trip[] = [];

export default function Planner({ catalog, countries, hasLive, ideas, demo = false }: { ideas?: Idea[][]; catalog: CatalogEntry[]; countries: CountryEntry[]; hasLive: boolean; demo?: boolean }) {
  const [stored, setStored] = useStored<SearchSpec>(K.spec, demo ? DEMO_SPEC : DEFAULT_SPEC, demo);
  const [visited, setVisited] = useStored<string[]>(K.visited, EMPTY_IDS, demo);
  const [wishlist, setWishlist] = useStored<string[]>(K.wishlist, EMPTY_IDS, demo);
  const [beenCc] = useStored<string[]>(K.countries, EMPTY_IDS, demo);
  const ccOf = useMemo(() => new Map(catalog.map((c) => [c.id, c.cc])), [catalog]);
  const beenCountries = useMemo(() => [...new Set([...beenCc, ...visited.map((id) => ccOf.get(id)).filter((x): x is string => !!x)])], [beenCc, visited, ccOf]);
  const [presets, setPresets] = useStored<SavedPreset[]>(K.presets, EMPTY_PRESETS, demo);
  const [own, setOwn] = useStored<SearchSpec | null>(K.own, null, demo);
  const [sent, setSent] = useState<'ok' | 'bad' | null>(null);
  const spec = useMemo(() => normalizeSpec(stored), [stored]);
  const acts = useTripActions(spec.currency, demo);

  const [res, setRes] = useState<Res | null>(null);
  const [ranFor, setRanFor] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hot, setHot] = useState<string | null>(null);
  const [open, setOpen] = useState<Trip | null>(null);
  const booted = useRef(false);
  const [chatOpen, setChatOpen] = useState(false);

  // one screen on top of the map at a time; the back button closes it
  const [drawer, setDrawer] = useState<{ sec: SecId | null } | null>(null);
  const [from, setFrom] = useState<{ x: number; y: number }>();
  const [leaving, setLeaving] = useState(false);
  const globe = useRef<GlobeRef>(null);
  const diving = useRef(false);
  const leaveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pushScreen = () => { if (!window.history.state?.pgScreen) window.history.pushState({ pgScreen: true }, '', window.location.href); };
  const back = useCallback(() => {
    if (window.history.state?.pgScreen) window.history.back();
    else window.dispatchEvent(new PopStateEvent('popstate'));
  }, []);
  useEffect(() => {
    const onPop = () => {
      setDrawer(null);
      setLeaving(true);
      globe.current?.surface();
      clearTimeout(leaveTimer.current);
      leaveTimer.current = setTimeout(() => { setOpen(null); setLeaving(false); }, 650);
    };
    window.addEventListener('popstate', onPop);
    return () => { window.removeEventListener('popstate', onPop); clearTimeout(leaveTimer.current); };
  }, []);
  const openTrip = useCallback(async (t: Trip) => {
    if (diving.current) return;
    diving.current = true;
    setHot(t.key);
    const at = await globe.current?.dive(t.key);
    diving.current = false;
    clearTimeout(leaveTimer.current);
    setLeaving(false);
    setFrom(at);
    setOpen(t);
    pushScreen();
  }, []);
  const swapTrip = useCallback((t: Trip) => { setOpen(t); setHot(t.key); void globe.current?.dive(t.key); }, []);
  const openSettings = (sec: SecId | null) => { setDrawer({ sec }); pushScreen(); };

  const set = useCallback((patch: Partial<SearchSpec>) => setStored((s) => ({ ...normalizeSpec(s), ...patch })), [setStored]);

  const run = useCallback(async (s: SearchSpec) => {
    if (!s.origins.length) return;
    setLoading(true);
    setError(null);
    try {
      const body = { ...s, visited, wishlist, beenCountries, ...(demo ? { demo: true } : {}) };
      const r = await fetch('/api/search', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, today: localToday() }) });
      if (!r.ok) {
        const j = (await r.json().catch(() => null)) as { message?: string } | null;
        throw new Error(j?.message ?? `Search failed (${r.status})`);
      }
      setRes((await r.json()) as Res);
      setRanFor(JSON.stringify({ ...s, sort: 'score', currency: 'USD' }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [visited, wishlist, beenCountries, demo]);

  // first load: a shared link (?s=) wins over what's stored on this device
  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    const shared = new URLSearchParams(window.location.search).get('s');
    const fromLink = shared ? openSearch(shared, localToday()) : null;
    // read the device's settings directly: on the first render the stored value isn't hydrated yet
    let saved: SearchSpec | null = null;
    try {
      const raw = localStorage.getItem(K.spec);
      saved = raw ? normalizeSpec(JSON.parse(raw)) : null;
    } catch { /* private mode */ }
    const first = fromLink ?? (saved?.origins.length ? saved : null);
    if (fromLink) {
      // keep the visitor's own settings safe, unless an earlier link already did
      if (saved?.origins.length && packSearch(saved) !== packSearch(fromLink)) setOwn((o) => o ?? saved);
      setStored(fromLink);
    }
    if (shared) {
      setTimeout(() => setSent(fromLink ? 'ok' : 'bad'), 0);
      window.history.replaceState(window.history.state, '', window.location.pathname);
    }
    if (first) {
      setTimeout(() => run(first), 0);
    }
  }, [run, setStored, setOwn]);

  // sorting is instant and client-side, so it doesn't make results "stale"
  const sansSort = (x: SearchSpec) => JSON.stringify({ ...x, sort: 'score', currency: 'USD' });
  const stale = res && ranFor !== sansSort(spec);
  const trips = useMemo(() => {
    const by: Record<SortKey, (t: Trip) => number> = {
      score: (t) => -t.score, total: (t) => t.total, price: (t) => travelCost(t.best), time: (t) => t.best.outMin,
      hoursThere: (t) => -t.hoursThere, distance: (t) => t.distanceKm,
    };
    // the way each trip leads with follows the sort, so "cheapest" really shows the cheapest way
    return (res?.trips ?? []).map((t) => rechoose(t, spec, spec.sort)).sort((a, b) => by[spec.sort](a) - by[spec.sort](b) || a.total - b.total);
  }, [res, spec]);
  const near = res?.near ?? NONE;
  const [showNear, setShowNear] = useState(false);
  const lit = hot ?? trips[0]?.key ?? null;
  const litTrip = useMemo(() => trips.find((t) => t.key === lit) ?? near.find((t) => t.key === lit) ?? null, [trips, near, lit]);
  const shapeOf = useRoutes(trips, litTrip);
  const didDemoRun = useRef(false);
  useEffect(() => {
    if (!demo || didDemoRun.current) return;
    didDemoRun.current = true;
    void run(DEMO_SPEC);
  }, [demo, run]);
  const cur = spec.currency;

  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const search = (s: SearchSpec) => { setHot(null); void run(s); };

  /* phones: the place just under the map is the one lit on it */
  const quiet = useRef(0);
  useEffect(() => {
    let raf = 0;
    const onScroll = () => {
      if (raf || !window.matchMedia(NARROW).matches || document.documentElement.classList.contains('has-page')) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (performance.now() < quiet.current) return;
        const line = (document.querySelector('.home-map')?.getBoundingClientRect().bottom ?? 0) + 70;
        const rows = [...document.querySelectorAll<HTMLElement>('.home-list .r')];
        const row = rows.find((r) => r.getBoundingClientRect().bottom > line);
        if (row?.dataset.key && window.scrollY > 40) setHot(row.dataset.key);
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); cancelAnimationFrame(raf); };
  }, []);
  /** a click opens a pin; on a touch screen the first tap lights it and brings its row up */
  const pick = (key: string) => {
    const t = trips.find((x) => x.key === key) ?? near.find((x) => x.key === key);
    if (!t) return;
    if (hot === key || window.matchMedia('(hover: hover)').matches) return void openTrip(t);
    quiet.current = performance.now() + 900;
    setHot(key);
    document.querySelector(`.r[data-key="${CSS.escape(key)}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };

  const w = spec.when;
  const pickedModes = MODES.filter((m) => spec.modes[m]);
  const says: [SecId, string, string][] = [
    ['from', 'From', spec.origins.map((o) => o.label).join(' or ') || 'somewhere'],
    ['when', '', w.kind === 'exact' && w.depart ? `${shortDay(w.depart)}${w.ret ? ` to ${shortDay(w.ret)}` : ''}` : w.kind === 'window' ? `${w.nightsMin} to ${w.nightsMax} nights` : w.weekendsAhead === 1 ? 'next weekend' : `the next ${w.weekendsAhead} weekends`],
    ['money', '', spec.budgetTotal != null ? `under ${money(spec.budgetTotal, cur)} all in` : spec.budgetTransport != null ? `under ${money(spec.budgetTransport, cur)} travel` : 'any budget'],
    ['how', 'by', pickedModes.length >= 5 ? 'any way' : pickedModes.map((m) => MODE_WORD[m]).join(' or ') || 'nothing yet'],
    ['where', 'for', spec.tagsAny.length ? spec.tagsAny.slice(0, 2).map(tagName).join(' or ') + (spec.tagsAny.length > 2 ? ' and more' : '') : spec.scope === 'anywhere' ? 'anything good' : 'places you picked'],
  ];
  const others = useMemo(() => (open && near.some((t) => t.key === open.key) ? [open, ...trips] : trips), [open, near, trips]);
  const row = (t: Trip) => (
    <TripRow key={t.key} trip={t} cur={cur} lit={lit === t.key} onLit={() => setHot(t.key)} open={() => void openTrip(t)}
      starred={acts.isStarred(t)} onStar={() => acts.toggleStar(t)} compared={acts.inCompare(t)} onCompare={() => acts.toggleCompare(t)} />
  );

  return (
    <main className="home">
      <div className="home-left">
        <div className="home-hd">
          {demo && <p className="home-demo">This is a demo. Nothing here is saved. <Link href="/">Plan your own</Link> or <a href="https://lastivka.dev/guide/peregrine/" rel="noopener">read about it</a>.</p>}
          <h1>{w.kind === 'weekends' ? 'Where to this weekend?' : 'Where to next?'}</h1>
          {spec.origins.length > 0 ? (
            <>
              <p className="ask">
                {says.map(([sec, pre, text], i) => (
                  <Fragment key={sec}>{pre && `${pre} `}<button type="button" onClick={() => openSettings(sec)}>{text}</button>{i === says.length - 1 ? '.' : ', '}</Fragment>
                ))}
              </p>
              <div className="home-bar">
                <button type="button" className="btn" onClick={() => openSettings(null)}>All settings</button>
                {!demo && <ShareButton className="btn lt" title="A trip search on Peregrine" link={() => searchUrl(window.location.origin, spec)} tells="It has your search settings and starting city, not the places you’ve been or wished for." />}
                <label><span>Sort by</span>
                  <select className="input" aria-label="Sort by" value={spec.sort} onChange={(e) => { setHot(null); set({ sort: e.target.value as SortKey }); }}>
                    {(Object.keys(SORT) as SortKey[]).map((k) => <option key={k} value={k}>{SORT[k]}</option>)}
                  </select>
                </label>
              </div>
            </>
          ) : (
            <div className="home-start">
              <p>Say where you live. You’ll get trains, coaches, flights and ferries to places worth a weekend, with the whole cost added up.</p>
              <HomeBasePicker value={spec.origins} onChange={(origins) => { const next = { ...spec, origins }; setStored(next); search(next); }} />
              <button type="button" className="btn lt" onClick={() => openSettings(null)}>All settings</button>
              <Link href="/demo">Look at a demo first</Link>
            </div>
          )}
        </div>
        <div className="home-list" aria-busy={loading}>
          {own && <p className="home-say sent">You’re looking at a search someone shared. <button type="button" onClick={() => { const back = normalizeSpec(own); setStored(back); setOwn(null); setSent(null); search(back); }}>Back to my search</button> or <button type="button" onClick={() => { setOwn(null); setSent(null); }}>keep this one</button>.</p>}
          {!own && sent === 'ok' && <p className="home-say sent">Someone shared this search with you. Change anything you like, starting with where you leave from.</p>}
          {sent === 'bad' && <p className="home-say sent" role="alert">That link is broken or cut short. Ask for it again, or start your own search.</p>}
          {loading && <><div className="loading-bar" /><p className="home-say" role="status">Checking trains, coaches, flights and ferries…</p></>}
          {loading && !trips.length && Array.from({ length: 4 }, (_, i) => <div className="r r-wait" key={i} aria-hidden="true"><div className="r-im" /><div className="r-tx"><u /><u /><u /><u /></div></div>)}
          {!spec.origins.length && !loading && ideas && <Ideas months={ideas} />}
          {!loading && stale && <p className="home-say stale">Settings changed. <button type="button" onClick={() => search(spec)}>Search again</button></p>}
          {error && <p className="home-say" role="alert">Something went wrong: {error} <button type="button" onClick={() => search(spec)}>Try again</button></p>}
          {res && !loading && !trips.length && (
            <p className="home-say">Nothing fits those settings. Try a bigger budget, a longer journey or fewer hours there. <button type="button" onClick={() => openSettings(null)}>Change settings</button></p>
          )}
          {trips.map(row)}
          {near.length > 0 && (
            <div className="home-near">
              <div><h2>Just outside your settings</h2><span>{near.length} place{near.length === 1 ? '' : 's'}, gray on the map</span></div>
              <button type="button" className="btn lt" aria-expanded={showNear} onClick={() => setShowNear((v) => !v)}>{showNear ? 'Hide' : 'Show'}</button>
            </div>
          )}
          {showNear && near.map(row)}
          {res && (
            <div className="home-notes">
              <p>{res.considered} places checked over {res.windows.length} date{res.windows.length === 1 ? '' : 's'}, with {res.live.calls + res.live.cached} live fare lookups. ≈ marks an estimate.</p>
              {[...res.notes, ...res.live.errors].map((n) => <p key={n}>{n}</p>)}
            </div>
          )}
        </div>
      </div>
      <div className="home-map">
        <Globe ref={globe} origins={spec.origins} trips={trips} near={near} shapeOf={shapeOf} lit={lit} follow={hot != null} setHot={setHot} pick={pick} cur={cur} />
      </div>

      {drawer && (
        <Settings
          spec={spec} set={set} setAll={setStored} catalog={catalog} countries={countries} quota={res?.quota ?? null} hasLive={hasLive} start={drawer.sec}
          presets={presets} savePreset={(name) => setPresets((p) => [...p.filter((x) => x.name !== name), { id: `${Date.now()}`, name, spec }])}
          done={loading ? 'Searching…' : !res || stale ? 'Find trips' : `Show ${trips.length} place${trips.length === 1 ? '' : 's'}`}
          onDone={() => { if (!loading && (!res || stale)) search(spec); back(); }}
          close={back}
        />
      )}

      {open && (
        <TripPage
          trip={open} spec={spec} close={back} from={from} leaving={leaving} busy={chatOpen} others={others} onSwap={swapTrip} demo={demo}
          starred={acts.isStarred(open)} onStar={() => acts.toggleStar(open)}
          compared={acts.inCompare(open)} onCompare={() => acts.toggleCompare(open)}
          been={visited.includes(open.dest.id)} onBeen={() => setVisited((v) => toggle(v, open.dest.id))}
          wished={wishlist.includes(open.dest.id)} onWish={() => setWishlist((v) => toggle(v, open.dest.id))}
          hidden={spec.exclude.includes(open.dest.id)}
          onHide={() => {
            const next = normalizeSpec({ ...spec, exclude: toggle(spec.exclude, open.dest.id) });
            setStored(next);
            back();
            search(next);
          }}
        />
      )}

      {acts.compare.length > 0 && !open && !drawer && (
        <div className="cmp-tray" role="status">
          <span>{acts.compare.length} to compare</span>
          <Link className="btn hot" href="/compare">Compare</Link>
          <button type="button" className="btn" onClick={() => acts.setCompare([])}>Clear</button>
        </div>
      )}

      {!drawer && (
        <ChatDock
          open={chatOpen} onOpenChange={setChatOpen}
          context={() => chatContext({ spec, results: open ? [open, ...trips.filter((t) => t.key !== open.key)] : trips, near, starred: acts.starred.map((s) => s.trip), compare: acts.compare, page: open ? `trip page for ${open.dest.name}` : 'planner' })}
          prompts={open
            ? [`Plan my time in ${open.dest.name}`, `Is ${open.dest.name} good value next to my other results?`, `What should I eat in ${open.dest.name}?`]
            : ['Which of my top results is the best value and why?', 'Compare the places in my compare list', 'Find me somewhere with a beach under 150 all in', 'What could I do this weekend without flying?']}
          onApply={(raw) => {
            const patch = { ...raw };
            for (const k of ['budgetTotal', 'budgetTransport'] as const) { const v = patch[k]; if (typeof v === 'number') patch[k] = Math.round(toUsd(v, cur)); }
            const next = normalizeSpec({ ...spec, ...patch, when: { ...spec.when, ...(patch.when ?? {}) }, modes: { ...spec.modes, ...(patch.modes ?? {}) }, weights: { ...spec.weights, ...(patch.weights ?? {}) } });
            setStored(next);
            if (open) back();
            setChatOpen(false);
            search(next);
          }}
        />
      )}
    </main>
  );
}
