// Hand-written weekend plans, with sights and photo credits. City maps live in public/guides/<id>.json,
// photos in public/guides/<id>.webp (main), <id>-s.webp (small) and <id>-1..3.webp (sights).
export interface PlanStop { title: string; text: string; lat: number; lon: number }
export interface Sight { name: string; text: string; ratio: number; by: string; license: string }
export interface Guide {
  /** six stops: first evening, next morning, afternoon, evening, last morning, last afternoon */
  plan: PlanStop[];
  note?: string;
  sights: Sight[];
  /** who took the main photo */
  photoBy: string;
}

export const GUIDES: Record<string, Guide> = {
  "perugia": {
    photoBy: "Messer Amanuense Perusino (CC BY-SA 4.0)",
    plan: [
      { title: "Corso Vannucci", text: "Join the evening stroll down the main street and find dinner.", lat: 43.1103, lon: 12.3886 },
      { title: "Fontana Maggiore", text: "Start at the fountain, then the National Gallery of Umbria next door.", lat: 43.1122, lon: 12.3888 },
      { title: "Rocca Paolina", text: "Walk the buried streets under the old fortress.", lat: 43.1083, lon: 12.3882 },
      { title: "University side", text: "Cheap plates and bars around the students’ end of town.", lat: 43.1137, lon: 12.3872 },
      { title: "Etruscan Arch", text: "The city’s ancient gate, then the lanes above it.", lat: 43.1144, lon: 12.3897 },
      { title: "Assisi", text: "A short train ride to the basilica of Saint Francis.", lat: 43.0707, lon: 12.6196 },
    ],
    sights: [
      { name: "Fontana Maggiore", text: "The medieval fountain at the center of the main square.", ratio: 1.327, by: "Georges Jansoone (JoJan)", license: "CC BY 3.0" },
      { name: "Rocca Paolina", text: "A 1540s papal fortress you can still walk through.", ratio: 1.333, by: "Superchilum", license: "CC BY-SA 4.0" },
      { name: "Assisi", text: "The basilica of Saint Francis, a local train ride away.", ratio: 1.5, by: "Berthold Werner", license: "Public domain" },
    ],
  },
  "bologna": {
    photoBy: "Fabio Ciminelli (CC BY-SA 4.0)",
    note: "Tower climbs come and go with repairs. Check before you count on one.",
    plan: [
      { title: "The Quadrilatero", text: "Aperitivo in the old market lanes behind the square.", lat: 44.4932, lon: 11.3446 },
      { title: "Piazza Maggiore", text: "The big square and the huge unfinished basilica on it.", lat: 44.4938, lon: 11.3427 },
      { title: "The Two Towers", text: "See them lean from the street, then the old anatomy theater at the Archiginnasio.", lat: 44.4943, lon: 11.3468 },
      { title: "Via Zamboni", text: "Tagliatelle al ragù, then the student bars.", lat: 44.4965, lon: 11.3512 },
      { title: "Madonna di San Luca", text: "Walk up under the long covered arcade for the view.", lat: 44.48, lon: 11.298 },
      { title: "Santo Stefano", text: "A knot of old churches on a quiet square.", lat: 44.492, lon: 11.3488 },
    ],
    sights: [
      { name: "The Two Towers", text: "Both lean, and they are the symbol of the city.", ratio: 0.764, by: "Vanni Lazzari", license: "CC BY-SA 4.0" },
      { name: "Piazza Maggiore", text: "The big central square, good for a slow evening.", ratio: 0.75, by: "Nick.mon", license: "CC0" },
      { name: "Madonna di San Luca", text: "A hilltop basilica above the city.", ratio: 1.779, by: "Alex.J.Collins", license: "CC BY-SA 4.0" },
    ],
  },
  "siena": {
    photoBy: "Zairon (CC BY 4.0)",
    plan: [
      { title: "Piazza del Campo", text: "See the shell-shaped square lit up on your first night.", lat: 43.3183, lon: 11.3314 },
      { title: "Siena Cathedral", text: "Go early, for the striped marble and the inlaid floor.", lat: 43.3177, lon: 11.329 },
      { title: "Pinacoteca Nazionale", text: "Gold-backed Sienese paintings in an old palace.", lat: 43.3156, lon: 11.3306 },
      { title: "Medici fortress", text: "Walk the walls at dusk, then a glass of Chianti in town.", lat: 43.3218, lon: 11.324 },
      { title: "Torre del Mangia", text: "Climb the tower before the square fills up.", lat: 43.3181, lon: 11.3322 },
      { title: "San Domenico", text: "A plain brick church with the best view of the cathedral.", lat: 43.3197, lon: 11.3269 },
    ],
    sights: [
      { name: "Piazza del Campo", text: "The shell-shaped square where the Palio is run.", ratio: 1.688, by: "Ricardo André Frantz", license: "CC BY-SA 3.0" },
      { name: "Siena Cathedral", text: "Striped marble outside and in.", ratio: 1.112, by: "Raimond Spekking", license: "CC BY-SA 4.0" },
      { name: "Torre del Mangia", text: "The tower over the square, finished in 1348.", ratio: 1.51, by: "David McSpadden", license: "CC BY 2.0" },
    ],
  },
  "genoa": {
    photoBy: "Quintin Soloviev (CC BY 4.0)",
    plan: [
      { title: "The old alleys", text: "Focaccia and a wander through the narrow lanes.", lat: 44.4098, lon: 8.9312 },
      { title: "Genoa Cathedral", text: "Black and white stripes, with a pair of stone lions.", lat: 44.4075, lon: 8.9316 },
      { title: "Palazzo Rosso", text: "One of the merchant palaces on Via Garibaldi.", lat: 44.4112, lon: 8.9322 },
      { title: "Old Harbor", text: "Pesto for dinner, then a walk along the water.", lat: 44.4095, lon: 8.9265 },
      { title: "Boccadasse", text: "A fishing village inside the city, good for a slow coffee.", lat: 44.3897, lon: 8.9733 },
      { title: "The Lanterna", text: "The lighthouse that watches over the port.", lat: 44.4045, lon: 8.9047 },
    ],
    sights: [
      { name: "Boccadasse", text: "An old fishing village inside the city.", ratio: 1.5, by: "Frabckpckr96", license: "CC BY-SA 4.0" },
      { name: "Genoa Cathedral", text: "Black and white stripes in the old town.", ratio: 0.713, by: "Julian Lupyan", license: "CC0" },
      { name: "The Lanterna", text: "The lighthouse that is the city’s landmark.", ratio: 0.664, by: "Carlo grifone", license: "CC BY-SA 4.0" },
    ],
  },
  "verona": {
    photoBy: "Hoppend (CC0)",
    plan: [
      { title: "Piazza delle Erbe", text: "Spritz and dinner around the old market square.", lat: 45.4431, lon: 10.9972 },
      { title: "Verona Arena", text: "The Roman amphitheater, before the crowds.", lat: 45.4389, lon: 10.9944 },
      { title: "Castelvecchio", text: "The castle museum and its brick bridge over the river.", lat: 45.4397, lon: 10.9878 },
      { title: "An old osteria", text: "Risotto and a glass of Amarone in the back streets.", lat: 45.4445, lon: 10.9995 },
      { title: "Ponte Pietra", text: "Cross the stone bridge and climb the hill for the view.", lat: 45.4477, lon: 10.9999 },
      { title: "Juliet’s house", text: "Peek at the balcony on your way out of town.", lat: 45.4419, lon: 10.9985 },
    ],
    sights: [
      { name: "Verona Arena", text: "A Roman amphitheater that still hosts opera.", ratio: 1.779, by: "Claconvr", license: "CC BY-SA 4.0" },
      { name: "Castelvecchio", text: "The old castle and its brick bridge over the river.", ratio: 1.442, by: "Arne Müseler", license: "CC BY-SA 3.0 de" },
      { name: "Piazza delle Erbe", text: "The market square, once the Roman forum.", ratio: 0.795, by: "Didier Descouens", license: "CC BY-SA 4.0" },
    ],
  },
  "turin": {
    photoBy: "Zairon (CC BY-SA 4.0)",
    plan: [
      { title: "Piazza San Carlo", text: "An easy first walk, under the lit arcades.", lat: 45.0677, lon: 7.6826 },
      { title: "Egyptian Museum", text: "One of the great Egyptian collections. Give it the morning.", lat: 45.0686, lon: 7.6844 },
      { title: "Mole Antonelliana", text: "The cinema museum inside the spire.", lat: 45.0689, lon: 7.6931 },
      { title: "Quadrilatero Romano", text: "Aperitivo with snacks in the oldest streets.", lat: 45.0752, lon: 7.68 },
      { title: "Monte dei Cappuccini", text: "Over the river and up, for the Alps on a clear day.", lat: 45.0597, lon: 7.6972 },
      { title: "Palazzo Madama", text: "A last look, and a bicerin nearby, before you leave.", lat: 45.0709, lon: 7.6858 },
    ],
    sights: [
      { name: "Mole Antonelliana", text: "The spire on the skyline, home of the cinema museum.", ratio: 0.65, by: "Gunnar Klack", license: "CC BY-SA 4.0" },
      { name: "Piazza San Carlo", text: "One of the main squares, lined with arcades.", ratio: 1.493, by: "chensiyuan", license: "CC BY-SA 4.0" },
      { name: "Palazzo Madama", text: "A palace that held Italy’s first senate.", ratio: 1.875, by: "Lurens", license: "CC BY-SA 4.0" },
    ],
  },
  "rome": {
    photoBy: "Jebulon (CC0)",
    plan: [
      { title: "Trevi Fountain", text: "Best after dark, on the way to dinner.", lat: 41.9008, lon: 12.4831 },
      { title: "Colosseum", text: "Book a morning slot and pair it with the Forum.", lat: 41.8903, lon: 12.4922 },
      { title: "Pantheon", text: "Look up at the open dome, then coffee close by.", lat: 41.8986, lon: 12.4768 },
      { title: "Trastevere", text: "Dinner across the river in the busiest lanes.", lat: 41.8894, lon: 12.4697 },
      { title: "St. Peter’s", text: "The basilica and the square, as early as you can.", lat: 41.9022, lon: 12.4545 },
      { title: "Piazza Navona", text: "Fountains, then pizza al taglio before you leave.", lat: 41.899, lon: 12.4731 },
    ],
    sights: [
      { name: "Colosseum", text: "The great amphitheater beside the Forum.", ratio: 1.426, by: "FeaturedPics", license: "CC BY-SA 4.0" },
      { name: "Pantheon", text: "An ancient temple with an open dome.", ratio: 1.241, by: "NikonZ7II", license: "CC BY-SA 4.0" },
      { name: "Trevi Fountain", text: "The 18th-century fountain everyone throws a coin in.", ratio: 1.5, by: "NikonZ7II", license: "CC BY-SA 4.0" },
    ],
  },
  "bari": {
    photoBy: "Benjamin Smith (CC BY-SA 4.0)",
    plan: [
      { title: "The seafront", text: "A walk along the water and focaccia barese.", lat: 41.1245, lon: 16.8755 },
      { title: "Arco Basso", text: "The street where orecchiette are made by hand.", lat: 41.129, lon: 16.8674 },
      { title: "Saint Nicholas", text: "The basilica that holds the saint’s relics.", lat: 41.1303, lon: 16.8703 },
      { title: "Piazza Mercantile", text: "Seafood and bars at the edge of the old town.", lat: 41.1272, lon: 16.8718 },
      { title: "Norman-Swabian castle", text: "The fortress, then the pale cathedral behind it.", lat: 41.1286, lon: 16.8664 },
      { title: "Polignano a Mare", text: "White houses on sea cliffs, a short train ride south.", lat: 40.996, lon: 17.22 },
    ],
    sights: [
      { name: "Saint Nicholas", text: "The basilica that holds the saint’s relics.", ratio: 1.818, by: "Holger Uwe Schmitt", license: "CC BY-SA 4.0" },
      { name: "Norman-Swabian castle", text: "A fortress at the edge of the old town.", ratio: 1.5, by: "Berthold Werner", license: "CC BY-SA 3.0" },
      { name: "Bari Cathedral", text: "Plain pale stone in the middle of the old town.", ratio: 1.4, by: "Bernard Gagnon", license: "CC0" },
    ],
  },
  "budapest": {
    photoBy: "Visions of Domino (CC BY 2.0)",
    plan: [
      { title: "Ruin bars", text: "Start at Szimpla Kert in the old Jewish quarter.", lat: 47.497, lon: 19.0632 },
      { title: "Széchenyi baths", text: "Hot outdoor pools, best when the air is cold.", lat: 47.5186, lon: 19.0819 },
      { title: "Parliament", text: "Walk the Danube bank, or book a tour inside.", lat: 47.5069, lon: 19.0456 },
      { title: "Chain Bridge", text: "Cross it once the lights are on.", lat: 47.4989, lon: 19.0436 },
      { title: "Fisherman’s Bastion", text: "Terraces over the river, quiet in the morning.", lat: 47.5022, lon: 19.0348 },
      { title: "Dohány Street Synagogue", text: "The great synagogue and its garden.", lat: 47.4958, lon: 19.0608 },
    ],
    sights: [
      { name: "Széchenyi baths", text: "One of the largest spa complexes in Europe.", ratio: 1.505, by: "Marc Ryckaert (MJJR)", license: "CC BY 3.0" },
      { name: "Parliament", text: "On the bank of the Danube, best from across the water.", ratio: 1.786, by: "Kilyann Le Hen", license: "CC BY 4.0" },
      { name: "Fisherman’s Bastion", text: "Terraces with the view over the river.", ratio: 0.75, by: "Brian Adamson", license: "CC BY 2.0" },
    ],
  },
  "krakow": {
    photoBy: "Andrzej Otrębski (CC BY-SA 4.0)",
    plan: [
      { title: "Main Market Square", text: "Pierogi, then a lap of the square at night.", lat: 50.0617, lon: 19.9365 },
      { title: "Wawel Castle", text: "The royal castle and cathedral on the hill.", lat: 50.0539, lon: 19.9347 },
      { title: "Kazimierz", text: "The old Jewish quarter and its synagogues.", lat: 50.0514, lon: 19.9486 },
      { title: "Plac Nowy", text: "Zapiekanka from a window, then the bars.", lat: 50.052, lon: 19.9449 },
      { title: "Schindler’s Factory", text: "A museum of the city under occupation. Book ahead.", lat: 50.0474, lon: 19.9618 },
      { title: "St. Mary’s Basilica", text: "Listen for the bugle call on the hour.", lat: 50.0617, lon: 19.9393 },
    ],
    sights: [
      { name: "Main Market Square", text: "The heart of the old town.", ratio: 1.4, by: "Jorge Lascar", license: "CC BY 2.0" },
      { name: "Wawel Castle", text: "The royal castle on its hill.", ratio: 1.333, by: "Monika Towiańska", license: "CC BY-SA 4.0" },
      { name: "St. Mary’s Basilica", text: "The brick church with two uneven towers on the square.", ratio: 1.435, by: "Zygmunt Put", license: "CC BY-SA 4.0" },
    ],
  },
  "cinque-terre": {
    photoBy: "Bruno Rijsman (CC BY-SA 2.0)",
    note: "Winter storms can close the paths. Check them the day before.",
    plan: [
      { title: "Riomaggiore", text: "Drop your bag and eat by the little harbor.", lat: 44.0993, lon: 9.7375 },
      { title: "Manarola", text: "The classic view is from the path across the bay.", lat: 44.1067, lon: 9.7279 },
      { title: "Corniglia", text: "The one village up on the cliff. Expect steps.", lat: 44.1197, lon: 9.7086 },
      { title: "Vernazza", text: "Dinner on the harbor under the watchtower.", lat: 44.1349, lon: 9.6836 },
      { title: "The coast path", text: "Vernazza to Monterosso, if the trail is open that day.", lat: 44.1405, lon: 9.669 },
      { title: "Monterosso", text: "The long beach, the only big one on this coast.", lat: 44.1458, lon: 9.6542 },
    ],
    sights: [
      { name: "Vernazza", text: "A small harbor under a watchtower.", ratio: 1.5, by: "Flickr user 150594450@N07", license: "CC BY 2.0" },
      { name: "Manarola", text: "Bright houses stacked above the rocks.", ratio: 1.779, by: "Timothy A. Gonsalves", license: "CC BY-SA 4.0" },
      { name: "Riomaggiore", text: "A village squeezed into a narrow valley.", ratio: 1.5, by: "Timothy A. Gonsalves", license: "CC BY-SA 4.0" },
    ],
  },
};
