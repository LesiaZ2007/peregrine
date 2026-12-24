'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Near } from '@/lib/nearby';
import type { Guide } from '@/lib/data/guides';
import { FOOD_LABEL } from '@/lib/costs';
import { GUIDE_IDS, MAP_IDS } from '@/lib/data/guideIds';
import { haversine } from '@/lib/geo';
import { cleanItems, clearDayTrips, fullDays, keepSpots, NO_PLANS, planSlots, savePlan, WISHES, withDayTrip, withSpots, type PlanItem, type Plans } from '@/lib/plan';
import type { Destination, SearchSpec, Trip } from '@/lib/types';
import { K, useStored } from '@/lib/store';
import { planTimes, type Clock } from '@/lib/weekend';
import { findOutings, findPics, findSights, picOf, rememberPics, rescued, starterPlan, type Sight } from '@/lib/wiki';
import CityMap, { mapPoint, StreetCrop, useCityMap, type MapFile } from './CityMap';
import DayTrips, { wayTo, type DayTrip } from './DayTrips';
import Photo, { sized } from './Photo';
import Sights from './Sights';

interface Props {
  trip: Trip; spec: SearchSpec; clock: Clock; guide: Guide | null; heading: string; goodFor: string; month: string; demo?: boolean;
  /** a plan that came with a shared link */
  shared?: PlanItem[];
  /** hears about the plan on screen, when it's one worth sharing */
  tell?: (items: PlanItem[]) => void;
}

const mapLink = (s: PlanItem, t: Trip) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${s.title}, ${t.dest.name}, ${t.dest.country}`)}`;
const LOST = 'We couldn’t find this one on the map. Look it up first, or swap it.';

/** The plan for the days away: written for you, then changed stop by stop or all at once. Saved on this device. */
export default function TripPlan({ trip: t, spec, clock, guide, heading, goodFor, month, demo = false, shared, tell }: Props) {
  const d = t.dest;
  const [plans, setPlans] = useStored<Plans>(K.plans, NO_PLANS, demo);
  const key = `${d.id}|${t.window.depart}|${t.window.ret}`;
  const ours = useMemo<PlanItem[]>(() => (guide ? planTimes(t.window.depart, t.window.ret).map(({ stop, when }) => ({ ...guide.plan[stop], when })) : []), [guide, t.window]);
  const saved = plans[key]?.items;
  // a shared plan shows first; your own stays saved until you change or keep this one
  const [took, setTook] = useState(false);
  const theirs = !took && shared ? shared : undefined;
  const mine = theirs ?? saved;
  useEffect(() => tell?.(mine ?? []), [tell, mine]);
  const slots = useMemo(() => {
    const own = planSlots(t.window.depart, clock.at[1], clock.at[2]);
    // the written plans can name a part of the day the clock leaves out
    const order = (s: string) => ['morning', 'afternoon', 'evening'].indexOf(s.split(' ')[1]);
    const extra = ours.map((s) => s.when).filter((w) => w.includes(' ') && !own.includes(w));
    if (!extra.length) return own;
    const days = [...new Set([...ours.map((s) => s.when), ...own].map((s) => s.split(' ')[0]))];
    return [...new Set([...own, ...extra])].sort((a, b) => days.indexOf(a.split(' ')[0]) - days.indexOf(b.split(' ')[0]) || order(a) - order(b));
  }, [t.window.depart, clock, ours]);

  /* ---- no written plan: start from the town's best-known sights ---- */
  const [sights, setSights] = useState<Sight[] | null>(null);
  useEffect(() => {
    if (GUIDE_IDS.has(d.id)) return;
    let live = true;
    const town = { name: d.name, lat: d.lat, lon: d.lon };
    findSights(town).then((l) => { rememberPics(l, town); if (live) setSights(l); }).catch(() => live && setSights([]));
    return () => { live = false; };
  }, [d.id, d.name, d.lat, d.lon]);
  const starter = useMemo(() => (sights && sights.length > 1 ? starterPlan(sights, slots, d) : []), [sights, slots, d]);
  const items = mine ?? (ours.length ? ours : starter);
  const waiting = !mine && !ours.length && (GUIDE_IDS.has(d.id) ? !guide : sights === null);

  const [on, setOn] = useState(-1);
  const [open, setOpen] = useState(-1);
  const [ideas, setIdeas] = useState<PlanItem[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [past, setPast] = useState<(PlanItem[] | null)[]>([]);
  /* ---- day trips: places near the town, and more when asked ---- */
  const [near, setNear] = useState<Near[]>([]);
  const [out, setOut] = useState<Sight[]>([]);
  const [found, setFound] = useState<PlanItem[]>([]);
  useEffect(() => {
    let live = true;
    fetch(`/api/nearby?lat=${d.lat}&lon=${d.lon}&id=${encodeURIComponent(d.id)}`)
      .then((r) => (r.ok ? (r.json() as Promise<{ places: Near[] }>) : { places: [] }))
      .catch(() => ({ places: [] }))
      .then((j) => {
        if (!live) return;
        setNear(j.places);
        // few places of ours close by: Wikipedia knows the towns around
        if (j.places.length < 5) findOutings({ name: d.name, lat: d.lat, lon: d.lon }).then((l) => live && setOut(l)).catch(() => {});
      });
    return () => { live = false; };
  }, [d.id, d.name, d.lat, d.lon]);
  /* ---- a photo for every stop and idea ---- */
  const map = useCityMap(MAP_IDS.has(d.id) ? d.id : null);
  const [, seePics] = useState(0);
  useEffect(() => {
    let live = true;
    findPics([...items, ...ideas, ...found], d, () => live && seePics((n) => n + 1));
    return () => { live = false; };
  }, [items, ideas, found, d]);
  const shown = items.map((s) => rescued(s, picOf(s, d)));
  const more = (sights ?? []).filter((s) => !items.some((x) => x.title.toLowerCase() === s.name.toLowerCase() || picOf(x, d)?.page === s.page)).slice(0, 4);
  const add = (s: Sight) => {
    // into the emptiest part of the stay, so it doesn't pile up
    const count = (w: string) => items.filter((x) => x.when === w).length;
    const when = slots.reduce((a, b) => (count(b) < count(a) ? b : a));
    const next = [...items, { when, title: s.name, text: s.text, lat: s.lat, lon: s.lon }];
    put(next.sort((a, b) => slots.indexOf(a.when) - slots.indexOf(b.when)));
  };

  const ctrl = useRef<AbortController | null>(null);
  useEffect(() => () => ctrl.current?.abort(), []);

  const put = (next: PlanItem[] | null) => {
    setPast((p) => [...p, saved ?? null].slice(-20));
    setTook(true);
    setPlans((all) => savePlan(all, key, next));
    setOpen(-1);
    setIdeas([]);
  };
  const undo = () => {
    const last = past[past.length - 1];
    setPlans((all) => savePlan(all, key, last ?? null));
    setPast((p) => p.slice(0, -1));
    if (past.length === 1) setTook(false);
    setOpen(-1);
    setIdeas([]);
  };

  async function ask(label: string, body: object): Promise<PlanItem[] | null> {
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    setBusy(label);
    setError('');
    try {
      const r = await fetch('/api/plan', {
        method: 'POST', headers: { 'content-type': 'application/json' }, signal: c.signal,
        body: JSON.stringify({
          place: `${d.name}, ${d.country}`, month, slots, lat: d.lat, lon: d.lon,
          style: `${FOOD_LABEL[spec.foodStyle]}, ${spec.includeSights ? 'some paid sights are fine' : 'free sights only'}, ${spec.travellers === 1 ? 'one person' : `${spec.travellers} people`}`,
          items: items.map(({ when, title, text }) => ({ when, title, text })), ...body,
        }),
      });
      const j = (await r.json()) as { items?: unknown; message?: string };
      if (!r.ok) throw new Error(j.message ?? 'The planner couldn’t answer just now. Try again in a moment.');
      return clearDayTrips(keepSpots(withSpots(cleanItems(j.items, slots), j.items), [...items, ...ours]));
    } catch (e) {
      if (!c.signal.aborted) setError(e instanceof TypeError ? 'Could not reach the planner.' : (e as Error).message);
      return null;
    } finally {
      if (ctrl.current === c) setBusy('');
    }
  }

  const wish = [...picked, words.trim()].filter(Boolean).join('. ');
  async function write(fresh = false) {
    const next = await ask('all', { act: 'plan', wish, ...(fresh || !written ? { items: [] } : {}) });
    if (!next) return;
    put(next);
    setPicked([]);
    setWords('');
  }
  async function change(i: number, act: 'more' | 'swap') {
    const s = items[i];
    setIdeas([]);
    const got = await ask(act, { act, title: s.title, when: s.when });
    if (!got) return;
    if (act === 'more') setIdeas(got);
    else put(items.map((x, k) => (k === i ? got[0] : x)));
  }
  /* not the day you go home if there's another, then the emptiest, and never one that already has a trip */
  const goHome = slots[slots.length - 1].split(' ')[0];
  const days = fullDays(slots).filter((x) => !items.some((s) => s.day && s.when.startsWith(x)))
    .sort((a, b) => Number(a === goHome) - Number(b === goHome) || items.filter((s) => s.when.startsWith(a)).length - items.filter((s) => s.when.startsWith(b)).length);
  const kmOff = (s: { lat: number; lon: number }) => Math.round(haversine(d.lat, d.lon, s.lat, s.lon));
  const inPlan = new Set(items.map((s) => s.title.toLowerCase()));
  const trips: DayTrip[] = [
    ...found.flatMap((s) => (s.lat == null || s.lon == null ? [] : [{ name: s.title, text: s.text, lat: s.lat, lon: s.lon, km: kmOff({ lat: s.lat, lon: s.lon }), src: picOf(s, d)?.src, page: picOf(s, d)?.page }])),
    ...near,
    ...out.map((s) => ({ name: s.name, text: s.text, lat: s.lat, lon: s.lon, km: kmOff(s), src: s.src, page: s.page })),
  ].filter((x, i, l) => !inPlan.has(x.name.toLowerCase()) && l.findIndex((y) => y.name.toLowerCase() === x.name.toLowerCase()) === i);
  const asStop = (x: DayTrip) => ({ title: x.name, text: x.text, lat: x.lat, lon: x.lon });
  const goThere = (x: DayTrip, day: string) => { put(withDayTrip(items, day, asStop(x), slots)); setAdded(`${x.name} is in your plan for ${day}.`); };
  const [added, setAdded] = useState('');
  async function moreTrips(swap?: PlanItem) {
    const got = await ask(swap ? 'swap' : 'trips', { act: 'trips', wish, known: [d.name, ...trips.map((n) => n.name), ...items.map((s) => s.title)] });
    // only ones the map knows, far enough out to be a trip
    const real = (got ?? []).filter((s) => s.lat != null && s.lon != null && kmOff({ lat: s.lat, lon: s.lon }) >= 8);
    if (!got) return;
    if (!real.length) return setError('No more day trips turned up that the map knows. Try again for other ideas.');
    setFound((f) => [...real, ...f]);
    if (swap) put(items.map((x) => (x === swap ? { ...real[0], when: swap.when, day: true } : x)));
  }
  const edit = (i: number) => { setOpen(open === i ? -1 : i); setIdeas([]); setOn(i); };

  const many = items.length > 0;
  const written = !!mine || ours.length > 0;
  return (
    <>
    <section className={`tp-in tp-plan${MAP_IDS.has(d.id) ? '' : ' bare'}`} aria-busy={busy !== ''}>
      <div className="pl-list">
        <h3>{heading}</h3>
        {!many && !waiting && <><p className="tp-good">{goodFor}</p><Photo dest={d} w={960} className="pl-town" /></>}
        {waiting && <ol className="pl-wait" aria-label="Finding places to see">{slots.slice(0, 5).map((s) => <li key={s} aria-hidden="true"><i /><span><small>{s}</small><u /><u /></span></li>)}</ol>}
        {many && (
          <ol data-busy={busy === 'all'}>
            {shown.map((s, i) => {
              const far = s.lat != null && s.lon != null ? haversine(d.lat, d.lon, s.lat, s.lon) : 0;
              return (
                <li key={`${s.when}-${s.title}`} className={i === on ? 'on' : ''} onPointerEnter={(e) => e.pointerType === 'mouse' && setOn(i)}>
                  <button type="button" className="pl-stop" aria-expanded={open === i} onClick={() => edit(i)} onFocus={() => setOn(i)}>
                    <StopArt stop={s} dest={d} map={map} n={i + 1} />
                    <span><small>{s.day ? `${s.when.split(' ')[0]}, day trip` : s.when}</small><b>{s.title}</b>{s.text}{far > 9 && d.id !== 'cinque-terre' && <em> {Math.round(far)} km away</em>}{picOf(s, d)?.beside && <em className="pl-by">Pictured: {picOf(s, d)!.beside}, close by</em>}{s.lost && <strong className="pl-lost">{LOST}</strong>}</span>
                    <u>{open === i ? 'Close' : 'Change'}</u>
                  </button>
                  {open === i && (
                    <div className="pl-edit">
                      <div className="pl-acts" data-day={!!s.day}>
                        {s.day ? <button type="button" onClick={() => void moreTrips(items[i])} disabled={busy !== ''}>{busy === 'swap' ? 'Swapping…' : 'Another day trip'}</button> : <>
                          <button type="button" onClick={() => change(i, 'more')} disabled={busy !== ''}>{busy === 'more' ? 'Looking…' : 'More like this'}</button>
                          <button type="button" onClick={() => change(i, 'swap')} disabled={busy !== ''}>{busy === 'swap' ? 'Swapping…' : 'Something else'}</button>
                        </>}
                        <button type="button" onClick={() => put(items.filter((_, k) => k !== i))} disabled={busy !== '' || items.length < 2}>Remove</button>
                        <a href={s.day && s.lat != null && s.lon != null ? wayTo(d, { lat: s.lat, lon: s.lon }) : mapLink(s, t)} target="_blank" rel="noreferrer">{s.day ? 'How to get there' : 'Map'}</a>
                        {picOf(s, d) && <a href={picOf(s, d)!.page} target="_blank" rel="noreferrer">Read about {picOf(s, d)!.beside ? 'the photo' : 'it'}</a>}
                      </div>
                      {ideas.map((y) => rescued(y, picOf(y, d))).map((x) => (
                        <div className="pl-idea" key={x.title}>
                          <StopArt stop={x} dest={d} map={map} />
                          <p><b>{x.title}</b>{x.text}{picOf(x, d)?.beside && <em className="pl-by">Pictured: {picOf(x, d)!.beside}, close by</em>}{x.lost && <strong className="pl-lost">{LOST}</strong>}</p>
                          <button type="button" onClick={() => put([...items.slice(0, i + 1), x, ...items.slice(i + 1)])}>Add</button>
                          <button type="button" onClick={() => put(items.map((z, k) => (k === i ? x : z)))}>Use instead</button>
                        </div>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </div>

      <div className="pl-side">
        {MAP_IDS.has(d.id) && <CityMap map={map} dest={d} stops={shown} on={on} setOn={setOn} walk={!mine && ours.length > 0} vehicles={t.best.mode === 'train' ? ['train1', 'train2', 'train3'] : [t.best.mode]} />}
        <form className="pl-tune" onSubmit={(e) => { e.preventDefault(); if (busy === '') void write(); }}>
          {theirs && (
            <div className="pl-theirs">
              <p><b>This plan came with the link.</b> {saved ? 'You have your own for these dates. Keeping this one replaces it.' : 'Keep it to save it on this device, or change anything you like.'}</p>
              <button type="button" className="btn" onClick={() => put(theirs)} disabled={busy !== ''}>Keep this plan</button>
              {saved && <button type="button" className="btn lt" onClick={() => setTook(true)} disabled={busy !== ''}>Show mine</button>}
            </div>
          )}
          <h4>{written ? 'Change the plan' : 'What are you after?'}</h4>
          <div className="tags">
            {WISHES.map((w) => <button type="button" key={w} className="tag" aria-pressed={picked.includes(w)} onClick={() => setPicked((p) => (p.includes(w) ? p.filter((x) => x !== w) : [...p, w]))}>{w}</button>)}
          </div>
          <input className="input" value={words} maxLength={250} onChange={(e) => setWords(e.target.value)} aria-label="Anything else you want from the plan" placeholder="Or say it: late starts, one good hike" />
          <div className="pl-go">
            <button type="submit" className="btn hot" disabled={busy !== '' || (written && !wish)}>{busy === 'all' ? 'Writing your plan…' : written ? 'Change it' : 'Make my plan'}</button>
            {written && <button type="button" className="btn lt" onClick={() => void write(true)} disabled={busy !== ''}>Whole new plan</button>}
            {past.length > 0 && <button type="button" className="btn lt" onClick={undo} disabled={busy !== ''}>Undo</button>}
            {mine && !theirs && (ours.length > 0 || starter.length > 0) && <button type="button" className="btn lt" onClick={() => put(null)} disabled={busy !== ''}>{ours.length ? 'Back to ours' : 'Back to the sights'}</button>}
          </div>
          {error && <p className="pl-err" role="alert">{error}</p>}
          {many && <p className="tp-sm">{theirs ? 'Shared with you. Check opening hours before you go.' : mine
            ? `Your plan${demo ? '' : ', saved on this device'}. AI helps write it. Places are looked up on OpenStreetMap, and photos on Wikipedia. Check opening hours before you go.`
            : !ours.length ? 'The best-known sights to start from, with photos and descriptions from Wikipedia. Say what you like and get a plan written for you, or change any stop.'
            : `${guide?.note ? `${guide.note} ` : ''}A suggestion to start from. Check opening hours before you go.`}</p>}
        </form>
      </div>
    </section>

    {more.length > 1 && (
      <section className="tp-in">
        <h3>Also worth seeing</h3>
        <Sights sights={more} onAdd={add} busy={busy !== ''} />
      </section>
    )}

    {(trips.length > 0 || days.length > 0) && (
      <section className="tp-in">
        <h3>Day trips from {d.name}</h3>
        <DayTrips trips={trips.slice(0, 8)} from={d} days={days} onAdd={goThere} busy={busy !== ''}>
          <div className="dt-more">
            {!demo && <button type="button" className="btn lt" onClick={() => void moreTrips()} disabled={busy !== ''}>{busy === 'trips' ? 'Looking around…' : trips.length ? 'Find more day trips' : 'Find day trips'}</button>}
            <p className="tp-sm" role="status">{added || (days.length ? 'A day trip takes that day’s morning and afternoon. Your evening stays.' : 'There’s no full free day left in this plan, so these are for a longer stay.')}</p>
          </div>
          {error && <p className="pl-err" role="alert">{error}</p>}
        </DayTrips>
      </section>
    )}
    </>
  );
}

/** The picture beside a stop: a photo, or the streets around it, or a pin when there's neither. */
function StopArt({ stop: s, dest: d, map, n }: { stop: PlanItem; dest: Destination; map: MapFile | null; n?: number }) {
  const pic = picOf(s, d);
  const onMap = map && s.lat != null && s.lon != null && mapPoint(map.c, s.lat, s.lon);
  return (
    <span className="pl-art" data-wait={pic === undefined}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {pic ? <img src={sized(pic.src, 330)} alt="" loading="lazy" referrerPolicy="no-referrer" />
        : pic === null ? (onMap ? <StreetCrop map={map} id={d.id} lat={s.lat!} lon={s.lon!} />
          : <svg className="pl-pin" viewBox="0 0 88 66" aria-hidden="true"><path className="way" d="M-4 52C20 44 26 60 48 50S74 22 92 26M30-4c4 16-6 24 2 34s14 12 16 20" />{s.lost ? <text x="44" y="43">?</text> : <path className="at" d="M44 14a12 12 0 0 1 12 12c0 9-12 21-12 21S32 35 32 26a12 12 0 0 1 12-12Z" />}</svg>) : null}
      {n != null && <i>{n}</i>}
    </span>
  );
}
