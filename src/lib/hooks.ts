import { useEffect, useSyncExternalStore } from 'react';

function subscribeMedia(query: string) {
  return (cb: () => void) => {
    if (typeof window === 'undefined') return () => {};
    const mql = window.matchMedia(query);
    mql.addEventListener('change', cb);
    return () => mql.removeEventListener('change', cb);
  };
}
/** SSR-safe media query hook. `serverValue` is used during prerender and hydration. */
export function useMediaQuery(query: string, serverValue = false): boolean {
  return useSyncExternalStore(
    subscribeMedia(query),
    () => window.matchMedia(query).matches,
    () => serverValue,
  );
}
export const useReducedMotion = () => useMediaQuery('(prefers-reduced-motion: reduce)');

const never = () => () => {};
/**
 * False in the prerendered page and while React takes it over, then true (at once on pages
 * opened from a link). For what the prerendered page cannot know, such as ?filters in the
 * address, and for buttons that must wait: a form sent too early would reload the page and
 * lose the answers, or put them in the page's address.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(never, () => true, () => false);
}

/** Locks document scrolling while `active` (drawer, dialog). Compensates scrollbar width. */
export function useScrollLock(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const { body, documentElement } = document;
    const gap = window.innerWidth - documentElement.clientWidth;
    const prev = { overflow: body.style.overflow, paddingRight: body.style.paddingRight };
    body.style.overflow = 'hidden';
    if (gap > 0) body.style.paddingRight = `${gap}px`;
    return () => {
      body.style.overflow = prev.overflow;
      body.style.paddingRight = prev.paddingRight;
    };
  }, [active]);
}
