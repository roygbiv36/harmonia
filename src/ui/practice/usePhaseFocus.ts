import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';

/**
 * Keeps keyboard focus inside a practice sheet when a step changes: if the control the learner
 * pressed disappeared (focus fell back to <body>), focus moves to the new step's primary action
 * (`[data-primary]`), else its first enabled button. Does nothing on first render, so the Sheet's own
 * initial focus and focus-restore logic are untouched.
 */
export function usePhaseFocus<T extends HTMLElement>(key: string): RefObject<T | null> {
  const ref = useRef<T>(null);
  const previous = useRef(key);
  useEffect(() => {
    if (previous.current === key) return;
    previous.current = key;
    const root = ref.current;
    const active = document.activeElement;
    if (!root || (active && active !== document.body && active.isConnected)) return;
    const target =
      root.querySelector<HTMLElement>('[data-primary]:not([disabled])') ??
      root.querySelector<HTMLElement>('button:not([disabled])');
    target?.focus();
  }, [key]);
  return ref;
}
