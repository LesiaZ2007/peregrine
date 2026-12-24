import type { Mode } from '@/lib/types';

/** Peregrine mark: a chart waypoint (hexagon + dot) crossed by a stooping flight line. */
export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <path d="M16 3.5 26.8 9.75v12.5L16 28.5 5.2 22.25V9.75Z" fill="none" stroke="currentColor" strokeWidth="2" />
      <circle cx="16" cy="16" r="2.6" fill="currentColor" />
      <path d="M3 6.5 13.6 13.9" stroke="currentColor" strokeWidth="2" strokeLinecap="square" />
      <path d="M18.4 18.1 29 25.5" stroke="currentColor" strokeWidth="2" strokeLinecap="square" />
    </svg>
  );
}

export const MODE_LABEL: Record<Mode, string> = {
  flight: 'Plane', train: 'Train', bus: 'Coach', ferry: 'Ferry', rideshare: 'Rideshare', drive: 'Drive',
};
export const MODE_HINT: Record<Mode, string> = {
  flight: 'real fares only',
  train: 'day and night trains',
  bus: 'FlixBus-style coaches',
  ferry: 'boats to islands and across seas',
  rideshare: 'a seat in someone’s car',
  drive: 'you have a car',
};

/** How a sentence names each way to travel: "2 h by coach". */
export const MODE_WORD: Record<Mode, string> = {
  flight: 'plane', train: 'train', bus: 'coach', ferry: 'ferry', rideshare: 'shared car', drive: 'car',
};

/** A picture of the same little vehicle that drives on the globe. */
export function ModeIcon({ mode }: { mode: Mode }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="mode-icon" src={`/vehicles/icon-${mode}.webp`} alt="" loading="lazy" />;
}

/** Small glyphs for line badges. Drawn in one weight, white on the mode colour. */
export function ModeGlyph({ mode }: { mode: Mode }) {
  const p = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const };
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      {mode === 'flight' && <path {...p} d="M2 9.5 14 4.5M6.5 7.6 5 3.5h1.6l3.4 2.7M6.6 11.8 8 8.9M3.5 9 2.5 7" />}
      {mode === 'train' && (<><rect {...p} x="4" y="2" width="8" height="9" rx="2" /><path {...p} d="M4 7h8M6 14l1-3M10 14l-1-3" /></>)}
      {mode === 'bus' && (<><rect {...p} x="2.5" y="3" width="11" height="8" rx="1.5" /><path {...p} d="M2.5 7.5h11M5 13v-2M11 13v-2" /></>)}
      {mode === 'ferry' && <path {...p} d="M2 10.5h12l-2 3H4ZM4 10.5V7h8v3.5M7 7V4h3" />}
      {mode === 'rideshare' && (<><circle {...p} cx="5.5" cy="5" r="2" /><circle {...p} cx="10.5" cy="5" r="2" /><path {...p} d="M2 13c.5-2.5 2-3.5 3.5-3.5S8.5 10 9 13M7 13c.5-2.5 2-3.5 3.5-3.5S13.5 10 14 13" /></>)}
      {mode === 'drive' && (<><path {...p} d="M2.5 10V8l1.5-3.5h8L13.5 8v2Z" /><circle {...p} cx="5" cy="11.5" r="1.3" /><circle {...p} cx="11" cy="11.5" r="1.3" /></>)}
    </svg>
  );
}

const SURE_WORD = ['', 'rough guess', 'estimate', 'fair estimate', 'mostly real', 'real fare'];

/** Five little bars: how much to trust a price. */
export function Sure({ sure }: { sure?: { level: number; why: string } }) {
  if (!sure) return null;
  return (
    <span className="sure" data-level={sure.level} title={`Price confidence ${sure.level}/5: ${sure.why}`} aria-label={`Price confidence ${sure.level} of 5, ${SURE_WORD[sure.level]}`}>
      {[1, 2, 3, 4, 5].map((i) => <i key={i} data-on={i <= sure.level} style={{ height: 3 + i * 1.6 }} />)}
    </span>
  );
}

/** All the kinds of transport a journey uses, in order ("COACH + FLY + COACH"). */
export function ModeChain({ option, compact = false }: { option: { mode: Mode; legs?: { mode: Mode }[] }; compact?: boolean }) {
  const seq = (option.legs?.map((l) => l.mode) ?? [option.mode]).filter((m, i, a) => i === 0 || a[i - 1] !== m);
  if (compact) {
    return (
      <span className="mode-mini">
        {seq.map((m, i) => (
          <span key={i} data-mode={m}>{i > 0 && '+'}<em><ModeGlyph mode={m} /></em>{MODE_LABEL[m]}</span>
        ))}
      </span>
    );
  }
  if (seq.length === 1) return <LineBadge mode={seq[0]} />;
  return (
    <span className="mode-chain" title={seq.map((m) => MODE_LABEL[m]).join(' + ')}>
      {seq.map((m, i) => (
        <span key={i} className="mode-chain-item">
          {i > 0 && <span className="plus" aria-hidden="true">+</span>}
          <LineBadge mode={m} />
        </span>
      ))}
    </span>
  );
}

export function LineBadge({ mode, children }: { mode: Mode; children?: React.ReactNode }) {
  return (
    <span className="line-badge" data-mode={mode}>
      <ModeGlyph mode={mode} />
      {children ?? MODE_LABEL[mode]}
    </span>
  );
}

export function Star({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button type="button" className="star" aria-pressed={on} aria-label={on ? `Unstar ${label}` : `Star ${label}`} title={on ? 'Starred' : 'Star'} onClick={(e) => { e.stopPropagation(); onClick(); }}>
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M10 1.8 12.5 7l5.7.6-4.3 3.9 1.2 5.6L10 14.2l-5.1 2.9 1.2-5.6L1.8 7.6 7.5 7Z" />
      </svg>
    </button>
  );
}
