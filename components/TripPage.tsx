'use client';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { FOOD_LABEL, rates, STAY_LABEL } from '@/lib/costs';
import { GUIDE_IDS } from '@/lib/data/guideIds';
import type { Guide } from '@/lib/data/guides';
import { addDays, monthOf, shortDay } from '@/lib/dates';
import { bearingName, haversine } from '@/lib/geo';
import { guessRange, travelPrice } from '@/lib/guess';
import { hotelLinks } from '@/lib/links';
import { approx, duration, guessAmount, guessText, money } from '@/lib/money';
import type { PlanItem } from '@/lib/plan';
import { tripUrl } from '@/lib/share';
import type { Currency, SearchSpec, Trip } from '@/lib/types';
import { useDialogFocus } from '@/lib/useDialogFocus';
import { clockText, dayName, hourAt, planTimes, shortDates, tripClock } from '@/lib/weekend';
import HeroPhoto from './HeroPhoto';
import { MODE_WORD, ModeIcon } from './icons';
import Photo from './Photo';
import { tagName } from './PlanForm';
import ShareButton from './ShareButton';
import TripPlan from './TripPlan';
import WaysThere from './WaysThere';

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
  /** the demo page keeps nothing */
  demo?: boolean;
  /** the plan that came with a shared link, and a line about it */
  plan?: PlanItem[];
  note?: ReactNode;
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

function Body({ trip: t, spec, close, starred, onStar, compared, onCompare, been, onBeen, wished, onWish, hidden = false, onHide, others = NO_TRIPS, onSwap, demo, step, plan, note }: Props & { step?: (d: number) => void }) {
  const cur = spec.currency;
  const d = t.dest;
  const mode = t.best.mode;
  const word = MODE_WORD[mode];
  const home = t.originLabel;

  /* ---- the weekend slider: moves the vehicle and the light ---- */
  const clock = useMemo(() => tripClock(t, spec), [t, spec]);
  const ride = useRef<HTMLImageElement>(null);
  const dark = useRef<HTMLDivElement>(null);
  const scrub = useRef<HTMLInputElement>(null);
  const now = useRef<HTMLElement>(null);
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
  useEffect(() => {
    if (!GUIDE_IDS.has(d.id)) return;
    let live = true;
    import('@/lib/data/guides').then((m) => live && setGuide(m.GUIDES[d.id] ?? null));
    return () => { live = false; };
  }, [d.id]);
  const nights = t.window.nights;
  const stay = nights === 2 && dayName(t.window.depart) === 'Friday' ? 'weekend' : nights ? `${nights} night${nights === 1 ? '' : 's'}` : 'day';
  const aStay = nights && stay !== 'weekend' ? stay : `a ${stay}`;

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
  const lowest = Math.min(...t.alts.map((a) => a.total));

  const alike = useMemo(() => others
    .filter((o) => o.dest.id !== d.id)
    .map((o) => ({ o, both: o.dest.tags.filter((g) => d.tags.includes(g)) }))
    .sort((a, b) => b.both.length - a.both.length || Math.abs(a.o.total - t.total) - Math.abs(b.o.total - t.total))
    .slice(0, 3), [others, d, t.total]);

  const book = t.best.links[0];
  const stops = useRef<PlanItem[]>([]);
  const tell = useCallback((l: PlanItem[]) => { stops.current = l; }, []);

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

      {note && <div className="tp-note">{note}</div>}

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
            {!demo && <ShareButton className="btn lt" title={`${d.name}, ${shortDates(t.window.depart, t.window.ret)}`} link={() => tripUrl(window.location.origin, t, spec, stops.current)}
              tells={`It has these dates, your plan, your travel settings and your starting city (${home}).`} />}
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

      <TripPlan shared={plan} tell={tell} trip={t} spec={spec} clock={clock} guide={guide} demo={demo} month={MONTHS[month - 1]}
        heading={`${nights ? `${aStay[0].toUpperCase()}${aStay.slice(1)}` : 'A day'} in ${d.name}`}
        goodFor={d.tags.length ? `${d.name} is good for ${and(d.tags.map(tagName))}.` : `Say what you like and get a plan for ${d.name}.`} />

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

      <WaysThere trip={t} spec={spec} />

      <section className="tp-in tp-two">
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
        </div>
        <div>
          {d.months.length > 0 && (
            <>
              <h3>When to go</h3>
              <div className="tp-mon" aria-hidden="true">
                {MONTHS.map((m, i) => <span key={m} className={`${d.months.includes(i + 1) ? 'g' : ''}${i + 1 === month ? ' n' : ''}`}>{m[0]}</span>)}
              </div>
              <p className="tp-sm">Best in {monthRanges(d.months)}. You’d go in {MONTHS[month - 1]}.</p>
            </>
          )}
          {t.alts.length > 1 && (
            <>
              <h3 className={d.months.length ? 'next' : ''}>Other dates</h3>
              <ul className="tp-alts">
                {t.alts.map((a) => (
                  <li key={a.window.label} className={a.window.label === t.window.label ? 'this' : ''}>
                    <ModeIcon mode={a.mode} />
                    <span><b>{shortDates(a.window.depart, a.window.ret)}</b>
                      <small>{a.guess && a.range ? guessText(...a.range, cur) : a.source === 'live' ? money(a.price, cur) : approx(a.price, cur)} by {MODE_WORD[a.mode]}{a.window.label === t.window.label ? ', this trip' : ''}</small></span>
                    {a.total === lowest && <em className="good">Cheapest</em>}
                    <strong>{approx(a.total, cur)}</strong>
                  </li>
                ))}
              </ul>
              <p className="tp-sm">Each, everything included.</p>
            </>
          )}
        </div>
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
          : d.imagePage ? <>Photos from <a href={d.imagePage} target="_blank" rel="noreferrer">Wikipedia / Wikimedia Commons</a>. </> : null}
        Maps © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>. Timetables from <a href="https://transitous.org/sources/" target="_blank" rel="noreferrer">Transitous</a>. Real fares come from Ryanair, Google Flights and FlixBus. Everything marked ≈ is an estimate from local price levels.
      </footer>
    </>
  );
}
