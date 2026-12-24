# Peregrine

Find cheap, interesting trips from wherever you are — by train, coach, plane, ferry, shared car or your own car — with every setting yours to change. Built for people without fixed plans: students abroad hunting weekend escapes, anyone travelling on a budget.

## What it does

- **Anywhere search.** ~320 hand-picked places (dense across Europe, plus hubs worldwide), plus anything that turns up in live flight fares.
- **Every mode.** Train, coach, flight, ferry, rideshare and driving, each switchable, with limits on journey length, changes, overnight travel and time on the ground.
- **Flexible dates.** Scan the next N weekends (pick which days you can leave and come back), a date range with a min/max number of nights, or exact dates. Set when you're free and when you must be home, and block out busy days.
- **Budgets.** Travel budget, all-in budget, travellers, where you sleep (friends → hotel), under-26 fares, rail discount cards, checked bags.
- **Your ranking.** Sliders for price, journey time, interests, time there and comfort, or sort by any single one.
- **Interests.** Tap tags once to want them, twice to avoid them; filter by region, country or named places; domestic or abroad only; in-season only; skip places you've been.
- **Date ranges your way.** Any days, weekends only, or picked days (e.g. Thu–Sun): every day of a trip must be a free day.
- **What it really costs.** Travel plus beds, food, getting around and sights, itemised, with settings for where you sleep and how you eat.
- **Multi-mode journeys.** Train to the port + ferry, fly + airport coach, fly to the mainland + ferry to the island: every leg is named and priced, and the legs add up to the total.
- **Cheaper flights?** Each flight route gets the typical cheap fare for its distance, the budget airlines around both ends, and search links.
- **A plan for the days away.** Every trip page can write a plan for the hours you're there, then change it to fit what you ask for: more like one stop, something else, or a whole new plan. Needs the free Groq key; it's saved in the browser.
- **Near misses.** Places just outside your settings are listed with the reason and greyed on the map.
- **The map.** Trains, coaches and ferries drawn along their real lines, flights as arcs between airports; drag, scroll or pinch to move around.
- **Stars, compare, season plan.** Star places, compare up to four side by side, and lay out your upcoming weekends with a real price check for each.
- **Look up a place.** Search any of the ~320 places for every way there from your home base (limits off, so nothing's hidden), prices across your dates for each way, typical fares, what a day costs at each stay level, and links to Booking.com, Hostelworld, Airbnb and Google Hotels.
- **Your own limits per mode.** The longest stretch you'll do by coach, train, ferry and so on, checked leg by leg. Ways that break a limit stay visible with the reason.
- **Ask Peregrine.** A chat assistant that reads what's on screen, looks up any place or runs a fresh search itself when it needs to, answers with tables and bar charts, and can suggest settings to apply.
- **Price confidence.** Every price has a five-bar meter, from a real fare for your dates down to a rough guess, with the reason.
- **Keep things.** Wishlist, been-there places and countries, saved setups, share links, and export (backup/import .json, .csv, calendar .ics). Everything stays in the browser.

## Prices: real or estimated, always labeled

| Mode | Prices | Source |
|---|---|---|
| Flight | Real fares only, where Ryanair or Google has one. Without a live fare a rough range for the distance is shown, marked "rough estimate" in its own color, with search links and airlines to check. | Ryanair fare finder (free, no key); Google Flights via SerpApi's free plan (optional) |
| Coach | Real for the leading results and on demand; estimated otherwise | FlixBus (free, no key) |
| Train | Estimated, with real timetables on demand | Transitous (free, open data) for timetables |
| Ferry, rideshare, drive | Estimated | Links to Ferryhopper, BlaBlaCar, Google Maps, Rome2rio |

Every price carries a `live` or `est.` stamp, and estimates link to where the real price lives.

## Running it

```bash
npm install
npm run dev        # http://localhost:3001
```

Optional `.env.local`:

```
# Google Flights fares for airlines beyond Ryanair. Free plan: https://serpapi.com
SERPAPI_KEY=
```

Without a key, Ryanair and FlixBus fares still work.

```
# Chat assistant (Groq free tier): https://console.groq.com
GROQ_API_KEY=
```

Photos are Wikipedia lead images (Wikimedia Commons), refreshed with `npm run data:images`. Sights, their short descriptions (CC BY-SA) and the photos beside plan stops come from the Wikipedia API, asked by the visitor's browser one request at a time.

## Deploying

- **Vercel**: unchanged. Pushes to `main` deploy with the normal `next build`.
- **Cloudflare Workers** (free plan), via the [OpenNext adapter](https://opennext.js.org/cloudflare):

```bash
npx wrangler login
npx wrangler secret put GROQ_API_KEY     # optional, as above
npx wrangler secret put SERPAPI_KEY      # optional, as above
npm run cf:deploy    # builds .open-next/ and deploys the "peregrine" worker
npm run cf:preview   # same build, served locally by wrangler
```

Settings live in `wrangler.jsonc` and `open-next.config.ts`. The free plan allows 50 outgoing
requests per search, so `MAX_SUBREQUESTS=50` there makes a search fetch fewer live FlixBus prices
(the rest stay labeled estimates).

## Checks

```bash
npm run check      # typecheck, tests, production build
npm run data:airports   # rebuild lib/data/airports.json from OurAirports
```

## How it's built

- Next.js (App Router), TypeScript, plain CSS. No UI framework.
- `lib/search.ts` is the engine: pure, tested, takes live fares as input.
- `lib/estimate.ts` models ground and sea fares; `lib/providers/*` fetch live data; `lib/live.ts` gathers it.
- `components/RouteChart.tsx` draws the map with d3-geo in a Lambert conformal projection, the one aeronautical charts use.

## Credits

Timetables: [Transitous](https://transitous.org/sources/). Airports: [OurAirports](https://ourairports.com/data/) (public domain). Globe: NASA Blue Marble and Black Marble, borders from Natural Earth via `world-atlas`. City maps and road routes: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), routed by [OSRM](https://project-osrm.org/). Vehicles: [Kenney](https://kenney.nl/) (CC0). Fonts: Barlow (OFL). Town search: [Open-Meteo](https://open-meteo.com/) geocoding. Photos: Wikipedia / Wikimedia Commons.

## License

The code is under the [MIT License](LICENSE). Photos, map data, fonts and other credited material keep their own licenses.
