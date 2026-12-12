'use client';
import { useEffect, type RefObject } from 'react';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * While active: move focus into `ref`'s element, keep Tab inside it (unless trap is off, for
 * non-modal widgets), and put focus back on whatever opened it afterwards (or on `fallback`,
 * a selector, if the opener is gone).
 */
export function useDialogFocus(ref: RefObject<HTMLElement | null>, opts: { fallback?: string; active?: boolean; trap?: boolean } = {}) {
  const { fallback, active = true, trap = true } = opts;
  useEffect(() => {
    const box = ref.current;
    if (!active || !box) return;
    const opener = document.activeElement as HTMLElement | null;
    box.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (!items.length) { e.preventDefault(); box.focus(); return; }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === box)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
      else if (!box.contains(active)) { e.preventDefault(); first.focus(); }
    };
    if (trap) document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      // wait a tick: the opener may be re-rendered right after this one unmounts
      setTimeout(() => {
        const back = opener && document.contains(opener) ? opener : fallback ? document.querySelector<HTMLElement>(fallback) : null;
        back?.focus();
      }, 0);
    };
  }, [ref, fallback, active, trap]);
}
