/** Places with a hand-written plan, kept apart from the plans themselves so lists stay light. */
export const GUIDE_IDS = new Set(['perugia', 'bologna', 'siena', 'genoa', 'verona', 'turin', 'rome', 'bari', 'budapest', 'krakow', 'cinque-terre']);
/** Places with a street map in public/guides. */
export const MAP_IDS = new Set([
  ...GUIDE_IDS,
  'amsterdam', 'athens', 'barcelona', 'berlin', 'bratislava', 'brno', 'bruges', 'brussels',
  'cesky-krumlov', 'cologne', 'copenhagen', 'dresden', 'dublin', 'dubrovnik', 'edinburgh',
  'florence', 'gdansk', 'ghent', 'granada', 'graz', 'hamburg', 'istanbul', 'leipzig', 'lisbon',
  'ljubljana', 'london', 'lyon', 'madrid', 'milan', 'munich', 'naples', 'nice', 'nuremberg',
  'palermo', 'paris', 'porto', 'prague', 'riga', 'salzburg', 'seville', 'sofia', 'split',
  'tallinn', 'valencia', 'venice', 'vienna', 'vilnius', 'warsaw', 'wroclaw', 'zagreb',
]);
