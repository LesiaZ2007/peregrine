// Finds a named place near a town, on OpenStreetMap data through Transitous. Attribution: https://transitous.org/sources/
import 'server-only';
import { TRANSITOUS_AGENT } from './agent';
import { haversine } from '../geo';
import { sameName } from '../plan';

const URL_ = 'https://api.transitous.org/api/v1/geocode';
const CAP = 1000;
/** how far a trip out of town can be */
const REACH_KM = 70;
/** how far a stop in a big city can be from its center */
const CITY_KM = 15;
const IN_TOWN_KM = 4;
/** names every other town has too: only believed close by */
const COMMON = /^(der |the |old |main |stary |altes? )*(market( square| hall)?|markt(platz|halle)?|rynek|town( square| hall)?|main square|hauptplatz|rathaus(platz)?|altstadt|city cent(er|re)|cent(er|re|rum|ro)|square|castle|cathedral|botanical gardens?|river ?(walk|side|front)|promenade|piazza|plaza( mayor)?|duomo)$/i;
const BUSINESS = /hotel|hostel|guest|restaurant|fast_food|cafe|bar_|pub_|shop|store|clothes|gift|carpet|toys|convenience|supermarket/;
const cache = new Map<string, Spot | null>();

export interface Spot { lat: number; lon: number }
interface Hit { type: string; name: string; category?: string; lat: number; lon: number }

async function ask(text: string, near: Spot): Promise<Hit[]> {
  const q = new URLSearchParams({ text, language: 'en', place: `${near.lat},${near.lon}`, placeBias: '5' });
  const res = await fetch(`${URL_}?${q}`, {
    headers: { 'User-Agent': TRANSITOUS_AGENT }, cache: 'no-store', signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error(`Transitous ${res.status}`);
  return (await res.json()) as Hit[];
}

/** The nearest place with that name, null if there is none, undefined if we couldn't ask. Only trips out of town (`away`) may be far off; `least` skips a street in town named after the place you mean. */
export async function findSpot(name: string, town: string, near: Spot, away = false, least = 0): Promise<Spot | null | undefined> {
  const key = `${name.toLowerCase()}|${near.lat.toFixed(2)},${near.lon.toFixed(2)}|${away}|${least}`;
  if (cache.has(key)) return cache.get(key);
  try {
    const nearest = (hits: Hit[]) => hits
      // "Via Orvieto" is a street in the next town, not Orvieto
      .filter((h) => !(least > 0 && h.type === 'ADDRESS') && sameName(name, h.name) && !/parking|office|ticket|toll/.test(h.category ?? ''))
      .map((h) => {
        const km = haversine(near.lat, near.lon, h.lat, h.lon);
        // the place itself beats a longer name, a business or a stop named after it. For a trip out of town, near matters little
        const off = (h.name.toLowerCase() === name.toLowerCase() ? 0 : 3) + (BUSINESS.test(h.category ?? '') ? 3 : 0) + (h.type === 'STOP' ? 1 : 0);
        return { lat: h.lat, lon: h.lon, km, rank: (away ? km / 10 : km) + off };
      })
      .filter((h) => h.km >= least && h.km <= (COMMON.test(name) ? IN_TOWN_KM : away ? REACH_KM : CITY_KM))
      .sort((a, b) => a.rank - b.rank)[0];
    const hits = await ask(name, near);
    let best = nearest(hits);
    // "Markt" is in every town: when the match is far off, ask again with the town's name
    if (!best || best.km > IN_TOWN_KM) best = nearest([...hits, ...(await ask(`${name} ${town}`, near))]);
    const spot = best ? { lat: Number(best.lat.toFixed(4)), lon: Number(best.lon.toFixed(4)) } : null;
    if (cache.size >= CAP) cache.delete(cache.keys().next().value as string);
    cache.set(key, spot);
    return spot;
  } catch {
    return undefined;
  }
}
