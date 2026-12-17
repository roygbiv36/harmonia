import { useCallback, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { RefObject } from 'react';

/** Live result of a media query (false where matchMedia is unavailable). */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => undefined;
      const mql = window.matchMedia(query);
      mql.addEventListener?.('change', onChange);
      return () => mql.removeEventListener?.('change', onChange);
    },
    [query],
  );
  const get = (): boolean =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
  return useSyncExternalStore(subscribe, get, () => false);
}

/**
 * Phone held sideways: the instrument turns horizontal beside the constellation. Taller landscape screens (tablets,
 * desktop) keep the portrait composition and spend the extra width on scenery.
 */
export const SIDEWAYS_QUERY = '(orientation: landscape) and (max-height: 600px)';

/** Large screens (desktop, landscape tablets): the instrument stands beside the island, both scaled up. */
export const WIDE_QUERY = '(min-width: 1024px) and (min-height: 601px)';

/** Tablet-sized portrait screens: a wider neck. */
export const TABLET_QUERY = '(min-width: 700px) and (min-height: 700px)';

/** Content-box size of an element, updated by ResizeObserver. `fallback` is used before the first measurement. */
export function useElementSize<T extends HTMLElement>(fallback: { width: number; height: number }): [
  RefObject<T | null>,
  { width: number; height: number },
] {
  const ref = useRef<T | null>(null);
  const [size, setSize] = useState(fallback);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const update = (): void => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        setSize((s) => (Math.abs(s.width - r.width) < 0.5 && Math.abs(s.height - r.height) < 0.5 ? s : { width: r.width, height: r.height }));
      }
    };
    update();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size];
}

/**
 * Milliseconds from this render until a sound pulse's plan time 0 is heard (its scheduled start delay plus output
 * latency, minus the time already spent reaching the screen). Computed once per pulse, so a later re-render never
 * shifts a running animation. A string's light starts at this + its offset in the plan.
 */
export function usePulseBase(pulse: { seq: number; at: number; lead: number; heard?: boolean } | null): number {
  const seq = pulse?.seq ?? -1;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => pulseBaseMs(pulse), [seq]);
}

/** Pure form of usePulseBase (exported for tests). */
export function pulseBaseMs(
  pulse: { at: number; lead: number; heard?: boolean } | null,
  now: number = typeof performance !== 'undefined' ? performance.now() : 0,
): number {
  if (!pulse) return 0;
  const due = pulse.at + Math.max(0, pulse.lead) * 1000;
  // A heard strum already happened: a negative delay starts the animation partway, in time with the guitar
  // (at most HEARD_CATCH_UP_MS late, so a slow analysis never skips the whole vibration).
  if (pulse.heard) return Math.max(-HEARD_CATCH_UP_MS, Math.round(due - now));
  return Math.max(0, Math.round(due - now));
}

/** Longest a heard-strum animation may start "in the past" (string vibration lasts 200 ms), ms. */
export const HEARD_CATCH_UP_MS = 150;
