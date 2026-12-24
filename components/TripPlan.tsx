'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Guide } from '@/lib/data/guides';
import { FOOD_LABEL } from '@/lib/costs';
import { MAP_IDS } from '@/lib/data/guideIds';
import { haversine } from '@/lib/geo';
import { cleanItems, keepSpots, NO_PLANS, planSlots, savePlan, WISHES, withSpots, type PlanItem, type Plans } from '@/lib/plan';
import { K, useStored } from '@/lib/store';
import type { SearchSpec, Trip } from '@/lib/types';
import { planTimes, type Clock } from '@/lib/weekend';
import CityMap from './CityMap';

interface Props {
  trip: Trip; spec: SearchSpec; clock: Clock; guide: Guide | null; heading: string; goodFor: string; month: string; demo?: boolean;
}

const mapLink = (s: PlanItem, t: Trip) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${s.title}, ${t.dest.name}, ${t.dest.country}`)}`;
const LOST = 'We couldn’t find this one on the map. Look it up first, or swap it.';

/** The plan for the days away: written for you, then changed stop by stop or all at once. Saved on this device. */
export default function TripPlan({ trip: t, spec, clock, guide, heading, goodFor, month, demo = false }: Props) {
  const d = t.dest;
  const [plans, setPlans] = useStored<Plans>(K.plans, NO_PLANS, demo);
  const key = `${d.id}|${t.window.depart}|${t.window.ret}`;
  const ours = useMemo<PlanItem[]>(() => (guide ? planTimes(t.window.depart, t.window.ret).map(({ stop, when }) => ({ ...guide.plan[stop], when })) : []), [guide, t.window]);
  const mine = plans[key]?.items;
  const items = mine ?? ours;
  const slots = useMemo(() => {
    const own = planSlots(t.window.depart, clock.at[1], clock.at[2]);
    // the written plans can name a part of the day the clock leaves out
    const order = (s: string) => ['morning', 'afternoon', 'evening'].indexOf(s.split(' ')[1]);
    const extra = ours.map((s) => s.when).filter((w) => w.includes(' ') && !own.includes(w));
    if (!extra.length) return own;
    const days = [...new Set([...ours.map((s) => s.when), ...own].map((s) => s.split(' ')[0]))];
    return [...new Set([...own, ...extra])].sort((a, b) => days.indexOf(a.split(' ')[0]) - days.indexOf(b.split(' ')[0]) || order(a) - order(b));
  }, [t.window.depart, clock, ours]);

  const [on, setOn] = useState(-1);
  const [open, setOpen] = useState(-1);
  const [ideas, setIdeas] = useState<PlanItem[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [past, setPast] = useState<(PlanItem[] | null)[]>([]);
  const ctrl = useRef<AbortController | null>(null);
  useEffect(() => () => ctrl.current?.abort(), []);

  const put = (next: PlanItem[] | null) => {
    setPast((p) => [...p, mine ?? null].slice(-20));
    setPlans((all) => savePlan(all, key, next));
    setOpen(-1);
    setIdeas([]);
  };
  const undo = () => {
    const last = past[past.length - 1];
    setPlans((all) => savePlan(all, key, last ?? null));
    setPast((p) => p.slice(0, -1));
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
      return keepSpots(withSpots(cleanItems(j.items, slots), j.items), [...items, ...ours]);
    } catch (e) {
      if (!c.signal.aborted) setError(e instanceof TypeError ? 'Could not reach the planner.' : (e as Error).message);
      return null;
    } finally {
      if (ctrl.current === c) setBusy('');
    }
  }

  const wish = [...picked, words.trim()].filter(Boolean).join('. ');
  async function write(fresh = false) {
    const next = await ask('all', { act: 'plan', wish, ...(fresh ? { items: [] } : {}) });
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
  const edit = (i: number) => { setOpen(open === i ? -1 : i); setIdeas([]); setOn(i); };

  const many = items.length > 0;
  return (
    <section className={`tp-in tp-plan${MAP_IDS.has(d.id) ? '' : ' bare'}`} aria-busy={busy !== ''}>
      <div className="pl-list">
        <h3>{heading}</h3>
        {!many && <p className="tp-good">{goodFor}</p>}
        {many && (
          <ol data-busy={busy === 'all'}>
            {items.map((s, i) => {
              const far = s.lat != null && s.lon != null ? haversine(d.lat, d.lon, s.lat, s.lon) : 0;
              return (
                <li key={`${s.when}-${s.title}`} className={i === on ? 'on' : ''} onPointerEnter={(e) => e.pointerType === 'mouse' && setOn(i)}>
                  <button type="button" className="pl-stop" aria-expanded={open === i} onClick={() => edit(i)} onFocus={() => setOn(i)}>
                    <i>{i + 1}</i>
                    <span><small>{s.when}</small><b>{s.title}</b>{s.text}{far > 9 && d.id !== 'cinque-terre' && <em> {Math.round(far)} km away</em>}{s.lost && <strong className="pl-lost">{LOST}</strong>}</span>
                    <u>{open === i ? 'Close' : 'Change'}</u>
                  </button>
                  {open === i && (
                    <div className="pl-edit">
                      <div className="pl-acts">
                        <button type="button" onClick={() => change(i, 'more')} disabled={busy !== ''}>{busy === 'more' ? 'Looking…' : 'More like this'}</button>
                        <button type="button" onClick={() => change(i, 'swap')} disabled={busy !== ''}>{busy === 'swap' ? 'Swapping…' : 'Something else'}</button>
                        <button type="button" onClick={() => put(items.filter((_, k) => k !== i))} disabled={busy !== '' || items.length < 2}>Remove</button>
                        <a href={mapLink(s, t)} target="_blank" rel="noreferrer">Map</a>
                      </div>
                      {ideas.map((x) => (
                        <div className="pl-idea" key={x.title}>
                          <p><b>{x.title}</b>{x.text}{x.lost && <strong className="pl-lost">{LOST}</strong>}</p>
                          <button type="button" onClick={() => put([...items.slice(0, i + 1), x, ...items.slice(i + 1)])}>Add</button>
                          <button type="button" onClick={() => put(items.map((y, k) => (k === i ? x : y)))}>Use instead</button>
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
        {MAP_IDS.has(d.id) && <CityMap dest={d} stops={items} on={on} setOn={setOn} walk={!mine} vehicles={t.best.mode === 'train' ? ['train1', 'train2', 'train3'] : [t.best.mode]} />}
        <form className="pl-tune" onSubmit={(e) => { e.preventDefault(); if (busy === '') void write(); }}>
          <h4>{many ? 'Change the plan' : 'What are you after?'}</h4>
          <div className="tags">
            {WISHES.map((w) => <button type="button" key={w} className="tag" aria-pressed={picked.includes(w)} onClick={() => setPicked((p) => (p.includes(w) ? p.filter((x) => x !== w) : [...p, w]))}>{w}</button>)}
          </div>
          <input className="input" value={words} maxLength={250} onChange={(e) => setWords(e.target.value)} aria-label="Anything else you want from the plan" placeholder="Or say it: late starts, one good hike" />
          <div className="pl-go">
            <button type="submit" className="btn hot" disabled={busy !== '' || (many && !wish)}>{busy === 'all' ? 'Writing your plan…' : many ? 'Change it' : 'Make my plan'}</button>
            {many && <button type="button" className="btn lt" onClick={() => void write(true)} disabled={busy !== ''}>Whole new plan</button>}
            {past.length > 0 && <button type="button" className="btn lt" onClick={undo} disabled={busy !== ''}>Undo</button>}
            {mine && ours.length > 0 && <button type="button" className="btn lt" onClick={() => put(null)} disabled={busy !== ''}>Back to ours</button>}
          </div>
          {error && <p className="pl-err" role="alert">{error}</p>}
          {many && <p className="tp-sm">{mine
            ? `Written with AI${demo ? '' : ' and saved on this device'}. Places are looked up on OpenStreetMap, but check opening hours before you go.`
            : `${guide?.note ? `${guide.note} ` : ''}A suggestion to start from. Check opening hours before you go.`}</p>}
        </form>
      </div>
    </section>
  );
}
