'use client';
// Fetches the real line of each ground trip, a couple at a time, the one you're looking at first.
import { useCallback, useEffect, useState } from 'react';
import { shapeUrl, type ShapeLeg } from './route';
import type { Trip } from './types';

type Shapes = ReadonlyMap<string, ShapeLeg[] | null>;
const AHEAD = 8; // trips whose line is fetched before you point at them
let got: Shapes = new Map();
let queue: string[] = [];
const asked = new Set<string>();
const listeners = new Set<(s: Shapes) => void>();
let busy = 0;

function pump() {
  while (busy < 2) {
    const url = queue.find((u) => !asked.has(u));
    if (!url) return;
    asked.add(url);
    busy++;
    fetch(url)
      .then((r) => r.json() as Promise<{ shape: ShapeLeg[] | null }>)
      .then((j) => j.shape, () => null)
      .then((shape) => {
        busy--;
        got = new Map(got).set(url, shape);
        for (const l of listeners) l(got);
        pump();
      });
  }
}

export function useRoutes(trips: Trip[], first: Trip | null): (t: Trip) => ShapeLeg[] | null | undefined {
  const [shapes, setShapes] = useState<Shapes>(got);
  useEffect(() => {
    listeners.add(setShapes);
    return () => { listeners.delete(setShapes); };
  }, []);
  useEffect(() => {
    queue = [...(first ? [first] : []), ...trips.slice(0, AHEAD)].map(shapeUrl).filter((u): u is string => !!u);
    pump();
  }, [trips, first]);
  return useCallback((t) => { const u = shapeUrl(t); return u ? shapes.get(u) : undefined; }, [shapes]);
}
