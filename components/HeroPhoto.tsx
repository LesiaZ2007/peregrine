'use client';
/* eslint-disable @next/next/no-img-element */
import { useState } from 'react';
import { GUIDE_IDS } from '@/lib/data/guideIds';
import type { Destination } from '@/lib/types';
import Photo, { sized } from './Photo';

/** Standard Wikimedia widths, sharpest first. A photo smaller than a width refuses it, so step down. */
const WIDTHS = [1920, 1280, 960];

/** The big photo on a trip page. */
export default function HeroPhoto({ dest }: { dest: Destination }) {
  const [step, setStep] = useState(0);
  const alt = `${dest.name}, ${dest.country}`;
  if (GUIDE_IDS.has(dest.id)) return <img src={`/guides/${dest.id}.webp`} alt={alt} />;
  if (!dest.thumb) return <Photo dest={dest} w={960} />;
  const src = WIDTHS[step] > 960 ? dest.thumb.replace(/\/(\d+)px-/, `/${WIDTHS[step]}px-`) : sized(dest.thumb, 960);
  return <img src={src} alt={alt} referrerPolicy="no-referrer" onError={() => setStep((s) => Math.min(s + 1, WIDTHS.length - 1))} />;
}
