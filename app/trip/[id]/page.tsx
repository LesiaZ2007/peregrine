import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import SharedTrip from '@/components/SharedTrip';
import { DEST_BY_ID } from '@/lib/catalog';
import { tripDates } from '@/lib/share';
import { shortDates } from '@/lib/weekend';

interface Props { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const d = DEST_BY_ID.get(decodeURIComponent((await params).id));
  const q = await searchParams;
  const w = tripDates(q.from, q.to);
  const title = `${d ? d.name : 'A trip'}${w ? `, ${shortDates(w.depart, w.ret)}` : ''} · Peregrine`;
  const description = d ? `${d.blurb} See the plan, the ways there and what it all costs.` : 'See the plan, the ways there and what it all costs.';
  const images = [d?.thumb ? { url: d.thumb } : { url: '/opengraph-image.png', width: 1200, height: 630 }];
  return { title, description, robots: { index: false }, openGraph: { type: 'website', siteName: 'Peregrine', title, description, images }, twitter: { card: 'summary_large_image', title, description, images: images.map((i) => i.url) } };
}

export default async function TripRoute({ params, searchParams }: Props) {
  const id = decodeURIComponent((await params).id);
  if (!/^[\w-]{1,80}$/.test(id)) notFound();
  const q = await searchParams;
  return <SharedTrip id={id} dest={DEST_BY_ID.get(id) ?? null} dates={tripDates(q.from, q.to)} />;
}
