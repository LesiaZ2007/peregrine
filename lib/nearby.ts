import { DEST_BY_ID } from './catalog';
import { GUIDE_IDS } from './data/guideIds';
import { DESTINATIONS } from './data/destinations';
import { haversine } from './geo';

export interface Near { id: string; name: string; country: string; text: string; lat: number; lon: number; km: number; src?: string; page?: string }

const REACH_KM = 110;
/** over water or another landmass: only a short crossing */
const HOP_KM = 45;

/** Places from our list you could see in a day from here, nearest first. */
export function nearby(lat: number, lon: number, id?: string, max = 8): Near[] {
  const all = DESTINATIONS.map((d) => ({ d, km: haversine(lat, lon, d.lat, d.lon) })).sort((a, b) => a.km - b.km);
  const land = (id && DEST_BY_ID.get(id)?.land) || all[0]?.d.land;
  return all
    .filter(({ d, km }) => d.id !== id && km > 4 && km <= (d.land === land ? REACH_KM : HOP_KM))
    .slice(0, max)
    .map(({ d, km }) => ({
      id: d.id, name: d.name, country: d.country, text: d.blurb, lat: d.lat, lon: d.lon, km: Math.round(km),
      ...(GUIDE_IDS.has(d.id) ? { src: `/guides/${d.id}-s.webp` } : d.thumb ? { src: d.thumb } : {}), ...(d.imagePage ? { page: d.imagePage } : {}),
    }));
}
