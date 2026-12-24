import { LineBadge, MODE_LABEL, ModeIcon } from '@/components/icons';
import { MODES } from '@/lib/types';

export const metadata = { title: 'How it works · Peregrine' };

export default function About() {
  return (
    <div className="page">
      <h1>How it works</h1>
      <div className="prose">
        <p>
          Peregrine starts from where you are and looks at about three hundred places worth a trip, plus anything that turns up in live
          flight fares. For each one it works out every way to get there and back on the dates you can travel, drops what breaks your
          rules (budget, journey length, changes, hours there), then ranks the rest by the things you said matter.
        </p>
      </div>

      <section>
        <h2>Real prices and estimates</h2>
        <div className="prose">
          <p>
            Every all-in total is marked ≈, because beds and food are always estimates. Travel prices say how sure they are. <span className="stamp live">live</span> is a real fare fetched for your dates.{' '}
            <span className="stamp est">est.</span> is a model built from distance, region and how far ahead you book, with links to
            where the real price lives. Stay and spending costs are always estimates.
          </p>
        </div>
        <table className="ledger" style={{ maxWidth: 820 }}>
          <thead><tr><th>Mode</th><th>Prices</th><th>Source</th></tr></thead>
          <tbody>
            <tr><td><LineBadge mode="flight" /></td><td>Real fares only (Ryanair or Google). Without one, a rough range from typical fares for the distance is shown, clearly marked as a rough estimate, with links to look up the real price</td><td>Ryanair fare finder (free); Google Flights through SerpApi’s free plan</td></tr>
            <tr><td><LineBadge mode="bus" /></td><td>Real for the leading results and on demand; estimated otherwise</td><td>FlixBus (free)</td></tr>
            <tr><td><LineBadge mode="train" /></td><td>Estimated; real timetables on demand</td><td>Timetables from Transitous; book through Omio, Trainline or Rome2rio</td></tr>
            <tr><td><LineBadge mode="ferry" /></td><td>Estimated</td><td>Check Ferryhopper or Direct Ferries</td></tr>
            <tr><td><LineBadge mode="rideshare" /></td><td>Estimated</td><td>Check BlaBlaCar</td></tr>
            <tr><td><LineBadge mode="drive" /></td><td>Estimated fuel and tolls, split between travelers</td><td>Google Maps route</td></tr>
          </tbody>
        </table>
      </section>

      <section>
        <h2>Reading the map</h2>
        <div className="prose">
          <p>The globe is real satellite imagery. Coaches and cars follow real roads, trains follow real track, and flights arc between the airports. A dashed line means we couldn’t find the real route. Each way to travel has its own vehicle:</p>
        </div>
        <div className="card-list" style={{ maxWidth: 420 }}>
          {MODES.map((m) => (
            <div key={m} className="row"><ModeIcon mode={m} /> {MODE_LABEL[m]}</div>
          ))}
        </div>
      </section>

      <section>
        <h2>Privacy</h2>
        <div className="prose">
          <p>There are no accounts. Your settings, saved trips, wishlist and “been there” list stay in this browser.</p>
        </div>
      </section>

      <section>
        <h2>Credits</h2>
        <div className="prose">
          <p>
            Timetables: <a href="https://transitous.org/sources/">Transitous</a> and its open data sources. Airports:{' '}
            <a href="https://ourairports.com/data/">OurAirports</a> (public domain). Globe: NASA Blue Marble and Black Marble, with borders from Natural Earth. City maps and driving routes: ©{' '}
            <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>, routed by OSRM. Vehicles: Kenney (CC0). Photos: Wikimedia Commons, credited on each trip page. Sights and their descriptions: <a href="https://en.wikipedia.org">Wikipedia</a> (CC BY-SA), each linked to its article. Town search:
            Open-Meteo geocoding. Fares: Ryanair, FlixBus, Google Flights via SerpApi.
          </p>
          <p>
            Part of the <a href="https://lastivka.dev/guide/peregrine/" rel="noopener">Lastivka field guide ↗</a>.
          </p>
        </div>
      </section>
    </div>
  );
}
