'use client';
import { createContext, useContext, useMemo, useState } from 'react';
import { shortDay } from '@/lib/dates';
import { CURRENCIES, CURRENCY_NAME, fromUsd, sign, toUsd } from '@/lib/money';
import type { Currency, FoodStyle, Mode, Region, SearchSpec, SortKey, StayStyle, Tag, When } from '@/lib/types';
import { MODES } from '@/lib/types';
import HomeBasePicker from './HomeBasePicker';
import { DEFAULT_SPEC } from '@/lib/spec';
import { MODE_HINT, MODE_LABEL, ModeIcon } from './icons';

export interface CatalogEntry { id: string; name: string; country: string; cc: string; region: Region }
export interface CountryEntry { cc: string; name: string; region: Region }

export const REGION_LABEL: Record<Region, string> = {
  'iberia': 'Spain & Portugal', 'france-benelux': 'France & Benelux', 'british-isles': 'Britain & Ireland',
  'dach': 'Germany, Austria, Switzerland', 'italy-malta': 'Italy & Malta', 'central-europe': 'Central Europe',
  'nordics': 'Nordics', 'baltics': 'Baltics', 'balkans': 'Balkans', 'greece-cyprus': 'Greece & Cyprus',
  'turkey-caucasus': 'Turkey & Caucasus', 'eastern-europe': 'Eastern Europe', 'north-africa': 'North Africa',
  'middle-east': 'Middle East', 'sub-saharan-africa': 'Sub-Saharan Africa', 'north-america': 'North America',
  'caribbean-central-america': 'Caribbean & Central America', 'south-america': 'South America',
  'east-asia': 'East Asia', 'southeast-asia': 'Southeast Asia', 'south-asia': 'South Asia', 'oceania': 'Oceania',
};
export const TAGS: Tag[] = [
  'old-town', 'food', 'nightlife', 'museums', 'art', 'architecture', 'history', 'castles', 'unesco', 'beach',
  'islands', 'mountains', 'hiking', 'lakes', 'nature', 'ski', 'thermal-baths', 'wine', 'beer', 'festivals',
  'christmas-markets', 'student-city', 'big-city', 'quiet',
];
export const tagName = (t: string) => (t === 'unesco' ? 'UNESCO sights' : t === 'christmas-markets' ? 'Christmas markets' : t.replace(/-/g, ' '));
const WEEKEND = [5, 6, 0];
const sameDays = (a: number[], b: number[]) => a.length === b.length && b.every((d) => a.includes(d));
/** longest run of consecutive free weekdays (wrapping round the week) */
const maxRun = (days: number[]) => {
  if (days.length >= 7) return 99;
  let best = 0;
  for (let start = 0; start < 7; start++) {
    let n = 0;
    while (n < 7 && days.includes((start + n) % 7)) n++;
    best = Math.max(best, n);
  }
  return best;
};
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const SORT: Record<SortKey, string> = {
  score: 'Best match', total: 'Cheapest all in', price: 'Cheapest travel', time: 'Shortest journey', hoursThere: 'Most time there', distance: 'Nearest first',
};

export type SecId = 'from' | 'where' | 'when' | 'how' | 'money' | 'rank';

interface Props {
  spec: SearchSpec;
  set: (patch: Partial<SearchSpec>) => void;
  catalog: CatalogEntry[];
  countries: CountryEntry[];
  quota: { left: number; total: number } | null;
  hasLive: boolean;
  /** the section to start open */
  start: SecId | null;
  /** only show settings that match this text */
  find: string;
  /** only show settings that differ from the defaults */
  onlyChanged: boolean;
}

const Filter = createContext({ find: '', only: false });

/** One setting. Hides itself when you're searching for something else. */
function F({ name, words = '', changed = false, half = false, children }: { name: string; words?: string; changed?: boolean; half?: boolean; children: React.ReactNode }) {
  const { find, only } = useContext(Filter);
  if (only && !changed) return null;
  if (find && !`${name} ${words}`.toLowerCase().includes(find)) return null;
  return <div className={`f${half ? ' half' : ''}${changed ? ' ch' : ''}`}>{children}</div>;
}

function Sec({ id, title, sum, open, toggle, children }: { id: SecId; title: string; sum: string; open: boolean; toggle: () => void; children: React.ReactNode }) {
  return (
    <section className="s-sec">
      <h3>
        <button type="button" aria-expanded={open} aria-controls={`sec-${id}`} onClick={toggle}>
          <span>{title}</span>
          <small>{sum}</small>
        </button>
      </h3>
      {open && <div className="s-body" id={`sec-${id}`}>{children}</div>}
    </section>
  );
}

function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(([v, l]) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)}>
          {l}
        </button>
      ))}
    </div>
  );
}

function Tick({ checked, onChange, children, hint }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode; hint?: string }) {
  return (
    <label className="tick">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {children}
        {hint && <small>{hint}</small>}
      </span>
    </label>
  );
}

function Num({ label, value, onChange, min = 0, max, step = 1, suffix, placeholder }: {
  label: string; value: number | null; onChange: (v: number | null) => void; min?: number; max?: number; step?: number; suffix?: string; placeholder?: string;
}) {
  return (
    <label className="field">
      <span className="label">{label}{suffix ? `, ${suffix}` : ''}</span>
      <input
        className="input" type="number" inputMode="numeric" min={min} max={max} step={step} placeholder={placeholder ?? 'any'}
        value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
      />
    </label>
  );
}

function Slide({ label, value, onChange, min, max, step = 1 }: { label: string; value: number; onChange: (v: number) => void; min: number; max: number; step?: number }) {
  return (
    <label className="field">
      <span className="label">{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

function DateTime({ label, type, value, onChange }: { label: string; type: 'date' | 'time'; value: string; onChange: (v: string) => void }) {
  return (
    <label className="field">
      <span className="label">{label}</span>
      <input className="input" type={type} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

function DayPicks({ days, options, onChange, label }: { days: number[]; options: number[]; onChange: (d: number[]) => void; label: string }) {
  return (
    <div className="field">
      <span className="label">{label}</span>
      <div className="tags">
        {options.map((d) => (
          <button key={d} type="button" className="tag" aria-pressed={days.includes(d)} onClick={() => onChange(days.includes(d) ? days.filter((x) => x !== d) : [...days, d])}>
            {WD[d]}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Pick ids from a long list by typing. */
function MultiPick({ items, value, onChange, placeholder }: { items: { id: string; label: string; detail?: string }[]; value: string[]; onChange: (v: string[]) => void; placeholder: string }) {
  const [q, setQ] = useState('');
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const hits = q.trim().length < 1 ? [] : items.filter((i) => !value.includes(i.id) && i.label.toLowerCase().includes(q.toLowerCase())).slice(0, 8);
  return (
    <div className="field">
      {value.length > 0 && (
        <div className="tags">
          {value.map((id) => (
            <button key={id} type="button" className="tag" aria-pressed="true" onClick={() => onChange(value.filter((v) => v !== id))}>
              {byId.get(id)?.label ?? id}<span className="x" aria-hidden="true">×</span>
            </button>
          ))}
        </div>
      )}
      <div className="suggest">
        <input className="input" placeholder={placeholder} aria-label={placeholder} value={q} onChange={(e) => setQ(e.target.value)} />
        {hits.length > 0 && (
          <ul>
            {hits.map((h) => (
              <li key={h.id}>
                <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { onChange([...value, h.id]); setQ(''); }}>
                  <span>{h.label}</span>
                  {h.detail && <small>{h.detail}</small>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export default function PlanForm({ spec, set, catalog, countries, quota, hasLive, start, find, onlyChanged }: Props) {
  const w = spec.when;
  const setWhen = (p: Partial<When>) => set({ when: { ...w, ...p } });
  const cur = spec.currency;
  const [blackout, setBlackout] = useState('');
  const [opened, setOpened] = useState<SecId | null>(start);
  const text = find.trim().toLowerCase();
  const filter = useMemo(() => ({ find: text, only: onlyChanged }), [text, onlyChanged]);
  const all = !!text || onlyChanged;
  const sec = (id: SecId) => ({ id, open: all || opened === id, toggle: () => setOpened((o) => (o === id ? null : id)) });

  /** differs from the defaults */
  const ch = (...keys: (keyof SearchSpec)[]) => keys.some((k) => JSON.stringify(spec[k]) !== JSON.stringify(DEFAULT_SPEC[k]));
  const chw = (...keys: (keyof When)[]) => keys.some((k) => JSON.stringify(w[k]) !== JSON.stringify(DEFAULT_SPEC.when[k]));

  const placeItems = useMemo(() => catalog.map((c) => ({ id: c.id, label: c.name, detail: c.country })), [catalog]);
  const countryItems = useMemo(() => countries.map((c) => ({ id: c.cc, label: c.name, detail: REGION_LABEL[c.region] })), [countries]);
  const hideItems = useMemo(() => [...placeItems, ...countryItems], [placeItems, countryItems]);
  const regions = Object.keys(REGION_LABEL) as Region[];

  const tagState = (t: Tag) => (spec.tagsAny.includes(t) ? 'yes' : spec.tagsNone.includes(t) ? 'no' : 'any');
  const cycleTag = (t: Tag) => {
    const s = tagState(t);
    if (s === 'any') set({ tagsAny: [...spec.tagsAny, t] });
    else if (s === 'yes') set({ tagsAny: spec.tagsAny.filter((x) => x !== t), tagsNone: [...spec.tagsNone, t] });
    else set({ tagsNone: spec.tagsNone.filter((x) => x !== t) });
  };

  const modesOn = MODES.filter((m) => spec.modes[m]);
  const n = (k: number, one: string) => `${k} ${one}${k === 1 ? '' : 's'}`;
  const whenSum =
    w.kind === 'weekends' ? `Next ${n(w.weekendsAhead, 'weekend')}, home by ${w.backBy}` : w.kind === 'window' ? `${w.nightsMin} to ${w.nightsMax} nights` : w.depart ? `${shortDay(w.depart)}${w.ret ? ` to ${shortDay(w.ret)}` : ''}` : 'Pick dates';
  const scopeSum =
    spec.scope === 'anywhere' ? 'Anywhere' : spec.scope === 'regions' ? n(spec.regions.length, 'region') : spec.scope === 'countries' ? `${spec.countries.length} ${spec.countries.length === 1 ? 'country' : 'countries'}` : n(spec.places.length, 'place');
  const whereSum = `${scopeSum}${spec.tagsAny.length ? `, ${n(spec.tagsAny.length, 'interest')}` : ''}`;
  const moneyIn = (v: number | null) => (v == null ? null : fromUsd(v, cur));
  const moneyOut = (v: number | null) => (v == null ? null : Math.round(toUsd(v, cur)));
  const freeKind = !w.freeDays.length ? 'any' : sameDays(w.freeDays, WEEKEND) ? 'weekend' : 'pick';

  return (
    <Filter value={filter}>
      <Sec {...sec('from')} title="From" sum={spec.origins.map((o) => o.label).join(', ') || 'Add a home base'}>
        <F name="Home bases" words="town city airport start" changed={ch('origins')}>
          <span className="label">Home bases</span>
          <HomeBasePicker value={spec.origins} onChange={(origins) => set({ origins })} />
        </F>
        <F name="Fly from airports within" words="radius distance km" changed={ch('airportRadiusKm')}>
          <Slide label={`Fly from airports within ${spec.airportRadiusKm} km`} min={30} max={300} step={10} value={spec.airportRadiusKm} onChange={(airportRadiusKm) => set({ airportRadiusKm })} />
        </F>
      </Sec>

      <Sec {...sec('where')} title="Where to" sum={whereSum}>
        <F name="Look in" words="scope anywhere regions countries places cities" changed={ch('scope', 'regions', 'countries', 'places')}>
          <span className="label">Look in</span>
          <Seg label="Look in" value={spec.scope} onChange={(scope) => set({ scope })} options={[['anywhere', 'Anywhere'], ['regions', 'Regions'], ['countries', 'Countries'], ['places', 'Places']]} />
          {spec.scope === 'regions' && (
            <div className="tags">
              {regions.map((r) => (
                <button key={r} type="button" className="tag" aria-pressed={spec.regions.includes(r)} onClick={() => set({ regions: spec.regions.includes(r) ? spec.regions.filter((x) => x !== r) : [...spec.regions, r] })}>
                  {REGION_LABEL[r]}
                </button>
              ))}
            </div>
          )}
          {spec.scope === 'countries' && <MultiPick items={countryItems} value={spec.countries} onChange={(v) => set({ countries: v })} placeholder="Type a country" />}
          {spec.scope === 'places' && <MultiPick items={placeItems} value={spec.places} onChange={(places) => set({ places })} placeholder="Type a city or town" />}
        </F>
        <F name="What you’re into" words={`interests tags ${TAGS.map(tagName).join(' ')}`} changed={ch('tagsAny', 'tagsNone')}>
          <span className="label">What you’re into. Tap once to want it, twice to avoid it</span>
          <div className="tags">
            {TAGS.map((t) => {
              const s = tagState(t);
              return (
                <button key={t} type="button" className="tag" aria-pressed={s === 'yes'} data-state={s} onClick={() => cycleTag(t)}>
                  {tagName(t)}{s === 'no' && <span className="vh"> (avoid)</span>}
                </button>
              );
            })}
          </div>
        </F>
        <F half name="Nearest distance" words="min km" changed={ch('minDistanceKm')}><Num label="Nearest" suffix="km" value={spec.minDistanceKm || null} onChange={(v) => set({ minDistanceKm: v ?? 0 })} placeholder="0" /></F>
        <F half name="Farthest distance" words="max km" changed={ch('maxDistanceKm')}><Num label="Farthest" suffix="km" value={spec.maxDistanceKm || null} onChange={(v) => set({ maxDistanceKm: v ?? 0 })} /></F>
        <F name="Borders" words="abroad domestic same country" changed={ch('abroad')}>
          <span className="label">Borders</span>
          <Seg label="Borders" value={spec.abroad} onChange={(abroad) => set({ abroad })} options={[['any', 'Anywhere'], ['only', 'Abroad only'], ['domestic', 'Same country']]} />
        </F>
        <F name="In season only" words="best months weather" changed={ch('inSeasonOnly')}><Tick checked={spec.inSeasonOnly} onChange={(inSeasonOnly) => set({ inSeasonOnly })} hint="Hides places outside their best months">In season only</Tick></F>
        <F name="Skip where I’ve been" words="visited" changed={ch('skipVisited')}><Tick checked={spec.skipVisited} onChange={(skipVisited) => set({ skipVisited })} hint="Places you’ve marked as been there">Skip where I’ve been</Tick></F>
        <F name="Skip countries I’ve been to" words="visited" changed={ch('skipBeenCountries')}><Tick checked={spec.skipBeenCountries} onChange={(skipBeenCountries) => set({ skipBeenCountries })} hint="From your countries list on the Trips page">Skip countries I’ve been to</Tick></F>
        <F name="Hidden places" words="exclude" changed={ch('exclude')}>
          <span className="label">Hidden places</span>
          <MultiPick items={hideItems} value={spec.exclude} onChange={(exclude) => set({ exclude })} placeholder="Hide a place" />
        </F>
      </Sec>

      <Sec {...sec('when')} title="When" sum={whenSum}>
        <F name="Dates" words="weekends date range exact" changed={chw('kind')}>
          <span className="label">Dates</span>
          <Seg label="Dates" value={w.kind} onChange={(kind) => setWhen({ kind })} options={[['weekends', 'Weekends'], ['window', 'Date range'], ['exact', 'Exact dates']]} />
        </F>
        {w.kind === 'weekends' && (
          <>
            <F name="Weekends to scan" words="ahead" changed={chw('weekendsAhead')}><Slide label={`Look at the next ${n(w.weekendsAhead, 'weekend')}`} min={1} max={12} value={w.weekendsAhead} onChange={(weekendsAhead) => setWhen({ weekendsAhead })} /></F>
            <F half name="Leave on" words="day depart" changed={chw('departDays')}><DayPicks label="Leave on" days={w.departDays} options={[3, 4, 5, 6]} onChange={(departDays) => setWhen({ departDays })} /></F>
            <F half name="Come back on" words="day return" changed={chw('returnDays')}><DayPicks label="Come back on" days={w.returnDays} options={[6, 0, 1, 2]} onChange={(returnDays) => setWhen({ returnDays })} /></F>
          </>
        )}
        {w.kind === 'window' && (
          <>
            <F half name="Earliest out" words="date from" changed={chw('from')}><DateTime label="Earliest out" type="date" value={w.from} onChange={(from) => setWhen({ from })} /></F>
            <F half name="Latest back" words="date to" changed={chw('to')}><DateTime label="Latest back" type="date" value={w.to} onChange={(to) => setWhen({ to })} /></F>
            <F half name="Nights, at least" words="min" changed={chw('nightsMin')}><Num label="Nights, at least" value={w.nightsMin} onChange={(v) => setWhen({ nightsMin: v ?? 0 })} /></F>
            <F half name="Nights, at most" words="max" changed={chw('nightsMax')}><Num label="Nights, at most" value={w.nightsMax} onChange={(v) => setWhen({ nightsMax: v ?? w.nightsMin })} /></F>
            <F name="Days you’re free" words="weekdays" changed={chw('freeDays')}>
              <span className="label">Days you’re free</span>
              <Seg
                label="Days you’re free"
                value={freeKind}
                onChange={(v) => setWhen({ freeDays: v === 'any' ? [] : v === 'weekend' ? WEEKEND : freeKind === 'pick' ? w.freeDays : [4, 5, 6, 0] })}
                options={[['any', 'Any day'], ['weekend', 'Weekends only'], ['pick', 'Pick days']]}
              />
              {freeKind === 'pick' && <DayPicks label="Every day of the trip must be one of" days={w.freeDays} options={[1, 2, 3, 4, 5, 6, 0]} onChange={(freeDays) => setWhen({ freeDays })} />}
              {w.freeDays.length > 0 && w.nightsMin > maxRun(w.freeDays) - 1 && (
                <small className="muted">Your free days allow at most {Math.max(0, maxRun(w.freeDays) - 1)} nights in a row. Lower “Nights, at least”.</small>
              )}
            </F>
          </>
        )}
        {w.kind === 'exact' && (
          <>
            <F half name="Out" words="date depart" changed={chw('depart')}><DateTime label="Out" type="date" value={w.depart} onChange={(depart) => setWhen({ depart })} /></F>
            <F half name="Back" words="date return" changed={chw('ret')}><DateTime label="Back" type="date" value={w.ret} onChange={(ret) => setWhen({ ret })} /></F>
          </>
        )}
        <F half name="Free from" words="time leave after" changed={chw('leaveAfter')}><DateTime label="Free from" type="time" value={w.leaveAfter} onChange={(leaveAfter) => setWhen({ leaveAfter })} /></F>
        <F half name="Home by" words="time back" changed={chw('backBy')}><DateTime label="Home by" type="time" value={w.backBy} onChange={(backBy) => setWhen({ backBy })} /></F>
        <F name="Busy days" words="exams plans blocked blackout" changed={chw('blackouts')}>
          <span className="label">Busy days (exams, plans)</span>
          <div className="s-add">
            <input className="input" type="date" aria-label="Busy day" value={blackout} onChange={(e) => setBlackout(e.target.value)} />
            <button type="button" className="btn lt" disabled={!blackout} onClick={() => { setWhen({ blackouts: [...new Set([...w.blackouts, blackout])].sort() }); setBlackout(''); }}>Block</button>
          </div>
          {w.blackouts.length > 0 && (
            <div className="tags">
              {w.blackouts.map((d) => (
                <button key={d} type="button" className="tag" aria-label={`Unblock ${shortDay(d)}`} onClick={() => setWhen({ blackouts: w.blackouts.filter((x) => x !== d) })}>
                  {shortDay(d)}<span className="x" aria-hidden="true">×</span>
                </button>
              ))}
            </div>
          )}
        </F>
      </Sec>

      <Sec {...sec('how')} title="Getting there" sum={modesOn.length === MODES.length ? 'Anything' : modesOn.map((m) => MODE_LABEL[m]).join(', ') || 'Nothing picked'}>
        <F name="Ways to travel" words="modes train coach bus plane flight fly ferry boat rideshare drive car" changed={ch('modes')}>
          <span className="label">Ways to travel</span>
          <div className="s-modes">
            {MODES.map((m: Mode) => (
              <button key={m} type="button" aria-pressed={spec.modes[m]} onClick={() => set({ modes: { ...spec.modes, [m]: !spec.modes[m] } })} title={MODE_HINT[m]}>
                <ModeIcon mode={m} />
                {MODE_LABEL[m]}
              </button>
            ))}
          </div>
        </F>
        <F name="Longest journey, one way" words="hours max leg" changed={ch('maxLegHours')}><Slide label={`Longest journey one way: ${spec.maxLegHours} h`} min={1} max={30} value={spec.maxLegHours} onChange={(maxLegHours) => set({ maxLegHours })} /></F>
        <F name="Longest stretch on each" words="hours limit per mode train coach plane ferry" changed={ch('modeMaxHours')}>
          <span className="label">Longest stretch on each. 0 means no extra limit</span>
          {modesOn.map((m) => {
            const v = spec.modeMaxHours[m] ?? 0;
            return (
              <label key={m} className="s-limit">
                <ModeIcon mode={m} />
                <span>{MODE_LABEL[m]}</span>
                <input type="range" min={0} max={24} value={v} aria-label={`Longest ${MODE_LABEL[m]} stretch, hours`}
                  onChange={(e) => { const k = Number(e.target.value); const next = { ...spec.modeMaxHours }; if (k) next[m] = k; else delete next[m]; set({ modeMaxHours: next }); }} />
                <b>{v ? `${v} h` : 'any'}</b>
              </label>
            );
          })}
        </F>
        <F name="Time there, at least" words="hours min destination" changed={ch('minHoursThere')}><Slide label={`Time there, at least: ${spec.minHoursThere} h`} min={0} max={120} step={2} value={spec.minHoursThere} onChange={(minHoursThere) => set({ minHoursThere })} /></F>
        <F half name="Most changes" words="transfers max" changed={ch('maxTransfers')}><Num label="Most changes" value={spec.maxTransfers} onChange={(v) => set({ maxTransfers: v ?? 9 })} max={9} /></F>
        <F half name="Travelers" words="people group" changed={ch('travellers')}><Num label="Travelers" value={spec.travellers} min={1} max={9} onChange={(v) => set({ travellers: Math.max(1, v ?? 1) })} /></F>
        <F name="Travel overnight" words="night train sleeper" changed={ch('overnight')}><Tick checked={spec.overnight} onChange={(overnight) => set({ overnight })} hint="Night trains, coaches and ferries">Travel overnight</Tick></F>
      </Sec>

      <Sec {...sec('money')} title="Money" sum={spec.budgetTotal != null ? `${sign(cur)}${moneyIn(spec.budgetTotal)} all in` : spec.budgetTransport != null ? `${sign(cur)}${moneyIn(spec.budgetTransport)} for travel` : 'No limit'}>
        <F name="Currency" words={CURRENCIES.map((c) => `${c} ${CURRENCY_NAME[c]}`).join(' ')} changed={ch('currency')}>
          <label className="field">
            <span className="label">Currency (approximate rates)</span>
            <select className="input" value={cur} onChange={(e) => set({ currency: e.target.value as Currency })}>
              {CURRENCIES.map((c) => <option key={c} value={c}>{c}, {CURRENCY_NAME[c]}</option>)}
            </select>
          </label>
        </F>
        <F half name="Travel budget" words="max price fare return" changed={ch('budgetTransport')}><Num label="Travel budget" suffix={`${sign(cur)} return`} value={moneyIn(spec.budgetTransport)} onChange={(v) => set({ budgetTransport: moneyOut(v) })} /></F>
        <F half name="All-in budget" words="max total price" changed={ch('budgetTotal')}><Num label="All-in budget" suffix={`${sign(cur)} each`} value={moneyIn(spec.budgetTotal)} onChange={(v) => set({ budgetTotal: moneyOut(v) })} /></F>
        <F name="Where you sleep" words="stay hostel hotel friends budget room bed" changed={ch('stayStyle')}>
          <span className="label">Where you sleep</span>
          <Seg<StayStyle> label="Where you sleep" value={spec.stayStyle} onChange={(stayStyle) => set({ stayStyle })} options={[['free', 'Friends'], ['hostel', 'Hostel'], ['budget', 'Budget room'], ['mid', 'Hotel']]} />
        </F>
        <F name="How you eat" words="food self-cater cheap restaurants" changed={ch('foodStyle')}>
          <span className="label">How you eat</span>
          <Seg<FoodStyle> label="How you eat" value={spec.foodStyle} onChange={(foodStyle) => set({ foodStyle })} options={[['self', 'Self-cater'], ['cheap', 'Cheap eats'], ['restaurants', 'Restaurants']]} />
        </F>
        <F name="Count sights and activities" words="museum tickets" changed={ch('includeSights')}><Tick checked={spec.includeSights} onChange={(includeSights) => set({ includeSights })} hint="A museum, tour or entry fee each day">Count sights and activities</Tick></F>
        <F name="Under 26" words="youth student age" changed={ch('under26')}><Tick checked={spec.under26} onChange={(under26) => set({ under26 })} hint="Youth fares on most European railways">Under 26</Tick></F>
        <F name="Rail discount card" words="railcard bahncard" changed={ch('railcard')}><Tick checked={spec.railcard} onChange={(railcard) => set({ railcard })} hint="Railcard, BahnCard, Carta Freccia and so on">I have a rail discount card</Tick></F>
        <F name="Checked bag on flights" words="luggage baggage" changed={ch('checkedBag')}><Tick checked={spec.checkedBag} onChange={(checkedBag) => set({ checkedBag })} hint="Otherwise flights assume a free under-seat bag">Checked bag on flights</Tick></F>
      </Sec>

      <Sec {...sec('rank')} title="What matters" sum={`Sorted by ${SORT[spec.sort].toLowerCase()}`}>
        {([
          ['price', 'Low price'],
          ['time', 'Short journeys'],
          ['interest', 'Matches my interests'],
          ['hoursThere', 'More time there'],
          ['comfort', 'Fewer changes'],
        ] as [keyof SearchSpec['weights'], string][]).map(([k, label]) => (
          <F key={k} name={label} words="weight importance ranking best match" changed={spec.weights[k] !== DEFAULT_SPEC.weights[k]}>
            <Slide label={`${label}: ${spec.weights[k]} of 10`} min={0} max={10} value={spec.weights[k]} onChange={(v) => set({ weights: { ...spec.weights, [k]: v } })} />
          </F>
        ))}
        <F name="Sort by" words="order results" changed={ch('sort')}>
          <label className="field">
            <span className="label">Sort by</span>
            <select className="input" value={spec.sort} onChange={(e) => set({ sort: e.target.value as SortKey })}>
              {(Object.keys(SORT) as SortKey[]).map((k) => <option key={k} value={k}>{SORT[k]}</option>)}
            </select>
          </label>
        </F>
        <F name="Google flight fares too" words="live airlines serpapi" changed={ch('live')}>
          <Tick
            checked={spec.live && hasLive}
            onChange={(live) => set({ live })}
            hint={hasLive ? (quota ? `More airlines. ${quota.left} of ${quota.total} free lookups left this month` : 'More airlines, from Google’s fares') : 'Needs a free SerpApi key on the server. Ryanair fares work without it'}
          >
            Google flight fares too
          </Tick>
        </F>
      </Sec>
    </Filter>
  );
}
