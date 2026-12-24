'use client';
import { useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react';
import { useLook } from '@/lib/look';
import { approx } from '@/lib/money';
import { tripRoute, type ShapeLeg, type TripRoute } from '@/lib/route';
import type { Currency, HomeBase, Trip } from '@/lib/types';
import { sized } from '../Photo';
import type { GlobeHandle } from './engine';

export interface GlobeRef {
  dive: (key: string) => Promise<{ x: number; y: number }>;
  surface: () => void;
}

interface Props {
  origins: HomeBase[];
  trips: Trip[];
  near: Trip[];
  shapeOf: (t: Trip) => ShapeLeg[] | null | undefined;
  lit: string | null;
  /** fly to the lit trip (false while it's only lit because it's first in the list) */
  follow: boolean;
  setHot: (key: string | null) => void;
  pick: (key: string) => void;
  cur: Currency;
  ref?: Ref<GlobeRef>;
}

/** Routes are only rebuilt when their trip or its real line changes, so the globe can tell what's new. */
const built = new WeakMap<Trip, { shape: unknown; route: TripRoute }>();
function routeOf(t: Trip, shape: ShapeLeg[] | null | undefined) {
  const hit = built.get(t);
  if (hit && hit.shape === shape) return hit.route;
  const route = tripRoute(t, shape);
  built.set(t, { shape, route });
  return route;
}

export default function Globe({ origins, trips, near, shapeOf, lit, follow, setHot, pick, cur, ref }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const globe = useRef<GlobeHandle | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [look] = useLook();
  const calls = useRef({ setHot, pick });
  useEffect(() => { calls.current = { setHot, pick }; });
  const firstLook = useRef(look);
  const last = useRef<string | null>(null);

  useEffect(() => {
    let live = true;
    const el = box.current!;
    import('./engine')
      .then(({ createGlobe }) => {
        if (!live) return;
        globe.current = createGlobe(el, { hot: (k) => calls.current.setHot(k), pick: (k) => calls.current.pick(k) }, firstLook.current);
        setState('ready');
      })
      .catch(() => live && setState('failed')); // no WebGL: the list still has everything
    return () => { live = false; globe.current?.dispose(); globe.current = null; };
  }, []);

  const shown = useMemo(
    () => [...trips, ...near].map((t, i) => ({
      key: t.key, name: t.dest.name, price: approx(t.total, cur), lat: t.dest.lat, lon: t.dest.lon,
      photo: t.dest.thumb ? sized(t.dest.thumb, 120) : undefined, mode: t.best.mode, route: routeOf(t, shapeOf(t)), dim: i >= trips.length,
    })),
    [trips, near, shapeOf, cur],
  );
  useEffect(() => { globe.current?.setTrips(shown, origins); }, [shown, origins, state]);
  useEffect(() => { globe.current?.look(look); }, [look, state]);
  // only a new place on a phone moves the map: with a mouse, the map stays where you put it
  useEffect(() => {
    if (!globe.current) return;
    globe.current.light(lit, follow && lit !== last.current && matchMedia('(max-width: 900px)').matches);
    last.current = lit;
  }, [lit, follow, state, shown]);

  useImperativeHandle(ref, () => ({
    dive: (key) => globe.current?.dive(key) ?? Promise.resolve({ x: innerWidth / 2, y: innerHeight / 2 }),
    surface: () => globe.current?.surface(),
  }), []);

  return (
    <div className="globe">
      <div className="globe-in" ref={box} />
      {state === 'failed' && <p className="globe-off">This browser can’t draw the globe. The list has every trip.</p>}
      {state === 'ready' && (
        <div className="globe-zoom" role="group" aria-label="Map zoom">
          <button type="button" className="step" onClick={() => globe.current?.zoom(0.62)} aria-label="Zoom in">+</button>
          <button type="button" className="step" onClick={() => globe.current?.zoom(1.6)} aria-label="Zoom out">−</button>
          <button type="button" onClick={() => globe.current?.whole()} aria-label="Show every trip on the map">All</button>
        </div>
      )}
    </div>
  );
}
