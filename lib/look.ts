'use client';
import { useCallback } from 'react';
import { useStored } from './store';

export type Look = 'light' | 'dusk' | 'dark';
export const LOOKS: [Look, string][] = [['light', 'Day'], ['dusk', 'Dusk'], ['dark', 'Night']];

/** Day, dusk or night colors. Day unless you pick another. */
export function useLook(): [Look, (l: Look) => void] {
  const [raw, set] = useStored<string>('pg:theme', 'light');
  const look: Look = raw === 'dusk' || raw === 'dark' ? raw : 'light';
  return [look, useCallback((l: Look) => set(l), [set])];
}
