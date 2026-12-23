// Real passenger ferry crossings, port to port. A journey over water always goes through one of
// these pairs, so there is no sailing where no ship runs. Hours are typical, not a timetable.
import { haversine } from './geo';

type Port = [name: string, lat: number, lon: number, land: string];
const P = {
  holyhead: ['Holyhead', 53.31, -4.63, 'eurasia'], cairnryan: ['Cairnryan', 54.98, -5.02, 'eurasia'], fishguard: ['Fishguard', 52.0, -4.98, 'eurasia'],
  cherbourg: ['Cherbourg', 49.64, -1.62, 'eurasia'], roscoff: ['Roscoff', 48.72, -3.97, 'eurasia'],
  dublin: ['Dublin', 53.35, -6.21, 'ireland'], belfast: ['Belfast', 54.62, -5.9, 'ireland'], rosslare: ['Rosslare', 52.25, -6.34, 'ireland'], cork: ['Cork', 51.82, -8.28, 'ireland'],
  barcelona: ['Barcelona', 41.37, 2.18, 'eurasia'], valencia: ['Valencia', 39.45, -0.32, 'eurasia'], denia: ['Dénia', 38.84, 0.11, 'eurasia'],
  palma: ['Palma', 39.56, 2.63, 'balearics'], ibiza: ['Ibiza', 38.91, 1.44, 'balearics'],
  toulon: ['Toulon', 43.12, 5.93, 'eurasia'], nice: ['Nice', 43.69, 7.28, 'eurasia'], marseille: ['Marseille', 43.31, 5.37, 'eurasia'],
  livorno: ['Livorno', 43.55, 10.3, 'eurasia'], civitavecchia: ['Civitavecchia', 42.09, 11.79, 'eurasia'], genoa: ['Genoa', 44.41, 8.91, 'eurasia'], naples: ['Naples', 40.84, 14.26, 'eurasia'],
  ajaccio: ['Ajaccio', 41.92, 8.74, 'corsica'], bastia: ['Bastia', 42.7, 9.45, 'corsica'], bonifacio: ['Bonifacio', 41.39, 9.16, 'corsica'],
  olbia: ['Olbia', 40.92, 9.52, 'sardinia'], portoTorres: ['Porto Torres', 40.84, 8.4, 'sardinia'], cagliari: ['Cagliari', 39.21, 9.11, 'sardinia'], santaTeresa: ['Santa Teresa', 41.24, 9.19, 'sardinia'],
  villa: ['Villa San Giovanni', 38.22, 15.63, 'eurasia'], messina: ['Messina', 38.19, 15.56, 'sicily'], palermo: ['Palermo', 38.13, 13.37, 'sicily'], pozzallo: ['Pozzallo', 36.73, 14.85, 'sicily'],
  valletta: ['Valletta', 35.89, 14.51, 'malta'],
  tunis: ['Tunis', 36.8, 10.3, 'africa'], tangier: ['Tangier', 35.79, -5.81, 'africa'], tarifa: ['Tarifa', 36.01, -5.6, 'eurasia'],
  piraeus: ['Piraeus', 37.94, 23.64, 'eurasia'], mykonos: ['Mykonos', 37.46, 25.32, 'greek-islands'], naxos: ['Naxos', 37.11, 25.37, 'greek-islands'],
  santorini: ['Santorini', 36.39, 25.43, 'greek-islands'], milos: ['Milos', 36.72, 24.45, 'greek-islands'], rhodes: ['Rhodes', 36.45, 28.23, 'greek-islands'],
  corfu: ['Corfu', 39.63, 19.91, 'greek-islands'], zakynthos: ['Zakynthos', 37.78, 20.9, 'greek-islands'],
  igoumenitsa: ['Igoumenitsa', 39.5, 20.26, 'eurasia'], kyllini: ['Kyllini', 37.94, 21.14, 'eurasia'],
  heraklion: ['Heraklion', 35.34, 25.14, 'crete'], chania: ['Chania', 35.49, 24.08, 'crete'],
  split: ['Split', 43.5, 16.44, 'eurasia'], hvar: ['Hvar', 43.17, 16.44, 'croatian-islands'],
  nynashamn: ['Nynäshamn', 58.9, 17.95, 'eurasia'], visby: ['Visby', 57.64, 18.28, 'gotland'],
  huelva: ['Huelva', 37.25, -6.95, 'eurasia'], lasPalmas: ['Las Palmas', 28.14, -15.42, 'canaries'],
  hirtshals: ['Hirtshals', 57.59, 9.96, 'eurasia'], torshavn: ['Tórshavn', 62.0, -6.77, 'faroe'], seydisfjordur: ['Seyðisfjörður', 65.26, -14.01, 'iceland'],
  dar: ['Dar es Salaam', -6.82, 39.29, 'africa'], stoneTown: ['Stone Town', -6.16, 39.19, 'zanzibar'],
  fukuoka: ['Fukuoka', 33.6, 130.4, 'japan'], busan: ['Busan', 35.1, 129.04, 'korea'],
  ketapang: ['Ketapang', -8.14, 114.4, 'indonesia-java'], gilimanuk: ['Gilimanuk', -8.16, 114.44, 'bali'],
} satisfies Record<string, Port>;

const ROUTES: [keyof typeof P, keyof typeof P, number][] = [
  ['holyhead', 'dublin', 3.25], ['cairnryan', 'belfast', 2.25], ['fishguard', 'rosslare', 3.5], ['cherbourg', 'dublin', 18], ['roscoff', 'cork', 14],
  ['barcelona', 'palma', 7.5], ['valencia', 'palma', 7.5], ['denia', 'ibiza', 2.5], ['barcelona', 'ibiza', 9],
  ['nice', 'ajaccio', 6.5], ['toulon', 'ajaccio', 8], ['marseille', 'ajaccio', 11], ['livorno', 'bastia', 4],
  ['livorno', 'olbia', 7.5], ['civitavecchia', 'olbia', 6.5], ['genoa', 'portoTorres', 11], ['naples', 'cagliari', 14], ['bonifacio', 'santaTeresa', 1],
  ['villa', 'messina', 0.5], ['naples', 'palermo', 10.5], ['genoa', 'palermo', 20], ['pozzallo', 'valletta', 1.75],
  ['palermo', 'tunis', 11], ['civitavecchia', 'tunis', 22], ['genoa', 'tunis', 24], ['marseille', 'tunis', 21], ['tarifa', 'tangier', 1],
  ['piraeus', 'mykonos', 4.5], ['piraeus', 'naxos', 5], ['piraeus', 'santorini', 7], ['piraeus', 'milos', 4.5], ['piraeus', 'rhodes', 15],
  ['piraeus', 'heraklion', 9], ['piraeus', 'chania', 9], ['santorini', 'heraklion', 2], ['igoumenitsa', 'corfu', 1.25], ['kyllini', 'zakynthos', 1.25],
  ['split', 'hvar', 1], ['nynashamn', 'visby', 3.25], ['huelva', 'lasPalmas', 32], ['hirtshals', 'torshavn', 36], ['torshavn', 'seydisfjordur', 19],
  ['dar', 'stoneTown', 2], ['fukuoka', 'busan', 3.75], ['ketapang', 'gilimanuk', 0.75],
];

/** Lands that are really several islands: "same land" there doesn't mean you can drive across. */
const ARCHIPELAGO = new Set(['balearics', 'greek-islands', 'canaries', 'hawaii', 'azores', 'philippines', 'caribbean', 'new-zealand']);

export interface Spot { lat: number; lon: number; land: string }
export interface Crossing {
  from: string;
  to: string;
  hours: number;
  /** km overland to the port, and from the far port to the place */
  toPortKm: number;
  fromPortKm: number;
}

/** Can you get between two spots without a boat? */
export function sameGround(a: Spot, b: Spot): boolean {
  if (a.land !== b.land) return false;
  return !ARCHIPELAGO.has(a.land) || haversine(a.lat, a.lon, b.lat, b.lon) <= 30;
}

/** The quickest single crossing between two spots, or null when no ship links them. */
export function bestCrossing(a: Spot, b: Spot, maxHours = Infinity): Crossing | null {
  if (sameGround(a, b)) return null;
  let best: Crossing | null = null;
  let bestH = Infinity;
  for (const [x, y, hours] of ROUTES) {
    if (hours > maxHours) continue;
    for (const [s, e] of [[P[x], P[y]], [P[y], P[x]]] as [Port, Port][]) {
      if (!sameGround(a, { lat: s[1], lon: s[2], land: s[3] }) || !sameGround({ lat: e[1], lon: e[2], land: e[3] }, b)) continue;
      const toPortKm = haversine(a.lat, a.lon, s[1], s[2]);
      const fromPortKm = haversine(e[1], e[2], b.lat, b.lon);
      const h = hours + ((toPortKm + fromPortKm) * 1.25) / 80;
      if (h < bestH) { bestH = h; best = { from: s[0], to: e[0], hours, toPortKm, fromPortKm }; }
    }
  }
  return best;
}
