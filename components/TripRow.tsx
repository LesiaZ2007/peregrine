'use client';
/* eslint-disable @next/next/no-img-element */
import { GUIDE_IDS } from '@/lib/data/guideIds';
import { guessRange } from '@/lib/guess';
import { approx, duration, guessText, money } from '@/lib/money';
import type { Currency, Option, Trip } from '@/lib/types';
import { shortDates } from '@/lib/weekend';
import { MODE_WORD, Star } from './icons';
import Photo from './Photo';
import { fareWords } from './TripPage';

interface Props {
  trip: Trip;
  cur: Currency;
  lit: boolean;
  onLit: () => void;
  open: () => void;
  starred: boolean;
  onStar: () => void;
  compared: boolean;
  onCompare: () => void;
}

const FLAG = { wish: 'On your wishlist', been: 'You’ve been', new: 'New find', hidden: 'Hidden by you' } as const;
/** "train €90", with ≈ on anything that isn't a real fare */
function other(o: Option, cur: Currency) {
  const range = guessRange(o);
  const price = o.noFare ? (range ? guessText(...range, cur) : 'no fare found') : o.source === 'live' && !o.extraEst ? money(o.price, cur) : approx(o.price + (o.extraEst ?? 0), cur);
  return `${MODE_WORD[o.mode]} ${price}`;
}

/** One place in the list beside the map. */
export default function TripRow({ trip: t, cur, lit, onLit, open, starred, onStar, compared, onCompare }: Props) {
  const b = t.best;
  const fare = fareWords(t, cur);
  const flags = t.flags.map((f) => FLAG[f as keyof typeof FLAG]).filter(Boolean);
  // one per way to travel, so it never reads "coach or coach"
  const others = t.options.filter((o, i, all) => o.mode !== b.mode && all.findIndex((x) => x.mode === o.mode) === i).slice(0, 2);
  const outside = t.blocked?.length ?? 0;
  return (
    <article className="r" data-key={t.key} data-lit={lit} onPointerEnter={(e) => e.pointerType === 'mouse' && onLit()}>
      <div className="r-im">
        {GUIDE_IDS.has(t.dest.id) ? <img src={`/guides/${t.dest.id}-s.webp`} alt="" loading="lazy" /> : <Photo dest={t.dest} w={500} />}
      </div>
      <div className="r-tx">
        <div className="r-t">
          <h2><button type="button" onClick={open} onFocus={onLit}>{t.dest.name}</button></h2>
          <strong>{approx(t.total, cur)}</strong>
        </div>
        <div className="r-c"><span>{t.dest.country}, {shortDates(t.window.depart, t.window.ret)}</span><span>everything</span></div>
        <p>{t.dest.blurb}</p>
        <p><b>{b.hoursThere == null ? 'Up to ' : ''}{t.hoursThere} h there</b>, {duration(b.outMin)} each way by {MODE_WORD[b.mode]}{b.transfers ? `, ${b.transfers} change${b.transfers === 1 ? '' : 's'}` : ''}</p>
        <p className="r-f">
          {fare.price} return. {fare.trust}.
          {others.length > 0 && ` Also by ${others.map((o) => other(o, cur)).join(' or ')}.`}
          {outside > 0 && ` ${outside} more way${outside === 1 ? '' : 's'} outside your settings.`}
        </p>
        {t.nearMiss?.length ? <p className="r-n">Just outside: {t.nearMiss.join(', ')}</p> : null}
        <div className="r-a">
          {flags.length > 0 && <span>{flags.join(', ')}</span>}
          <button type="button" aria-pressed={compared} onClick={onCompare} aria-label={compared ? `Take ${t.dest.name} out of compare` : `Compare ${t.dest.name}`}>{compared ? 'In compare' : 'Compare'}</button>
          <Star on={starred} onClick={onStar} label={t.dest.name} />
        </div>
      </div>
    </article>
  );
}
