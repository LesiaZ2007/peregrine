// Photos and well-known sights from Wikipedia, asked for by the visitor's own browser: a few calls per page, one at a time.
// Rules: https://foundation.wikimedia.org/wiki/Policy:Wikimedia_Foundation_API_Usage_Guidelines
import { haversine } from './geo';
import type { PlanItem } from './plan';

const API = 'https://en.wikipedia.org/w/api.php';
const NEAR_KM = 0.5;
/** big parks and long streets have their pin well away from the article's */
const SAME_KM = 5;
const TRIP_KM = 40;
const IN_TOWN_KM = 6;

export interface Pic {
  src: string; page: string;
  /** what the photo shows, when it's something next to the stop */
  beside?: string;
  /** where Wikipedia puts the place itself */
  lat?: number; lon?: number;
}
export interface Sight { name: string; text: string; src: string; page: string; lat: number; lon: number; open: boolean }
interface Page { pageid: number; title: string; missing?: boolean; index?: number; description?: string; extract?: string; thumbnail?: { source: string }; coordinates?: { lat: number; lon: number }[] }
interface Reply { query?: { pages?: Page[]; redirects?: { from: string; to: string }[]; normalized?: { from: string; to: string }[] } }
interface Town { name: string; lat: number; lon: number }

const pageUrl = (title: string) => `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;

let line: Promise<unknown> = Promise.resolve();
let quietUntil = 0;
/** One request at a time. If Wikipedia asks us to slow down, we stop asking for as long as it says. */
function ask(params: Record<string, string>): Promise<Reply> {
  const run = async () => {
    if (Date.now() < quietUntil) throw new Error('Wikipedia is busy');
    const q = new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', origin: '*', prop: 'pageimages|coordinates|description', piprop: 'thumbnail', pithumbsize: '500', pilimit: '50', colimit: '50', ...params });
    const r = await fetch(`${API}?${q}`, { headers: { 'Api-User-Agent': 'Peregrine trip planner (open source)' }, signal: AbortSignal.timeout(8000) });
    if (r.status === 429 || r.status === 503) quietUntil = Date.now() + Math.max(60, Number(r.headers.get('retry-after')) || 0) * 1000;
    if (!r.ok) throw new Error(`Wikipedia ${r.status}`);
    return (await r.json()) as Reply;
  };
  const next = line.then(run, run);
  line = next.catch(() => {});
  return next;
}

/* ---- sights ---- */
const SEE = /\b(squares?|bridges?|castles?|cathedral|basilica|church|chapel|abbey|monastery|mosque|synagogue|temple|shrine|pagoda|museums?|galler(y|ies)|parks?|gardens?|streets?|avenue|boulevard|alley|palaces?|towers?|theat(re|er)|opera house|concert hall|neighbou?rhood|quarter|old town|historic (district|cent(re|er)|building|house|site)|medieval|hill|mountain|viewpoint|monuments?|memorial|statue|sculpture|fountain|market|bazaar|souq|fort(ress|ification)?s?|citadel|ruins|archaeological|amphitheat(re|er)|aqueduct|lighthouse|beach|promenade|pier|harbou?r|canal|lake|waterfall|zoo|aquarium|library|landmark|heritage site|castello|palazzo|piazza|plaza|tourist attraction|villa|mansion|gate|skyscraper|caves?|island|river|bay)\b/i;
const SKIP = /\b(battle|siege|war|treaty|uprising|bombing|attack|shootings?|massacre|assassination|fire|earthquake|disaster|crash|festival|contest|championship|election|protests?|riots?|company|airline|bank|newspaper|broadcaster|television|radio|university|college|school|academy|faculty|institute|ministry|parliament|embassy|court|agency|organi[sz]ation|archdiocese|diocese|stadium|arena|club|team|station|railway|metro|tram|airport|motorway|hospital|prison|municipality|capital|city in|town in|commune|province|county|region of|state|kingdom|empire|former country|constituency|ghetto|camp|hotel|shopping|destroyed|demolished|proposed|defunct|family|dynasty|language|people|cemetery|graveyard)\b/i;
/** Articles about something that happened there, or an institution, rather than somewhere to go. */
const SKIP_TITLE = /\b(battle|siege|treaty|uprising|bombing|attack|shootings?|massacre|assassination|disaster|crash|festival|contest|championship|university|school|embassy|archdiocese|diocese|stadium|arena|railway|station|metro|airport|ghetto)\b/i;
/** Better in the evening than a museum or a church, which are shut by then. */
const OPEN = /\b(squares?|bridges?|streets?|avenue|boulevard|alley|neighbou?rhood|quarter|old town|historic (district|cent(re|er))|hill|viewpoint|fountain|promenade|pier|harbou?r|canal|beach|theat(re|er)|opera house|tower|river|bay)\b/i;

/** Photos are JPEGs; drawings, maps and logos nearly always aren't. */
export const isPhoto = (src: string) => /\.(jpe?g|tiff?|webp)\b/i.test(src) && !/\.svg|(^|[^a-z])(map|logo|locator|coat_of_arms)([^a-z]|$)/i.test(src);

/** "Church in Prague, Czech Republic" says little next to the town's name: keep what it is. */
export function shortKind(description: string, town: string): string {
  if (!description) return '';
  const s = description.replace(/\s*,?\s+(located |situated )?in (the )?(?=\p{Lu}).*$/u, '').replace(new RegExp(`\\s+(of|at) ${town.replace(/[^\p{L}\p{N} ]/gu, '.')}\\b.*$`, 'iu'), '').trim();
  const t = s && !/\b(the|which|city|town|and|of|in|a)$/i.test(s) ? s : description;
  return `${t[0].toUpperCase()}${t.slice(1)}${/[.!?]$/.test(t) ? '' : '.'}`;
}
/** An article's first sentence, from "is a" on: "A palace in Venetian Gothic style, and one of the city's main landmarks." */
export function firstLine(extract: string): string | null {
  const flat = extract.replace(/\s+/g, ' ').replace(/\s*\([^()]*\)/g, '').trim();
  const m = flat.match(/\b(?:is|are|was|were) ((?:an?|the|one of)\b.*)$/);
  if (!m) return null;
  let t = m[1].replace(/[.;]\s*$/, '');
  if (t.length > 130) {
    // end at a comma or a joining word, never mid-thought
    const cut = Math.max(...[', ', '; ', ' that ', ' which ', ' and ', ' where '].map((w) => t.lastIndexOf(w, 130)));
    if (cut < 30) return null;
    t = t.slice(0, cut).replace(/[,;]?( and| that| which| where)?$/, '');
  }
  return t.length < 12 ? null : `${t[0].toUpperCase()}${t.slice(1)}.`;
}
/** "St. Peter's Church, Riga" and "Riga Cathedral (Riga)" without the town tacked on. */
export const shortName = (title: string, town: string) => title.replace(/\s*\([^)]*\)$/, '').replace(new RegExp(`,\\s*${town.replace(/[^\p{L}\p{N} ]/gu, '.')}$`, 'iu'), '');

/** The places worth a look among the articles near a town, best known first. */
export function pickSights(pages: Page[], town: Town): Sight[] {
  const kinds = new Map<string, number>();
  const seen = new Set<string>();
  const out: Sight[] = [];
  for (const p of [...pages].sort((a, b) => (a.index ?? 0) - (b.index ?? 0))) {
    const at = p.coordinates?.[0];
    const d = p.description ?? '';
    const name = shortName(p.title, town.name);
    if (!at || !p.thumbnail || !SEE.test(`${d} ${p.title}`) || SKIP.test(d) || SKIP_TITLE.test(p.title) || /\d{4}/.test(p.title)) continue;
    if (!isPhoto(p.thumbnail.source) || name.toLowerCase() === town.name.toLowerCase() || seen.has(name.toLowerCase())) continue;
    // a town can have fifty famous churches: three of a kind is plenty
    const kind = (/church|cathedral|basilica|chapel|abbey|monastery/i.test(d) ? 'church' : `${d} ${p.title}`.match(SEE)![0]).toLowerCase();
    const n = kinds.get(kind) ?? 0;
    if (n >= 3) continue;
    kinds.set(kind, n + 1);
    seen.add(name.toLowerCase());
    out.push({ name, text: shortKind(d, town.name), src: p.thumbnail.source, page: pageUrl(p.title), lat: at.lat, lon: at.lon, open: OPEN.test(d) });
  }
  return out;
}

async function firstLines(pages: string[]): Promise<Map<string, string>> {
  const say = new Map<string, string>();
  if (!pages.length) return say;
  try {
    const r = await ask({ prop: 'extracts', titles: pages.map((s) => decodeURIComponent(s.split('/wiki/')[1]).replace(/_/g, ' ')).join('|'), exintro: '1', explaintext: '1', exsentences: '1', exlimit: '20' });
    for (const p of r.query?.pages ?? []) { const t = p.extract && firstLine(p.extract); if (t) say.set(pageUrl(p.title), t); }
  } catch { /* the short descriptions will do */ }
  return say;
}

const OUT_KM = 45;
const OUT_FROM_KM = 8;
const TOWN = /\b(town|city|village|comune|commune|municipality|hamlet|resort|island|national park|nature reserve|castle|palace|abbey|monastery|archaeological site|waterfall|lake|gorge|canyon|caves?)\b/i;
const NOT_OUT = /\b(former|district of|neighbou?rhood|suburb|borough|quarter|airport|station|university|battle|province|county|region|voivodeship|canton|constituency|club|stadium|company|power|school|prison|camp|in the city of)\b/i;

/** Towns and sights outside a town, best known first, for a day out. */
export function pickOutings(pages: Page[], town: Town): Sight[] {
  return [...pages].sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).flatMap((p) => {
    const at = p.coordinates?.[0];
    const d = p.description ?? '';
    if (!at || !p.thumbnail || !isPhoto(p.thumbnail.source) || !TOWN.test(d) || NOT_OUT.test(d) || SKIP_TITLE.test(p.title)) return [];
    const km = haversine(town.lat, town.lon, at.lat, at.lon);
    if (km < OUT_FROM_KM || km > OUT_KM) return [];
    return [{ name: p.title.replace(/\s*\([^)]*\)$/, '').split(',')[0], text: shortKind(d, town.name), src: p.thumbnail.source, page: pageUrl(p.title), lat: at.lat, lon: at.lon, open: false }];
  });
}
const outingsOf = new Map<string, Promise<Sight[]>>();
export function findOutings(town: Town): Promise<Sight[]> {
  const key = `${town.lat.toFixed(3)},${town.lon.toFixed(3)}`;
  const had = outingsOf.get(key);
  if (had) return had;
  const got = ask({ generator: 'search', gsrsearch: `nearcoord:${OUT_KM}km,${town.lat},${town.lon}`, gsrlimit: '50', gsrsort: 'incoming_links_desc' }).then(async (r) => {
    const l = pickOutings(r.query?.pages ?? [], town).slice(0, 8);
    const say = await firstLines(l.map((s) => s.page));
    return l.map((s) => ({ ...s, text: say.get(s.page) ?? s.text }));
  });
  got.catch(() => outingsOf.delete(key));
  outingsOf.set(key, got);
  return got;
}

const sightsOf = new Map<string, Promise<Sight[]>>();
/** A town's best-known sights, each with a photo. Empty when there's nothing to go on. */
export function findSights(town: Town): Promise<Sight[]> {
  const key = `${town.lat.toFixed(3)},${town.lon.toFixed(3)}`;
  const had = sightsOf.get(key);
  if (had) return had;
  const near = async (km: number) => pickSights((await ask({
    generator: 'search', gsrsearch: `nearcoord:${km}km,${town.lat},${town.lon}`, gsrlimit: '50', gsrsort: 'incoming_links_desc',
  })).query?.pages ?? [], town);
  const got = near(5).then(async (l) => {
    if (l.length >= 6) return l;
    // a small town: its own sights first, then what's around it
    const have = new Set(l.map((s) => s.page));
    return [...l, ...(await near(20)).filter((s) => !have.has(s.page))];
  }).then(async (l) => {
    const say = await firstLines(l.slice(0, 20).map((s) => s.page));
    return l.map((s) => {
      const km = Math.round(haversine(town.lat, town.lon, s.lat, s.lon));
      return { ...s, text: `${say.get(s.page) ?? s.text}${km > IN_TOWN_KM ? ` ${km} km away.` : ''}` };
    });
  });
  got.catch(() => sightsOf.delete(key));
  sightsOf.set(key, got);
  return got;
}

/** A first plan from the sights: well known first, close ones in a row, and places that never shut in the evening. */
export function starterPlan(sights: Sight[], slots: string[], from: { lat: number; lon: number }): PlanItem[] {
  // stay in town when there's enough to see there
  const close = sights.filter((s) => haversine(from.lat, from.lon, s.lat, s.lon) <= IN_TOWN_KM);
  const list = close.length >= 3 ? close : sights;
  const n = Math.min(slots.length, list.length);
  const pool = list.slice(0, n);
  // a short list is spread over a long stay
  const times = Array.from({ length: n }, (_, i) => slots[Math.floor((i * slots.length) / n)]);
  let at = from;
  return times.map((when) => {
    const late = when.endsWith('evening');
    const fit = pool.filter((s) => s.open === late);
    const next = (fit.length ? fit : pool).reduce((a, b) => (haversine(at.lat, at.lon, b.lat, b.lon) < haversine(at.lat, at.lon, a.lat, a.lon) ? b : a));
    pool.splice(pool.indexOf(next), 1);
    at = next;
    return { when, title: next.name, text: next.text, lat: next.lat, lon: next.lon };
  });
}

/* ---- a photo for each stop ---- */
const pics = new Map<string, Pic | null>();
const picKey = (s: PlanItem, town: Town) => `${town.name}|${s.title}`.toLowerCase();
/** Sights already come with a photo: no need to ask again. */
export function rememberPics(sights: Sight[], town: Town) {
  for (const s of sights) pics.set(picKey({ when: '', title: s.name, text: '' }, town), { src: s.src, page: s.page, lat: s.lat, lon: s.lon });
}
export const picOf = (s: PlanItem, town: Town) => pics.get(picKey(s, town));

/** The article for a stop: its name, or what the planner says Wikipedia calls it, in the right place on earth. */
export function matchPage(s: PlanItem, town: Town, r: Reply): Page | null {
  const to = new Map([...(r.query?.normalized ?? []), ...(r.query?.redirects ?? [])].map((x) => [x.from, x.to]));
  const pages = new Map((r.query?.pages ?? []).map((p) => [p.title, p]));
  for (const name of namesFor(s, town)) {
    let t = name;
    for (let i = 0; i < 3 && to.has(t); i++) t = to.get(t)!;
    const p = pages.get(t);
    const at = p?.coordinates?.[0];
    if (!p || p.missing || !at || !p.thumbnail || !isPhoto(p.thumbnail.source) || t.toLowerCase() === town.name.toLowerCase()) continue;
    const ok = s.lat != null && s.lon != null ? haversine(s.lat, s.lon, at.lat, at.lon) <= SAME_KM : haversine(town.lat, town.lon, at.lat, at.lon) <= TRIP_KM;
    if (ok) return p;
  }
  return null;
}
function namesFor(s: PlanItem, town: Town): string[] {
  const clean = (x: string) => x.replace(/[|#<>[\]{}]/g, ' ').trim();
  return [...new Set([s.title, s.wiki ?? '', `${s.title}, ${town.name}`, `${s.title} (${town.name})`].map(clean).filter(Boolean))];
}

/** Looks up photos for stops that don't have one yet: all names in one call, then what's next door for the rest. */
export async function findPics(stops: PlanItem[], town: Town, onNew: () => void): Promise<void> {
  const want = stops.filter((s) => picOf(s, town) === undefined);
  if (!want.length) return;
  try {
    await look(want, stops, town, onNew);
  } catch {
    // no answer: show the map or the town instead of waiting for ever
    for (const s of want) if (picOf(s, town) === undefined) pics.set(picKey(s, town), null);
    onNew();
  }
}
async function look(want: PlanItem[], stops: PlanItem[], town: Town, onNew: () => void): Promise<void> {
  const taken = new Set(stops.map((s) => picOf(s, town)?.page).filter(Boolean));
  const left: PlanItem[] = [];
  for (let i = 0; i < want.length; i += 12) {
    const some = want.slice(i, i + 12);
    const r = await ask({ titles: some.flatMap((s) => namesFor(s, town)).slice(0, 50).join('|'), redirects: '1' });
    for (const s of some) {
      const p = matchPage(s, town, r);
      const page = p && pageUrl(p.title);
      if (!p || !page || taken.has(page)) { left.push(s); continue; }
      taken.add(page);
      pics.set(picKey(s, town), { src: p.thumbnail!.source, page, lat: p.coordinates![0].lat, lon: p.coordinates![0].lon });
    }
    onNew();
  }
  for (const s of left) {
    let found: Pic | null = null;
    if (s.lat != null && s.lon != null) {
      const r = await ask({ generator: 'geosearch', ggscoord: `${s.lat}|${s.lon}`, ggsradius: `${NEAR_KM * 1000}`, ggslimit: '20' });
      const km = (p: Page) => haversine(s.lat!, s.lon!, p.coordinates![0].lat, p.coordinates![0].lon);
      const p = (r.query?.pages ?? [])
        .filter((x) => x.thumbnail && x.coordinates?.[0] && SEE.test(x.description ?? '') && !SKIP.test(x.description ?? '') && !SKIP_TITLE.test(x.title) && isPhoto(x.thumbnail.source) && !taken.has(pageUrl(x.title)))
        .sort((a, b) => km(a) - km(b))[0];
      if (p) {
        found = { src: p.thumbnail!.source, page: pageUrl(p.title), beside: shortName(p.title, town.name) };
        taken.add(found.page);
      }
    }
    pics.set(picKey(s, town), found);
    onNew();
  }
}

/** A stop the map didn't know, but Wikipedia does, isn't lost after all. */
export function rescued(s: PlanItem, pic: Pic | null | undefined): PlanItem {
  return s.lost && pic && !pic.beside && pic.lat != null && pic.lon != null ? { ...s, lat: pic.lat, lon: pic.lon, lost: undefined } : s;
}
