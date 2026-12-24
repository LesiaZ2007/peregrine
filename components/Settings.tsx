'use client';
import { useRef, useState } from 'react';
import { applyPatch, changedCount, DEFAULT_SPEC, normalizeSpec, PRESETS } from '@/lib/spec';
import type { SavedPreset } from '@/lib/store';
import type { SearchSpec } from '@/lib/types';
import { useDialogFocus } from '@/lib/useDialogFocus';
import PlanForm, { type CatalogEntry, type CountryEntry, type SecId } from './PlanForm';

interface Props {
  spec: SearchSpec;
  set: (patch: Partial<SearchSpec>) => void;
  setAll: (s: SearchSpec) => void;
  catalog: CatalogEntry[];
  countries: CountryEntry[];
  quota: { left: number; total: number } | null;
  hasLive: boolean;
  start: SecId | null;
  presets: SavedPreset[];
  savePreset: (name: string) => void;
  /** what the main button says, and does */
  done: string;
  onDone: () => void;
  close: () => void;
  shareUrl: () => string;
}

/** Every setting in one drawer: searchable, with the ones you've changed a tap away. */
export default function Settings({ spec, set, setAll, catalog, countries, quota, hasLive, start, presets, savePreset, done, onDone, close, shareUrl }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [find, setFind] = useState('');
  const [only, setOnly] = useState(false);
  const [name, setName] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  useDialogFocus(ref, { trap: true });
  const n = changedCount(spec);
  const say = (s: string) => { setSaid(s); setTimeout(() => setSaid(''), 2200); };
  const share = () => {
    const url = shareUrl();
    if (!navigator.clipboard) return say(url);
    navigator.clipboard.writeText(url).then(() => say('Link copied'), () => say(url));
  };

  return (
    <>
      <button type="button" className="scrim" aria-label="Close settings" tabIndex={-1} onClick={close} />
      <div className="set" role="dialog" aria-modal="true" aria-label="All settings" tabIndex={-1} ref={ref} onKeyDown={(e) => e.key === 'Escape' && close()}>
        <div className="set-hd">
          <div className="set-t"><h2>All settings</h2><button type="button" className="btn lt" onClick={close}>Close</button></div>
          <div className="set-find">
            <input className="input" type="search" placeholder="Find a setting" aria-label="Find a setting" value={find} onChange={(e) => setFind(e.target.value)} />
            {(n > 0 || only) && <button type="button" className="tag" aria-pressed={only} onClick={() => setOnly((v) => !v)}>Changed ({n})</button>}
          </div>
        </div>
        <div className="set-in">
          {!find && !only && (
            <div className="set-pre" role="group" aria-label="Starting points">
              {presets.map((p) => <button key={p.id} type="button" className="tag mine" onClick={() => setAll(normalizeSpec(p.spec))}>{p.name}</button>)}
              {PRESETS.map((p) => <button key={p.id} type="button" className="tag" title={p.hint} onClick={() => setAll(applyPatch(spec, p.patch))}>{p.name}</button>)}
            </div>
          )}
          <div className="set-secs">
            <PlanForm spec={spec} set={set} catalog={catalog} countries={countries} quota={quota} hasLive={hasLive} start={start} find={find} onlyChanged={only} />
            <p className="set-none">No setting matches that.</p>
          </div>
        </div>
        <div className="set-ft">
          {name !== null && (
            <form onSubmit={(e) => { e.preventDefault(); if (name.trim()) { savePreset(name.trim()); say('Saved'); } setName(null); }}>
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} aria-label="Name for this setup" placeholder="Name this setup" autoFocus />
              <button className="btn">Save</button>
            </form>
          )}
          <button type="button" className="btn hot" disabled={!spec.origins.length} onClick={onDone}>{done}</button>
          <div className="set-more">
            <button type="button" onClick={() => setName(name === null ? 'My weekends' : null)}>Save setup</button>
            <button type="button" onClick={share}>Share</button>
            {n > 0 && <button type="button" onClick={() => setAll({ ...DEFAULT_SPEC, origins: spec.origins, currency: spec.currency })}>Reset</button>}
            <span role="status">{said}</span>
          </div>
        </div>
      </div>
    </>
  );
}
