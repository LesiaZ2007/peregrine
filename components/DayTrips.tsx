'use client';
/* eslint-disable @next/next/no-img-element */
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import type { Near } from '@/lib/nearby';
import { sized } from './Photo';

export interface DayTrip extends Omit<Near, 'id' | 'country'> { id?: string }
interface Props {
  trips: DayTrip[];
  from: { lat: number; lon: number };
  /** days of the plan a trip could take over, the best one first */
  days?: string[];
  onAdd?: (t: DayTrip, day: string) => void;
  busy?: boolean;
  children?: ReactNode;
}

/** The photo and name lead to our page about it, or Wikipedia's. */
function More({ t, children }: { t: DayTrip; children: ReactNode }) {
  if (t.id) return <Link className="dt-more-of" href={`/place/${t.id}`}>{children}</Link>;
  return t.page ? <a className="dt-more-of" href={t.page} target="_blank" rel="noreferrer">{children}</a> : <span className="dt-more-of">{children}</span>;
}

export const wayTo = (from: { lat: number; lon: number }, to: { lat: number; lon: number }) =>
  `https://www.google.com/maps/dir/?api=1&origin=${from.lat},${from.lon}&destination=${to.lat},${to.lon}&travelmode=transit`;

/** Places close enough to see in a day, each with a way into the plan. */
export default function DayTrips({ trips, from, days = [], onAdd, busy = false, children }: Props) {
  const [chosen, setChosen] = useState('');
  const day = days.includes(chosen) ? chosen : days[0];
  return (
    <>
      {onAdd && days.length > 1 && trips.length > 0 && (
        <div className="dt-day" role="group" aria-label="Which day">
          <span>Go on</span>
          {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].filter((d) => days.includes(d)).map((d) => <button type="button" key={d} className="tag" aria-pressed={d === day} onClick={() => setChosen(d)}>{d}</button>)}
        </div>
      )}
      {trips.length > 0 && (
        <div className="pl-more dt">
          {trips.map((t) => (
            <figure key={t.id ?? t.name}>
              <More t={t}>{t.src ? <img src={sized(t.src, 500)} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span className="dt-none" aria-hidden="true">{t.name}</span>}<b>{t.name}</b></More>
              <figcaption>
                <span><small>About {t.km} km away</small>{t.text}</span>
              </figcaption>
              <div className="dt-do">
                {onAdd && day && <button type="button" className="btn lt" onClick={() => onAdd(t, day)} disabled={busy} aria-label={`Add ${t.name} on ${day}`}>Add to {day}</button>}
                <a href={wayTo(from, t)} target="_blank" rel="noreferrer">How to get there</a>
              </div>
            </figure>
          ))}
        </div>
      )}
      {children}
    </>
  );
}
