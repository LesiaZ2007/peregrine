'use client';
/* eslint-disable @next/next/no-img-element */
import Link from 'next/link';
import { useSyncExternalStore } from 'react';
import type { Idea } from '@/lib/ideas';
import { sized } from './Photo';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const still = () => () => {};

/** Photos of places at their best this month, for a page with nothing on it yet. */
export default function Ideas({ months }: { months: Idea[][] }) {
  // pages are built ahead of time, so the month is only known in the browser
  const m = useSyncExternalStore(still, () => new Date().getMonth(), () => -1);
  return (
    <section className="ideas">
      <h2>{m < 0 ? 'Good right now' : `Good in ${MONTHS[m]}`}</h2>
      <div>
        {m < 0 ? Array.from({ length: 6 }, (_, i) => <span key={i} />) : months[m].map((d) => (
          <Link key={d.id} href={`/place/${d.id}`}>
            <img src={sized(d.src, 500)} alt="" loading="lazy" referrerPolicy="no-referrer" />
            <b>{d.name}</b><small>{d.country}</small>
          </Link>
        ))}
      </div>
    </section>
  );
}
