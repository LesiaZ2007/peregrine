/* eslint-disable @next/next/no-img-element */
import type { Sight } from '@/lib/wiki';
import { sized } from './Photo';

/** Photos of a town's sights, each linked to its article. */
export default function Sights({ sights, onAdd, busy = false }: { sights: Sight[]; onAdd?: (s: Sight) => void; busy?: boolean }) {
  return (
    <div className="pl-more">
      {sights.map((s) => (
        <figure key={s.page}>
          <a href={s.page} target="_blank" rel="noreferrer"><img src={sized(s.src, 500)} alt={s.name} loading="lazy" referrerPolicy="no-referrer" /></a>
          <figcaption>
            <span><b>{s.name}</b>{s.text}</span>
            {onAdd && <button type="button" className="btn lt" onClick={() => onAdd(s)} disabled={busy} aria-label={`Add ${s.name} to the plan`}>Add</button>}
          </figcaption>
        </figure>
      ))}
    </div>
  );
}
