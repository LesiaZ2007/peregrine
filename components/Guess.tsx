import { guessAmount, guessText } from '@/lib/money';
import type { Currency } from '@/lib/types';

/** A rough flight range with its stamp. Never styled like a live or est. price. */
export function GuessRange({ low, high, cur, stamp = true }: { low: number; high: number; cur: Currency; stamp?: boolean }) {
  return (
    <span className="guess" title="Rough estimate from typical fares for the distance. No live fare was found.">
      <b className="mono">{guessText(low, high, cur)}</b>
      {stamp && <> <span className="stamp guess">rough estimate</span></>}
    </span>
  );
}

/** A single rough amount (a total that includes a guessed flight). */
export function GuessAmount({ usd, cur, stamp = true }: { usd: number; cur: Currency; stamp?: boolean }) {
  return (
    <span className="guess" title="Includes a rough flight estimate. No live fare was found.">
      <b className="mono">{guessAmount(usd, cur)}</b>
      {stamp && <> <span className="stamp guess">rough estimate</span></>}
    </span>
  );
}
