import './catalog'; // attaches photos to places
import { DEST_BY_ID } from './catalog';
import { GUIDE_IDS } from './data/guideIds';

export interface Idea { id: string; name: string; country: string; src: string }

/** Six places at their best in each month, for pages with nothing on them yet. */
export const BY_MONTH: string[][] = [
  ['tromso', 'innsbruck', 'tenerife', 'rovaniemi', 'ortisei', 'bansko'],
  ['tenerife', 'innsbruck', 'svolvaer', 'zakopane', 'cologne', 'garmisch'],
  ['seville', 'rome', 'granada', 'athens', 'lisbon', 'valencia'],
  ['prague', 'lisbon', 'florence', 'amsterdam', 'seville', 'athens'],
  ['cinque-terre', 'porto', 'krakow', 'kotor', 'ghent', 'verona'],
  ['ljubljana', 'copenhagen', 'budapest', 'bergen', 'riga', 'bari'],
  ['annecy', 'gdansk', 'bergen', 'tallinn', 'lucerne', 'copenhagen'],
  ['san-sebastian', 'stockholm', 'gdansk', 'interlaken', 'riga', 'hamburg'],
  ['budapest', 'porto', 'split', 'bologna', 'vienna', 'bruges'],
  ['rome', 'granada', 'naples', 'siena', 'lisbon', 'athens'],
  ['venice', 'seville', 'rome', 'malaga', 'athens', 'tenerife'],
  ['vienna', 'strasbourg', 'tallinn', 'krakow', 'nuremberg', 'budapest'],
];

export const ideasByMonth = (): Idea[][] => BY_MONTH.map((ids) => ids.flatMap((id) => {
  const d = DEST_BY_ID.get(id);
  const src = GUIDE_IDS.has(id) ? `/guides/${id}-s.webp` : d?.thumb;
  return d && src ? [{ id, name: d.name, country: d.country, src }] : [];
}));
