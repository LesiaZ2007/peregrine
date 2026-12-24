'use client';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FOOD_LABEL, rates, STAY_LABEL } from '@/lib/costs';
import { GUIDE_IDS } from '@/lib/data/guideIds';
import type { Guide } from '@/lib/data/guides';
import { addDays, monthOf, shortDay } from '@/lib/dates';
import { bearingName, haversine } from '@/lib/geo';
import { guessRange, travelPrice } from '@/lib/guess';
import { hotelLinks } from '@/lib/links';
import { approx, duration, guessAmount, guessText, money } from '@/lib/money';
import { flatRoute, routeKm, tripRoute } from '@/lib/route';
import type { Currency, SearchSpec, Trip } from '@/lib/types';
import { useDialogFocus } from '@/lib/useDialogFocus';
import { useRoutes } from '@/lib/useRoutes';
import { clockText, dayName, hourAt, planTimes, shortDates, tripClock } from '@/lib/weekend';
import CityMap from './CityMap';
import { GuessRange } from './Guess';
import HeroPhoto from './HeroPhoto';
import { LineBadge, MODE_WORD, ModeChain, Sure } from './icons';
import Photo from './Photo';
import { tagName } from './PlanForm';

interface Offer { price: number; airline: string; stops: number; durationMin: number; departTime: string; arriveTime: string; from: string; to: string }
interface BusRide { dep: string; arr: string; priceEur: number; transfers: number; durationMin: number }
interface BusResult { fare: { priceUsd: number; note?: string; link: string } | null; out: BusRide[]; back: BusRide[] }
interface Journey { start: string; end: string; durationMin: number; transfers: number; legs: { mode: string; from: string; to: string; start: string; end: string; line?: string; agency?: string }[] }
type Load<T> = { state: 'idle' | 'loading' | 'done' | 'error'; data?: T; msg?: string };

const time = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso.slice(11, 16) : d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
};

async function getJson<T>(url: string, fallback: string): Promise<T> {
  const r = await fetch(url);
  const j = await r.json();
  if (!r.ok) throw new Error(j.error === 'no_key' ? 'Google fares need a free SerpApi key on the server.' : j.message ?? fallback);
  return j as T;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = (f: number) => f * f * (3 - 2 * f);
const and = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`);
const NO_TRIPS: Trip[] = [];

/** "April to June, September and October" */
export function monthRanges(months: number[]): string {
  const l = [...months].sort((a, b) => a - b);
  const out: string[] = [];
  for (let i = 0; i < l.length; ) {
    let j = i;
    while (l[j + 1] === l[j] + 1) j++;
    if (j - i > 1) out.push(`${MONTHS[l[i] - 1]} to ${MONTHS[l[j] - 1]}`);
    else out.push(...l.slice(i, j + 1).map((m) => MONTHS[m - 1]));
    i = j + 1;
  }
  return and(out);
}

/** The travel price in words: what it is and how much to trust it. */
export function fareWords(t: Trip, cur: Currency): { price: string; trust: string } {
  const o = t.best;
  const range = guessRange(o);
  if (o.noFare) return { price: range ? guessText(...range, cur) : 'No fare found', trust: 'Rough guess, no real fare yet' };
  if (o.source !== 'live') return { price: approx(o.price + (o.extraEst ?? 0), cur), trust: 'Estimated fare' };
  if (o.extraEst) return { price: approx(o.price + o.extraEst, cur), trust: `Real fare plus about ${money(o.extraEst, cur)} to connect` };
  return { price: money(o.price, cur), trust: o.timesUnchecked ? 'Real fare, times not checked' : 'Real fare' };
}

interface Props {
  trip: Trip;
  spec: SearchSpec;
  close: () => void;
  starred: boolean; onStar: () => void;
  compared: boolean; onCompare: () => void;
  been: boolean; onBeen: () => void;
  wished: boolean; onWish: () => void;
  hidden?: boolean; onHide?: () => void;
  /** the other results, for similar places and the arrows */
  others?: Trip[];
  onSwap?: (t: Trip) => void;
  /** asks the assistant */
  onAsk?: (question: string) => void;
  /** where on screen to open out from */
  from?: { x: number; y: number };
  /** shrinking back to the map */
  leaving?: boolean;
  /** something else (the assistant) is using the keyboard */
  busy?: boolean;
}

/** One trip, full screen: the photo and a slider for the weekend, a plan, the way there, costs and similar places. */
export default function TripPage(p: Props) {
  const { trip: t, close, others = NO_TRIPS, onSwap, from, leaving = false, busy = false } = p;
  const ref = useRef<HTMLDivElement>(null);
  const at = others.findIndex((o) => o.key === t.key);
  const step = useCallback((d: number) => {
    if (onSwap && others.length > 1) onSwap(others[(Math.max(0, at) + d + others.length) % others.length]);
  }, [onSwap, others, at]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (busy) return;
      if (e.key === 'Escape') close();
      if (/INPUT|SELECT|TEXTAREA/.test((e.target as HTMLElement).tagName)) return;
      if (e.key === 'ArrowRight') step(1);
      if (e.key === 'ArrowLeft') step(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close, step, busy]);
  useDialogFocus(ref, { trap: !busy });
  useEffect(() => { ref.current?.scrollTo(0, 0); }, [t.key]);
  useEffect(() => {
    document.documentElement.classList.add('has-page');
    return () => document.documentElement.classList.remove('has-page');
  }, []);

  return (
    <div className="tp" role="dialog" aria-modal="true" aria-label={t.dest.name} tabIndex={-1} ref={ref} data-leaving={leaving}
      style={from && { ['--x' as string]: `${from.x}px`, ['--y' as string]: `${from.y}px` }}>
      <Body key={t.key} {...p} others={others} step={onSwap && others.length > 1 ? step : undefined} />
    </div>
  );
}

function Body({ trip: t, spec, close, starred, onStar, compared, onCompare, been, onBeen, wished, onWish, hidden = false, onHide, others = NO_TRIPS, onSwap, onAsk, step }: Props & { step?: (d: number) => void }) {
  const cur = spec.currency;
  const d = t.dest;
  const mode = t.best.mode;
  const word = MODE_WORD[mode];
  const home = t.originLabel;

  /* ---- the weekend slider: moves the vehicle, the light and the dot on the route ---- */
  const clock = useMemo(() => tripClock(t, spec), [t, spec]);
  const ride = useRef<HTMLImageElement>(null);
  const dark = useRef<HTMLDivElement>(null);
  const scrub = useRef<HTMLInputElement>(null);
  const now = useRef<HTMLElement>(null);
  const line = useRef<SVGPathElement>(null);
  const me = useRef<SVGCircleElement>(null);
  const prog = useRef(0);
  const playing = useRef(true);
  const draw = useCallback(() => {
    const r = ride.current;
    const s = scrub.current;
    if (!r || !s) return;
    const f = prog.current;
    const h = hourAt(clock.at, f);
    const wide = r.parentElement!.clientWidth;
    const box = s.parentElement!.getBoundingClientRect();
    const left = s.getBoundingClientRect().left - box.left;
    const w = r.offsetWidth;
    const x = clamp(left + (wide - 2 * left) * f - w / 2, 4, wide - w - 4);
    const hop = f < 0.25 ? f * 4 : f > 0.75 ? (f - 0.75) * 4 : 0;
    const lift = mode === 'flight' ? -Math.sin(clamp(hop) * Math.PI) * Math.min(150, innerHeight * 0.18) : 0;
    r.style.transform = `translate(${x}px,${lift}px) scaleX(${f > 0.75 ? -1 : 1})`;
    dark.current!.style.opacity = `${ease(clamp(0.45 - Math.sin((((h % 24) - 6) / 12) * Math.PI) * 1.7)) * 0.8}`;
    s.value = `${f * 1000}`;
    if (line.current && me.current) {
      const q = line.current.getPointAtLength(line.current.getTotalLength() * (f < 0.25 ? f * 4 : f > 0.75 ? (1 - f) * 4 : 1));
      me.current.setAttribute('cx', `${q.x}`);
      me.current.setAttribute('cy', `${q.y}`);
    }
    const day = dayName(addDays(t.window.depart, Math.floor(h / 24))).slice(0, 3);
    const time = clock.known || (f > 0.25 && f < 0.75) ? `${day} ${clockText(Math.round(h * 12) / 12)}` : day;
    const say = `${time}, ${f < 0.25 ? 'on the way' : f <= 0.75 ? `in ${d.name}` : 'heading home'}`;
    now.current!.textContent = say;
    s.setAttribute('aria-valuetext', say);
  }, [clock, d.name, mode, t.window.depart]);

  useEffect(() => {
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (calm) { playing.current = false; prog.current = 0.42; }
    draw();
    const t0 = performance.now() + 1100;
    let raf = 0;
    const tick = (n: number) => {
      const s = (n - t0) / 1000;
      if (!playing.current || s > 5.9) return;
      if (s > 0) {
        prog.current = s < 2.4 ? 0.25 * ease(s / 2.4) : 0.25 + 0.17 * ease(clamp((s - 2.6) / 3.2));
        draw();
      }
      raf = requestAnimationFrame(tick);
    };
    if (!calm) raf = requestAnimationFrame(tick);
    window.addEventListener('resize', draw);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', draw); };
  }, [draw]);

  /* ---- a hand-written plan and city map, for the places that have one ---- */
  const [guide, setGuide] = useState<Guide | null>(null);
  const [stop, setStop] = useState(-1);
  useEffect(() => {
    if (!GUIDE_IDS.has(d.id)) return;
    let live = true;
    import('@/lib/data/guides').then((m) => live && setGuide(m.GUIDES[d.id] ?? null));
    return () => { live = false; };
  }, [d.id]);
  const plan = useMemo(() => guide && planTimes(t.window.depart, t.window.ret).map((x) => ({ ...guide.plan[x.stop], when: x.when })), [guide, t.window]);
  const nights = t.window.nights;
  const stay = nights === 2 && dayName(t.window.depart) === 'Friday' ? 'weekend' : nights ? `${nights} night${nights === 1 ? '' : 's'}` : 'day';
  const aStay = nights && stay !== 'weekend' ? stay : `a ${stay}`;

  /* ---- the way there ---- */
  const shapeOf = useRoutes(NO_TRIPS, t);
  const shape = shapeOf(t);
  const route = useMemo(() => tripRoute(t, shape), [t, shape]);
  const strip = useMemo(() => {
    const pts = flatRoute(route);
    const xs = pts.map((q) => q[0]);
    const ys = pts.map((q) => q[1]);
    const [x0, y0] = [Math.min(...xs) - 24, Math.min(...ys) - 28];
    return { d: `M${pts.map((q) => q.map((v) => v.toFixed(1)).join(' ')).join('L')}`, box: `${x0} ${y0} ${Math.max(...xs) + 24 - x0} ${Math.max(...ys) + 28 - y0}`, a: pts[0], b: pts[pts.length - 1] };
  }, [route]);
  useEffect(draw, [draw, strip]);
  const caption =
    mode === 'flight' ? `${t.distanceKm.toLocaleString('en-US')} km as the plane flies`
      : route.real ? `About ${Math.round(routeKm(route)).toLocaleString('en-US')} km by ${word}, drawn from the real route`
        : shape === undefined ? 'Finding the real route…' : `${t.distanceKm.toLocaleString('en-US')} km in a straight line. We couldn’t find a mapped route`;
  const fare = fareWords(t, cur);
  const [outDay, backDay] = [shortDay(t.window.depart), shortDay(t.window.ret)];
  const T4 = clock.at.map(clockText);
  const upTo = t.best.hoursThere == null ? 'Up to ' : '';

  /* ---- costs ---- */
  const r = rates(d, spec);
  const c = t.costs;
  const travel = travelPrice(t.best) + (t.best.extraEst ?? 0);
  const rows: [string, number, string, boolean?][] = [
    ['Travel', travel, `${fare.trust}, return by ${word}`, !t.best.noFare && t.best.source === 'live' && !t.best.extraEst],
    ['Bed', c.beds, c.nights ? `${c.nights} night${c.nights === 1 ? '' : 's'}, ${STAY_LABEL[spec.stayStyle]}${spec.stayStyle === 'free' ? '' : `, about ${money(r.bed, cur)} a night`}${t.best.overnight ? '. One night on the move' : ''}` : 'No nights away'],
    ['Food', c.food, `${c.days} day${c.days === 1 ? '' : 's'}, ${FOOD_LABEL[spec.foodStyle]}, about ${money(r.food, cur)} a day`],
    ['Getting around', c.local, `Metro and buses, about ${money(r.local, cur)} a day`],
    ...(spec.includeSights ? [['Sights', c.sights, `One paid thing a day, about ${money(r.sights, cur)}`] as [string, number, string]] : []),
  ];
  const top = Math.max(1, ...rows.map((x) => x[1]));
  const month = monthOf(t.window.depart);

  const alike = useMemo(() => others
    .filter((o) => o.dest.id !== d.id)
    .map((o) => ({ o, both: o.dest.tags.filter((g) => d.tags.includes(g)) }))
    .sort((a, b) => b.both.length - a.both.length || Math.abs(a.o.total - t.total) - Math.abs(b.o.total - t.total))
    .slice(0, 3), [others, d, t.total]);

  /* ---- live checks ---- */
  const [offers, setOffers] = useState<Load<Offer[]>>({ state: 'idle' });
  const [bus, setBus] = useState<Load<BusResult>>({ state: 'idle' });
  const [ground, setGround] = useState<Load<Journey[]>>({ state: 'idle' });
  const fromAir = spec.origins.find((o) => o.label === t.originLabel)?.airports[0];
  const toAir = d.airports[0];
  const hint = t.flightHint;
  const groundOpt = t.options.find((o) => o.mode === 'train' || o.mode === 'bus' || o.mode === 'ferry');
  async function run<T>(set: (l: Load<T>) => void, url: string, fallback: string, pick: (j: unknown) => T) {
    set({ state: 'loading' });
    try {
      set({ state: 'done', data: pick(await getJson(url, fallback)) });
    } catch (e) {
      set({ state: 'error', msg: (e as Error).message });
    }
  }
  const checkFlights = () =>
    run(setOffers, `/api/live/flights?from=${fromAir}&to=${toAir}&depart=${t.window.depart}&ret=${t.window.ret}`, 'Search failed', (j) => (j as { offers: Offer[] }).offers);
  const checkBus = () => {
    const q = new URLSearchParams({
      fromName: t.originLabel, fromLat: String(t.originLat), fromLon: String(t.originLon), toName: d.name, toLat: String(t.dest.lat), toLon: String(t.dest.lon),
      depart: t.window.depart, ret: t.window.ret, leaveAfter: spec.when.leaveAfter, backBy: spec.when.backBy, overnight: spec.overnight ? '1' : '0',
    });
    return run(setBus, `/api/live/bus?${q}`, 'FlixBus lookup failed', (j) => j as BusResult);
  };
  const checkGround = () => {
    const q = new URLSearchParams({ fromLat: String(t.originLat), fromLon: String(t.originLon), toLat: String(t.dest.lat), toLon: String(t.dest.lon), time: `${t.window.depart}T${spec.when.leaveAfter || '08:00'}:00` });
    return run(setGround, `/api/live/ground?${q}`, 'Timetable lookup failed', (j) => (j as { journeys: Journey[] }).journeys);
  };

  const book = t.best.links[0];

  return (
    <>
      <nav className="tp-bar" aria-label="Trip">
        <button type="button" className="btn" onClick={close}>Back</button>
        {step && <>
          <button type="button" className="btn lt" onClick={() => step(-1)} aria-label="Previous place">←</button>
          <button type="button" className="btn lt" onClick={() => step(1)} aria-label="Next place">→</button>
        </>}
        <b ref={now} />
      </nav>

      <div className="tp-hero">
        <HeroPhoto dest={d} />
        <div className="tp-dark" ref={dark} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img ref={ride} className={`tp-ride ${mode}`} src={`/vehicles/side-${mode}.webp`} alt="" onLoad={draw} />
      </div>
      <div className="tp-wk">
        <input type="range" ref={scrub} min={0} max={1000} defaultValue={0} aria-label="Move through the trip"
          onChange={(e) => { playing.current = false; prog.current = Number(e.target.value) / 1000; draw(); }} />
        <div className="tp-trk" aria-hidden="true"><i /><i /><i /></div>
        <div className="tp-tl">
          <div><b>{outDay}{clock.known ? `, ${T4[0]}` : ''}</b><span>leave {home}</span></div>
          <div><b>{upTo}{t.hoursThere} hours in {d.name}</b><span>drag to play the trip</span></div>
          <div><b>{backDay}{clock.known ? `, ${T4[3]}` : ''}</b><span>back home</span></div>
        </div>
      </div>
      {t.nearMiss?.length ? <p className="tp-near">Just outside your settings: {t.nearMiss.join(', ')}</p> : null}

      <header className="tp-in tp-top">
        <div>
          <h2>{d.name}</h2>
          <p className="tp-sub">{d.country}, {t.distanceKm.toLocaleString('en-US')} km {bearingName(t.originLat, t.originLon, d.lat, d.lon)} of {home}</p>
          <p>{d.blurb}</p>
        </div>
        <div className="tp-price">
          <strong>{approx(t.total, cur)}</strong>
          <span>each, everything included{t.best.noFare ? ', with a rough flight guess' : ''}</span>
          {spec.travellers > 1 && <span>{approx(t.total * spec.travellers, cur)} for {spec.travellers} of you</span>}
          <div className="tp-acts">
            {book && <a className="btn hot" href={book.url} target="_blank" rel="noreferrer">Check tickets</a>}
            <button type="button" className="btn lt" aria-pressed={starred} onClick={onStar}>{starred ? '★ Starred' : '☆ Star'}</button>
          </div>
        </div>
        <div className="tp-more">
          <button type="button" aria-pressed={compared} onClick={onCompare}>{compared ? 'In compare' : 'Compare'}</button>
          <button type="button" aria-pressed={wished} onClick={onWish}>{wished ? 'On wishlist' : 'Wishlist'}</button>
          <button type="button" aria-pressed={been} onClick={onBeen}>{been ? 'Been there' : 'I’ve been'}</button>
          {onHide && <button type="button" aria-pressed={hidden} onClick={onHide}>{hidden ? 'Unhide this place' : 'Hide this place'}</button>}
          {!d.adHoc && <Link href={`/place/${d.id}`}>All dates and prices</Link>}
          {starred && <Link href="/trips">Put it on a weekend in Trips</Link>}
        </div>
      </header>

      {plan && guide ? (
        <section className="tp-in tp-plan">
          <div>
            <h3>{nights ? `${aStay[0].toUpperCase()}${aStay.slice(1)}` : 'A day'} in {d.name}</h3>
            <ol>
              {plan.map((s, i) => {
                const far = haversine(d.lat, d.lon, s.lat, s.lon);
                return (
                  <li key={s.title}>
                    <button type="button" className={i === stop ? 'on' : ''} onClick={() => setStop(i)} onFocus={() => setStop(i)} onPointerEnter={(e) => e.pointerType === 'mouse' && setStop(i)}>
                      <i>{i + 1}</i>
                      <span><small>{s.when}</small><b>{s.title}</b>{s.text}{far > 9 && d.id !== 'cinque-terre' && <em> {Math.round(far)} km away</em>}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
            <p className="tp-sm">{guide.note ? `${guide.note} ` : ''}A suggestion to start from. Check opening hours before you go.</p>
          </div>
          <CityMap dest={d} stops={plan} on={stop} setOn={setStop} vehicles={mode === 'train' ? ['train1', 'train2', 'train3'] : [mode]} />
        </section>
      ) : !GUIDE_IDS.has(d.id) && (
        <section className="tp-in">
          <h3>{nights ? `${aStay[0].toUpperCase()}${aStay.slice(1)}` : 'A day'} in {d.name}</h3>
          {d.tags.length > 0 && <p className="tp-good">Good for {and(d.tags.map(tagName))}.</p>}
          {onAsk && <button type="button" className="btn" onClick={() => onAsk(`Plan ${aStay} in ${d.name}, ${d.country} for me, ${t.window.label}. Give me one thing for each morning, afternoon and evening.`)}>Ask for a plan</button>}
        </section>
      )}

      {guide && (
        <section className="tp-in">
          <h3>What you’d see</h3>
          <div className="tp-see">
            {guide.sights.map((s, i) => (
              <figure key={s.name} style={{ ['--r' as string]: s.ratio }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <div><img src={`/guides/${d.id}-${i + 1}.webp`} alt={s.name} loading="lazy" /></div>
                <figcaption><b>{s.name}</b>{s.text}</figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}

      <section className="tp-in tp-two">
        <div>
          <h3>Getting there</h3>
          <svg className="tp-strip" viewBox={strip.box} aria-hidden="true">
            <path className={`s1${route.real ? '' : ' guess'}`} d={strip.d} />
            <path className={`s2 ${mode}`} d={strip.d} ref={line} />
            <circle cx={strip.a[0]} cy={strip.a[1]} r="13" />
            <circle cx={strip.b[0]} cy={strip.b[1]} r="13" />
            <circle className="me" ref={me} r="15" />
          </svg>
          <p className="tp-cap">{caption}</p>
          <div className="tp-leg"><b>{outDay}{clock.known ? ` ${T4[0]}` : ''}<small>{home}</small></b><i /><b>{clock.known ? T4[1] : `about ${duration(t.best.outMin)}`}<small>{clock.known ? d.name : `by ${word}`}</small></b></div>
          <div className="tp-leg"><b>{backDay}{clock.known ? ` ${T4[2]}` : ''}<small>{d.name}</small></b><i /><b>{clock.known ? T4[3] : `about ${duration(t.best.outMin)}`}<small>{clock.known ? home : `by ${word}`}</small></b></div>
          <p className="tp-sm">{fare.price} return. {fare.trust}{clock.known ? ' for these times' : ''}.</p>
        </div>
        <div>
          <h3>What it costs</h3>
          <div className="tp-cost">
            {rows.map(([name, v, why, real]) => (
              <div key={name}>
                <span>{name}</span><i><u style={{ width: `${(v / top) * 100}%` }} /></i><b>{real ? money(v, cur) : approx(v, cur)}</b>
                <small>{why}</small>
              </div>
            ))}
            <div className="sum"><span>Each, all in</span><b>{approx(t.total, cur)}</b></div>
          </div>
          {c.nights > 0 && (
            <p className="tp-sm">Find a bed: {hotelLinks(d.name, d.country, t.window.depart, t.window.ret, spec.travellers, spec.stayStyle).map((l, i) => (
              <span key={l.label}>{i > 0 && ', '}<a href={l.url} target="_blank" rel="noreferrer">{l.label}</a></span>
            ))}</p>
          )}
          {d.months.length > 0 && (
            <>
              <h3 className="next">When to go</h3>
              <div className="tp-mon" aria-hidden="true">
                {MONTHS.map((m, i) => <span key={m} className={`${d.months.includes(i + 1) ? 'g' : ''}${i + 1 === month ? ' n' : ''}`}>{m[0]}</span>)}
              </div>
              <p className="tp-sm">Best in {monthRanges(d.months)}. You’d go in {MONTHS[month - 1]}.</p>
            </>
          )}
        </div>
      </section>

      <section className="tp-in">
        <h3>All the ways there, {shortDates(t.window.depart, t.window.ret)}</h3>
          <table className="ledger ways">
            <thead>
              <tr><th>Mode</th><th>One way</th><th style={{ textAlign: 'right' }}>Return pp</th></tr>
            </thead>
            <tbody>
              {t.options.map((o, oi) => (
                <tr key={`${o.mode}-${oi}`}>
                  <td>
                    <ModeChain option={o} /> {oi === 0 && <span className="flag">best fit</span>}
                    {o.legs && (
                      <ol className="legs">
                        {o.legs.map((l, k) => (
                          <li key={k} data-mode={l.mode}>
                            {l.note}
                            {l.price != null && <> · <b className="mono">{money(l.price, cur)}</b> <span className={`stamp ${l.source === 'live' ? 'live' : 'est'}`}>{l.source === 'live' ? 'live' : 'est.'}</span></>}
                          </li>
                        ))}
                      </ol>
                    )}
                    {o.carrier && !o.noFare && <div>{o.carrier}</div>}
                    {o.note && <div className="muted">{o.note}</div>}
                    <div className="links">
                      {o.noFare ? <span className="muted">Look it up:</span> : o.source === 'estimate' && <span className="muted">Estimate. Real price:</span>}
                      {o.links.map((l) => <a key={l.label} href={l.url} target="_blank" rel="noreferrer">{l.label} ↗</a>)}
                    </div>
                  </td>
                  <td className="mono">
                    {duration(o.outMin)}
                    <div className="muted">{o.transfers ? `${o.transfers} change${o.transfers > 1 ? 's' : ''}` : 'direct'}</div>
                  </td>
                  <td className="num">
                    {o.noFare ? (guessRange(o) ? <><GuessRange low={guessRange(o)![0]} high={guessRange(o)![1]} cur={cur} /><div className="num-note muted">{o.sure?.why}</div></> : <span className="muted">No live fare</span>) : <>
                    {o.source === 'live' || o.priceHigh <= o.price ? money(o.price, cur) : `${money(o.price, cur)}–${money(o.priceHigh, cur).replace(/^\D/, '')}`}
                    <div><span className={`stamp ${o.source === 'live' ? 'live' : 'est'}`}>{o.source === 'live' ? 'live' : 'est.'}</span><Sure sure={o.sure} /></div>
                    {o.sure && <div className="num-note muted">{o.sure.why}</div>}
                    {o.extraEst ? <div className="num-note muted">+ {money(o.extraEst, cur)} <span className="stamp est">est.</span><br />other legs<br /><b className="mono" style={{ color: 'var(--ink)' }}>= {money(o.price + o.extraEst, cur)}</b></div> : null}
                    </>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        {(t.blocked?.length ?? 0) > 0 && (
          <>
            <h4>Also possible, outside your settings</h4>
            <table className="ledger blocked">
              <tbody>
                {t.blocked!.map((b, i) => (
                  <tr key={i}>
                    <td>
                      <ModeChain option={b.option} />
                      <div className="near-why">{b.why}</div>
                      {b.option.legs && <ol className="legs">{b.option.legs.map((l, k) => <li key={k} data-mode={l.mode}>{l.note}{l.price != null && <> · <b className="mono">{money(l.price, cur)}</b></>}</li>)}</ol>}
                      <div className="links">{b.option.links.slice(0, 3).map((l) => <a key={l.label} href={l.url} target="_blank" rel="noreferrer">{l.label} ↗</a>)}</div>
                    </td>
                    <td className="mono">{duration(b.option.outMin)}<div className="muted">{b.option.transfers ? `${b.option.transfers} chg` : 'direct'}</div></td>
                    <td className="num">{b.option.noFare ? (guessRange(b.option) ? <GuessRange low={guessRange(b.option)![0]} high={guessRange(b.option)![1]} cur={cur} /> : <span className="muted">No live fare</span>) : <>{money(b.option.price + (b.option.extraEst ?? 0), cur)}<div><span className={`stamp ${b.option.source === 'live' ? 'live' : 'est'}`}>{b.option.source === 'live' ? 'live' : 'est.'}</span></div></>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </section>

      <section className="tp-in tp-two">
        <div>
          <h3>Check it for real</h3>
          <div className="row">
            {fromAir && toAir && fromAir !== toAir && (
              <button className="btn small" onClick={checkFlights} disabled={offers.state === 'loading'}>
                {offers.state === 'loading' ? 'Asking Google Flights…' : `All airlines ${fromAir} → ${toAir}`}
              </button>
            )}
            {t.options.some((o) => o.mode === 'bus') && (
              <button className="btn small" onClick={checkBus} disabled={bus.state === 'loading'}>
                {bus.state === 'loading' ? 'Asking FlixBus…' : 'Real FlixBus fares'}
              </button>
            )}
            {groundOpt && (
              <button className="btn small" onClick={checkGround} disabled={ground.state === 'loading'}>
                {ground.state === 'loading' ? 'Reading timetables…' : 'Train & coach timetable'}
              </button>
            )}
          </div>
          {offers.state === 'error' && <p className="muted">{offers.msg}</p>}
          {offers.state === 'done' && (
            <div>
              {!offers.data?.length && <p className="muted">No flights found for those dates.</p>}
              {offers.data?.map((o, i) => (
                <div className="offer" key={i}>
                  <span>{o.airline} · {o.stops ? `${o.stops} stop${o.stops > 1 ? 's' : ''}` : 'nonstop'}</span>
                  <b className="mono">{money(o.price, cur)}</b>
                  <span className="mono">{o.from} {o.departTime.slice(11)} → {o.to} {o.arriveTime.slice(11)} · {duration(o.durationMin)}</span>
                  <span className="muted">return, pp</span>
                </div>
              ))}
            </div>
          )}
          {bus.state === 'error' && <p className="muted">{bus.msg}</p>}
          {bus.state === 'done' && bus.data && (
            <div>
              {bus.data.fare ? (
                <p style={{ margin: '0 0 6px' }}>
                  Cheapest return that fits your hours: <b className="mono">{money(bus.data.fare.priceUsd, cur)}</b>{' '}
                  <a href={bus.data.fare.link} target="_blank" rel="noreferrer">Book on FlixBus ↗</a>
                </p>
              ) : (
                <p className="muted" style={{ margin: '0 0 6px' }}>No FlixBus round trip fits your hours on these dates.</p>
              )}
              {([['Out', bus.data.out], ['Back', bus.data.back]] as const).map(([label, list]) =>
                list.length > 0 && (
                  <div key={label} style={{ marginBottom: 6 }}>
                    <span className="caps muted">{label}</span>
                    {list.slice(0, 6).map((ride, i) => (
                      <div className="offer" key={i}>
                        <span className="mono">{ride.dep.slice(11, 16)} → {ride.arr.slice(11, 16)} · {duration(ride.durationMin)}{ride.transfers ? ` · ${ride.transfers} chg` : ''}</span>
                        <b className="mono">€{ride.priceEur.toFixed(2)}</b>
                      </div>
                    ))}
                  </div>
                ),
              )}
            </div>
          )}
          {ground.state === 'error' && <p className="muted">{ground.msg}</p>}
          {ground.state === 'done' && (
            <div style={{ display: 'grid', gap: 10 }}>
              {!ground.data?.length && <p className="muted">No public transport journeys found that day.</p>}
              {ground.data?.map((j, i) => (
                <div className="journey" key={i}>
                  <b className="mono">{time(j.start)} → {time(j.end)} · {duration(j.durationMin)} · {j.transfers} change{j.transfers === 1 ? '' : 's'}</b>
                  {j.legs.filter((l) => l.mode !== 'LOCAL').map((l, k) => (
                    <span key={k} className="mono muted">{time(l.start)} {l.line ?? l.mode.toLowerCase()} {l.agency ? `(${l.agency})` : ''} {l.from} → {l.to}</span>
                  ))}
                </div>
              ))}
              <p className="muted" style={{ fontSize: '0.75rem', margin: 0 }}>
                Timetables: <a href="https://transitous.org/sources/" target="_blank" rel="noreferrer">Transitous</a> (open data). Times are schedules, not fares.
              </p>
            </div>
          )}
          {hint && (
            <>
              <h4>Cheaper flights?</h4>
            <div className="guide">
              {hint.noRealFare ? (
                <span>No live fare came back for these dates (we see Ryanair{spec.live ? ' and Google’s top results' : ''}), so the flight above shows only a rough estimate{hint.low ? <> (<GuessRange low={hint.low} high={hint.high} cur={cur} stamp={false} />)</> : null}. Other airlines may fly it: check them.</span>
              ) : (
                <span>The fare listed is live, but it may not be the whole market. Other airlines could still beat it.</span>
              )}
              {hint.airlines.length > 0 && <span className="muted">Budget airlines to check around here: {hint.airlines.join(', ')}.</span>}
              <span className="row" style={{ gap: 12 }}>
                {hint.links.map((l) => <a key={l.label} href={l.url} target="_blank" rel="noreferrer">{l.label} ↗</a>)}
              </span>
              <span className="muted">
                Tips: flexible dates (±1 day) and nearby airports often save the most. Google Flights’ date grid and Skyscanner’s “whole month” view show it fast.
              </span>
            </div>
            </>
          )}
        </div>
        {t.alts.length > 1 && (
          <div>
            <h3>Other dates</h3>
            <table className="ledger ways">
              <tbody>
                {t.alts.map((a) => (
                  <tr key={a.window.label} style={a.window.label === t.window.label ? { fontWeight: 700 } : undefined}>
                    <td>{a.window.label}</td>
                    <td><LineBadge mode={a.mode} /></td>
                    <td className="num">
                      {a.guess && a.range ? <GuessRange low={a.range[0]} high={a.range[1]} cur={cur} /> : <>{money(a.price, cur)} <span className={`stamp ${a.source === 'live' ? 'live' : 'est'}`}>{a.source === 'live' ? 'live' : 'est.'}</span></>}
                    </td>
                    <td className="num muted">{a.guess ? guessAmount(a.total, cur) : money(a.total, cur)} all in</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {alike.length > 0 && onSwap && (
        <section className="tp-in">
          <h3>If you like {d.name}</h3>
          <div className="tp-sim">
            {alike.map(({ o, both }) => {
              const diff = o.total - t.total;
              return (
                <button type="button" key={o.key} onClick={() => onSwap(o)}>
                  <span className="im">{GUIDE_IDS.has(o.dest.id)
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={`/guides/${o.dest.id}-s.webp`} alt="" loading="lazy" />
                    : <Photo dest={o.dest} w={960} />}</span>
                  <span className="n"><b>{o.dest.name}</b><strong>{approx(o.total, cur)}</strong></span>
                  <span>{both.length ? `Also good for ${and(both.slice(0, 3).map(tagName))}.` : o.dest.blurb}</span>
                  <small>{Math.abs(diff) < 1 ? 'Same price' : `About ${money(Math.abs(diff), cur)} ${diff > 0 ? 'more' : 'less'}`}, {duration(o.best.outMin)} each way by {MODE_WORD[o.best.mode]}</small>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <footer className="tp-in tp-credit">
        {guide ? <>Main photo by {guide.photoBy}. Sights: {guide.sights.map((s) => `${s.name} by ${s.by} (${s.license})`).join('; ')}. All from Wikimedia Commons, resized. </>
          : d.imagePage ? <>Photo from <a href={d.imagePage} target="_blank" rel="noreferrer">Wikipedia / Wikimedia Commons</a>. </> : null}
        Maps and routes © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>, via OSRM and <a href="https://transitous.org/sources/" target="_blank" rel="noreferrer">Transitous</a>. Real fares come from Ryanair, Google Flights and FlixBus. Everything marked ≈ is an estimate from local price levels.
      </footer>
    </>
  );
}
