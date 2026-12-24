'use client';
import { useEffect, useMemo, useState } from 'react';
import type { Destination } from '@/lib/types';

export interface Stop { title: string; when: string; text: string; lat?: number; lon?: number }
interface MapFile { c: [number, number, number]; park?: string; water?: string; minor?: string; major?: string; rail?: string; walk?: string }

const PARTS = ['park', 'water', 'minor', 'major', 'rail', 'walk'] as const;
const R = 27; // stop marker radius, on a 1000-wide map

/** Where each stop's number goes: on its spot, nudged apart, or on the rim with an arrow if it's out of town. */
function layout([lat, lon, km]: MapFile['c'], stops: { lat: number; lon: number }[]) {
  const k = Math.cos((lat * Math.PI) / 180) * 111.2;
  const out = stops.map((s) => {
    let x = (((s.lon - lon) * k) / km) * 500;
    let y = ((-(s.lat - lat) * 111.2) / km) * 500;
    const h = Math.hypot(x, y);
    const off = h > 480;
    if (off) { x *= (490 - R) / h; y *= (490 - R) / h; }
    return { off, turn: (Math.atan2(y, x) * 180) / Math.PI, tx: 500 + x, ty: 500 + y, x: 500 + x, y: 500 + y };
  });
  for (let z = 0; z < 80; z++) {
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const [a, b] = [out[i], out[j]];
        let dx = b.x - a.x, dy = b.y - a.y, h = Math.hypot(dx, dy);
        if (h >= R * 2.5) continue;
        if (h < 1) { dx = 1; dy = 0; h = 1; }
        const f = (R * 2.5 - h) / 2 / h;
        if (!a.off) { a.x -= dx * f; a.y -= dy * f; }
        if (!b.off) { b.x += dx * f; b.y += dy * f; }
      }
    }
  }
  return out;
}

/** The city as a little planet: real streets on a disc, the plan's stops numbered, the vehicle circling it. */
export default function CityMap({ dest, stops, on, setOn, walk = true, vehicles }: { dest: Destination; stops: Stop[]; on: number; setOn: (i: number) => void; walk?: boolean; vehicles: string[] }) {
  const [map, setMap] = useState<MapFile | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    fetch(`/guides/${dest.id}.json`, { signal: ctrl.signal }).then((r) => r.json() as Promise<MapFile>).then(setMap).catch(() => {});
    return () => ctrl.abort();
  }, [dest.id]);
  // only stops with a known spot, each remembering its number in the plan
  const at = useMemo(() => {
    if (!map) return [];
    const known = stops.flatMap((s, n) => (s.lat != null && s.lon != null ? [{ n, lat: s.lat, lon: s.lon }] : []));
    return layout(map.c, known).map((x, i) => ({ ...x, n: known[i].n }));
  }, [map, stops]);
  // the lit stop is drawn last so nothing covers it
  const order = at.map((_, i) => i).sort((a, b) => Number(at[a].n === on) - Number(at[b].n === on));

  return (
    <div className="tp-world">
      <div className="tp-disc">
        {map && (
          <svg viewBox="0 0 1000 1000" role="img" aria-label={`Street map of ${dest.name} with the plan’s stops numbered`}>
            <circle className="land" cx="500" cy="500" r="500" />
            {PARTS.map((p) => map[p] && (walk || p !== 'walk') && <path key={p} className={p} d={map[p]} fillRule={p === 'water' ? 'evenodd' : undefined} />)}
            {at.map((s, i) => !s.off && (
              <g key={i}>
                <path className="tie" d={`M${s.tx} ${s.ty}L${s.x} ${s.y}`} />
                <circle className="spot" cx={s.tx} cy={s.ty} r="6" />
              </g>
            ))}
            {order.map((i) => {
              const s = at[i];
              return (
                <g key={i} className={`stop${s.n === on ? ' on' : ''}`} transform={`translate(${s.x.toFixed(1)} ${s.y.toFixed(1)})`} onPointerEnter={() => setOn(s.n)} onClick={() => setOn(s.n)}>
                  <g>
                    {s.off && <path d={`M${R * 0.7} ${-R * 0.75}L${R * 1.6} 0L${R * 0.7} ${R * 0.75}Z`} transform={`rotate(${s.turn.toFixed(0)})`} />}
                    <circle r={R} />
                    <text fontSize={R * 1.2} dy={R * 0.42}>{s.n + 1}</text>
                  </g>
                </g>
              );
            })}
          </svg>
        )}
      </div>
      <div className={`tp-orbit${vehicles.length > 1 ? ' train' : ''}${vehicles[0] === 'flight' ? ' flight' : ''}`} aria-hidden="true">
        {vehicles.map((v, i) => (
          <u key={v} style={{ ['--i' as string]: i }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/vehicles/side-${v}.webp`} alt="" />
          </u>
        ))}
      </div>
    </div>
  );
}
