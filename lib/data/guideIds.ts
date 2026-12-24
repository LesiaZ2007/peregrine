/** Places with a hand-written plan, kept apart from the plans themselves so lists stay light. */
export const GUIDE_IDS = new Set(['perugia', 'bologna', 'siena', 'genoa', 'verona', 'turin', 'rome', 'bari', 'budapest', 'krakow', 'cinque-terre']);
/** Places with a street map in public/guides. */
export const MAP_IDS = new Set([...GUIDE_IDS]);
