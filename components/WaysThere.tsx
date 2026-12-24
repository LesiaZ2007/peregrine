'use client';
/* eslint-disable @next/next/no-img-element */
import { useState, type ReactNode } from 'react';
import { guessRange, travelPrice } from '@/lib/guess';
import { approx, duration, guessText, money } from '@/lib/money';
import type { Currency, Option, SearchSpec, Trip } from '@/lib/types';
import { shortDates } from '@/lib/weekend';
import { MODE_LABEL, MODE_WORD, ModeIcon, Sure } from './icons';

interface Offer { price: number; airline: string; logo?: string; stops: number; durationMin: number; departTime: string; arriveTime: string; from: string; to: string }
interface BusRide { dep: string; arr: string; priceEur: number; transfers: number; durationMin: number }
interface BusResult { fare: { priceUsd: number; note?: string; link: string } | null; out: BusRide[]; back: BusRide[] }
interface Journey { start: string; end: string; durationMin: number; transfers: number; legs: { mode: string; from: string; to: string; start: string; end: string; line?: string; agency?: string }[] }
type Load<T> = { state: 'idle' | 'loading' | 'done' | 'error'; data?: T; msg?: string };

const time = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso.slice(11, 16) : d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
};
const days = (a: string, b: string) => Math.max(0, Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 864e5));
const changes = (n: number) => (n ? `${n} change${n === 1 ? '' : 's'}` : 'direct');

async function getJson<T>(url: string, fallback: string): Promise<T> {
  const r = await fetch(url);
  const j = await r.json();
  if (!r.ok) throw new Error(j.error === 'no_key' ? 'Google fares need a free SerpApi key on the server.' : j.message ?? fallback);
  return j as T;
}

const cost = (o: Option) => travelPrice(o) + (o.extraEst ?? 0);
const real = (o: Option) => o.source === 'live' && !o.noFare && !o.extraEst;
/** "Coach, plane, coach" */
const wayName = (o: Option) => {
  const seq = (o.legs?.map((l) => l.mode) ?? [o.mode]).filter((m, i, a) => i === 0 || a[i - 1] !== m);
  return seq.map((m, i) => (i ? MODE_LABEL[m].toLowerCase() : MODE_LABEL[m])).join(', ');
};
function priceText(o: Option, cur: Currency): string {
  const range = guessRange(o);
  if (o.noFare) return range ? guessText(...range, cur) : 'No fare';
  if (real(o)) return money(o.price, cur);
  const extra = o.extraEst ?? 0;
  return o.priceHigh > o.price && !extra && o.source !== 'live' ? `${money(o.price, cur)} to ${money(o.priceHigh, cur).replace(/^\D/, '')}` : approx(o.price + extra, cur);
}

/** The note as sentences, without the list of coach lines already shown under the name. */
const noteText = (s: string) => s.split(' · ').filter((x) => !x.startsWith('coach lines here')).map((x) => x[0].toUpperCase() + x.slice(1)).join('. ');

/** One way to travel: what it is, how long the road is next to the others, and what it costs. */
function Way({ o, cur, longest, chips, why }: { o: Option; cur: Currency; longest: number; chips: [string, string][]; why?: string }) {
  const [first, ...rest] = o.links;
  const x = o.times;
  return (
    <li className="wy" data-mode={o.mode}>
      <div className="wy-n">
        <b>{wayName(o)}</b>
        {o.carrier && !o.noFare && <span>{o.carrier}</span>}
        <div className="wy-c">{chips.map(([c, kind]) => <em key={c} className={kind}>{c}</em>)}</div>
      </div>
      <div className="wy-m">
        <div className="wy-r"><i style={{ width: `calc((100% - 62px) * ${(o.outMin / longest).toFixed(3)} + 62px)` }}><ModeIcon mode={o.mode} /></i></div>
        <p><b>{duration(o.outMin)}</b> each way, {changes(o.transfers)}{o.fit ? `, ${o.fit.hoursThere} h there` : ''}</p>
        {x && <p>Out {x.outDep.slice(11, 16)} to {x.outArr.slice(11, 16)}, back {x.inDep.slice(11, 16)} to {x.inArr.slice(11, 16)}</p>}
        {o.legs && o.legs.length > 1 && (
          <ol className="legs">
            {o.legs.map((l, k) => <li key={k} data-mode={l.mode}>{l.note}{l.price != null && `, ${l.source === 'live' ? money(l.price, cur) : approx(l.price, cur)}`}</li>)}
          </ol>
        )}
        {why && <p className="near-why">Outside your settings: {why}</p>}
        {o.note && !x && <p className="wy-q">{noteText(o.note)}</p>}
      </div>
      <div className="wy-p">
        <strong className={o.noFare ? 'guess' : ''}>{priceText(o, cur)}</strong>
        <span title={o.sure?.why}>{o.noFare ? 'rough guess' : real(o) ? 'real fare' : o.source === 'live' ? 'real fare plus transfers' : 'estimate'}, return <Sure sure={o.sure} /></span>
        {first && <a className="btn small primary" href={first.url} target="_blank" rel="noreferrer">{/^(book|search|look)/i.test(first.label) ? first.label : `See ${first.label}`}</a>}
      </div>
      {rest.length > 0 && <p className="wy-l">Or try {rest.map((l, i) => <span key={l.label}>{i > 0 && ', '}<a href={l.url} target="_blank" rel="noreferrer">{l.label}</a></span>)}</p>}
    </li>
  );
}

interface RideProps { pic: ReactNode; name: string; sub?: string; dep: string; arr: string; from?: string; to?: string; plus?: number; min: number; stops: number; price?: string; chips?: string[] }
/** One real departure: when it leaves, when it lands, how long and how much. */
function Ride({ pic, name, sub, dep, arr, from, to, plus = 0, min, stops, price, chips = [] }: RideProps) {
  return (
    <li className="rd">
      <div className="rd-i">{pic}</div>
      <div className="rd-n"><b>{name}</b>{sub && <span>{sub}</span>}{chips.length > 0 && <div className="wy-c">{chips.map((c) => <em key={c} className="good">{c}</em>)}</div>}</div>
      <div className="rd-t">
        <b>{dep}{from && <small>{from}</small>}</b>
        <div><span>{duration(min)}</span><i aria-hidden="true">{Array.from({ length: Math.min(stops, 4) }, (_, i) => <u key={i} />)}</i><span>{stops ? (from ? `${stops} stop${stops === 1 ? '' : 's'}` : changes(stops)) : from ? 'nonstop' : 'direct'}</span></div>
        <b>{arr}{plus > 0 && <sup>+{plus}</sup>}{to && <small>{to}</small>}</b>
      </div>
      {price && <strong>{price}</strong>}
    </li>
  );
}

/** A short list with the rest a tap away. */
function Some({ show, rest, word }: { show: ReactNode[]; rest: ReactNode[]; word: string }) {
  const [all, setAll] = useState(false);
  return (
    <>
      <ul className="rds">{show}{all && rest}</ul>
      {rest.length > 0 && <button type="button" className="btn small" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show ${rest.length} ${word}`}</button>}
    </>
  );
}

function Logo({ src }: { src?: string }) {
  const [broken, setBroken] = useState(false);
  return src && !broken ? <img className="rd-logo" src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} /> : <ModeIcon mode="flight" />;
}

/** Every way to get there side by side, then real departures on demand. */
export default function WaysThere({ trip: t, spec }: { trip: Trip; spec: SearchSpec }) {
  const cur = spec.currency;
  const d = t.dest;
  const blocked = t.blocked ?? [];
  const longest = Math.max(1, ...t.options.map((o) => o.outMin), ...blocked.map((b) => b.option.outMin));
  const priced = t.options.filter((o) => !o.noFare);
  const cheapest = priced.length > 1 ? priced.reduce((a, b) => (cost(b) < cost(a) ? b : a)) : null;
  const fastest = t.options.length > 1 ? t.options.reduce((a, b) => (b.outMin < a.outMin ? b : a)) : null;
  const chips = (o: Option): [string, string][] => [
    ...(o === t.best ? [['Best fit', 'best'] as [string, string]] : []),
    ...(o === cheapest ? [['Cheapest', 'good'] as [string, string]] : []),
    ...(o === fastest ? [['Fastest', 'good'] as [string, string]] : []),
  ];

  const [offers, setOffers] = useState<Load<Offer[]>>({ state: 'idle' });
  const [bus, setBus] = useState<Load<BusResult>>({ state: 'idle' });
  const [ground, setGround] = useState<Load<Journey[]>>({ state: 'idle' });
  const fromAir = spec.origins.find((o) => o.label === t.originLabel)?.airports[0];
  const toAir = d.airports[0];
  const hint = t.flightHint;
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
      fromName: t.originLabel, fromLat: String(t.originLat), fromLon: String(t.originLon), toName: d.name, toLat: String(d.lat), toLon: String(d.lon),
      depart: t.window.depart, ret: t.window.ret, leaveAfter: spec.when.leaveAfter, backBy: spec.when.backBy, overnight: spec.overnight ? '1' : '0',
    });
    return run(setBus, `/api/live/bus?${q}`, 'FlixBus lookup failed', (j) => j as BusResult);
  };
  const checkGround = () => {
    const q = new URLSearchParams({ fromLat: String(t.originLat), fromLon: String(t.originLon), toLat: String(d.lat), toLon: String(d.lon), time: `${t.window.depart}T${spec.when.leaveAfter || '08:00'}:00` });
    return run(setGround, `/api/live/ground?${q}`, 'Timetable lookup failed', (j) => (j as { journeys: Journey[] }).journeys);
  };
  const canFly = fromAir && toAir && fromAir !== toAir;
  const hasBus = t.options.some((o) => o.mode === 'bus');
  const hasGround = t.options.some((o) => o.mode === 'train' || o.mode === 'bus' || o.mode === 'ferry');

  /* flights: cheapest first; the far-too-expensive ones wait behind a button */
  const air = [...(offers.data ?? [])].sort((a, b) => a.price - b.price);
  const quick = air.length > 1 ? air.reduce((a, b) => (b.durationMin < a.durationMin ? b : a)) : null;
  const sane = air.filter((o, i) => i < 5 && o.price <= air[0].price * 2.5);
  const airRow = (o: Offer, i: number) => (
    <Ride key={i} pic={<Logo src={o.logo} />} name={o.airline} dep={o.departTime.slice(11)} arr={o.arriveTime.slice(11)} from={o.from} to={o.to}
      plus={days(o.departTime, o.arriveTime)} min={o.durationMin} stops={o.stops} price={money(o.price, cur)}
      chips={[...(o === air[0] && air.length > 1 ? ['Cheapest'] : []), ...(o === quick ? ['Fastest'] : [])]} />
  );
  const gap = air.length && !t.best.noFare && t.best.mode !== 'flight' ? air[0].price - cost(t.best) : 0;
  const busRows = (list: BusRide[]) => {
    const low = Math.min(...list.map((r) => r.priceEur));
    const at = list.findIndex((r) => r.priceEur === low);
    return list.map((r, i) => (
      <Ride key={i} pic={<ModeIcon mode="bus" />} name="FlixBus" dep={r.dep.slice(11, 16)} arr={r.arr.slice(11, 16)} plus={days(r.dep, r.arr)} min={r.durationMin} stops={r.transfers} price={`€${r.priceEur.toFixed(2)}`} chips={i === at && list.length > 1 ? ['Cheapest'] : []} />
    ));
  };
  const trips = ground.data ?? [];
  const quickest = Math.min(...trips.map((j) => j.durationMin));

  return (
    <section className="tp-in">
      <h3>Getting there, {shortDates(t.window.depart, t.window.ret)}</h3>
      <ul className="wys">{t.options.map((o, i) => <Way key={`${o.mode}-${i}`} o={o} cur={cur} longest={longest} chips={chips(o)} />)}</ul>
      {blocked.length > 0 && (
        <>
          <h4>Also possible</h4>
          <ul className="wys">{blocked.map((b, i) => <Way key={i} o={b.option} cur={cur} longest={longest} chips={[]} why={b.why} />)}</ul>
        </>
      )}

      {(canFly || hasBus || hasGround) && (
        <>
          <h4>Look up real departures</h4>
          <div className="lk">
            {hasGround && <button type="button" onClick={checkGround} disabled={ground.state === 'loading'}><ModeIcon mode="train" /><span><b>Trains and coaches</b>{ground.state === 'loading' ? 'Reading timetables…' : 'Times and changes'}</span></button>}
            {hasBus && <button type="button" onClick={checkBus} disabled={bus.state === 'loading'}><ModeIcon mode="bus" /><span><b>FlixBus</b>{bus.state === 'loading' ? 'Asking FlixBus…' : 'Times and real fares'}</span></button>}
            {canFly && <button type="button" onClick={checkFlights} disabled={offers.state === 'loading'}><ModeIcon mode="flight" /><span><b>Every airline</b>{offers.state === 'loading' ? 'Asking Google Flights…' : `${fromAir} to ${toAir}, real fares`}</span></button>}
          </div>
        </>
      )}

      {ground.state === 'error' && <p className="pl-err">{ground.msg}</p>}
      {ground.state === 'done' && (
        <div className="lk-out">
          <h4>Trains and coaches there</h4>
          {!trips.length && <p>No public transport found that day.</p>}
          <ul className="rds">
            {trips.map((j, i) => {
              const main = j.legs.filter((l) => l.mode !== 'LOCAL');
              return (
                <Ride key={i} pic={<ModeIcon mode={/BUS|COACH/.test(main[0]?.mode ?? '') ? 'bus' : /FERRY/.test(main[0]?.mode ?? '') ? 'ferry' : 'train'} />}
                  name={main.map((l) => l.line ?? l.mode.toLowerCase().replace(/_/g, ' ')).join(', then ') || 'On foot'}
                  sub={main.length > 1 ? `Change at ${main.slice(0, -1).map((l) => l.to).join(' and ')}` : main[0]?.agency}
                  dep={time(j.start)} arr={time(j.end)} plus={days(j.start, j.end)} min={j.durationMin} stops={j.transfers} chips={trips.length > 1 && j.durationMin === quickest ? ['Fastest'] : []} />
              );
            })}
          </ul>
          <p className="tp-sm">Schedules, not fares. Timetables from <a href="https://transitous.org/sources/" target="_blank" rel="noreferrer">Transitous</a>.</p>
        </div>
      )}

      {bus.state === 'error' && <p className="pl-err">{bus.msg}</p>}
      {bus.state === 'done' && bus.data && (
        <div className="lk-out">
          <h4>FlixBus</h4>
          {bus.data.fare
            ? <p className="lk-say"><b>{money(bus.data.fare.priceUsd, cur)} return</b> is the cheapest that fits your hours. <a href={bus.data.fare.link} target="_blank" rel="noreferrer">Book on FlixBus</a></p>
            : <p className="lk-say">No FlixBus round trip fits your hours on these dates.</p>}
          <div className="lk-two">
            {([['There', bus.data.out], ['Back', bus.data.back]] as const).map(([label, list]) => list.length > 0 && (
              <div key={label}><h5>{label}</h5><Some show={busRows(list).slice(0, 4)} rest={busRows(list).slice(4)} word="more" /></div>
            ))}
          </div>
        </div>
      )}

      {offers.state === 'error' && <p className="pl-err">{offers.msg}</p>}
      {offers.state === 'done' && (
        <div className="lk-out">
          <h4>Flights</h4>
          {!air.length ? <p>No flights found for those dates.</p> : (
            <>
              <p className="lk-say"><b>{money(air[0].price, cur)} return</b> with {air[0].airline} is the cheapest.{Math.abs(gap) >= 1 && ` That’s ${money(Math.abs(gap), cur)} ${gap > 0 ? 'more' : 'less'} than the ${MODE_WORD[t.best.mode]}.`}</p>
              <Some show={sane.map(airRow)} rest={air.slice(sane.length).map(airRow)} word="pricier or longer" />
              <p className="tp-sm">Prices are return, per person. Times are for the way there.</p>
            </>
          )}
        </div>
      )}
      {hint && (
        <p className="tp-sm lk-hint">
          {hint.noRealFare ? 'No live fare came back for flights on these dates, so the plane shows only a rough guess.' : 'The flight fare is real, but another airline could still beat it.'}
          {hint.airlines.length > 0 && ` Budget airlines around here: ${hint.airlines.join(', ')}.`}
          {hint.links.length > 0 && <> Compare on {hint.links.map((l, i) => <span key={l.label}>{i > 0 && ', '}<a href={l.url} target="_blank" rel="noreferrer">{l.label}</a></span>)}.</>}
          {' '}A day either side or a nearby airport often saves the most.
        </p>
      )}
    </section>
  );
}
