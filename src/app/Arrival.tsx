import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router';
import { initReveal } from '@/lib/reveal';
import { initParallaxFallback } from '@/lib/parallax';
import { arrive, holdPlace, rememberPlaces, settle } from '@/lib/scroll-memory';
import type { Opened } from '@/lib/scroll-memory';

/**
 * What happens when a page is on screen: scroll position, then for a new page head sync,
 * announcement, and focus to its heading. A link to the page already open returns to its top
 * (or its #section).
 *
 * It sits beside the page inside Layout's Suspense, so on a slow connection it waits until the
 * page itself has arrived: before that there is no heading to focus, and too little on screen
 * to scroll back to the place the visitor left. It then acts before the page is painted, so
 * nobody sees the new page at the old place, or has a quick key press overtaken.
 */
/** The page is also rendered on the server, where there is nothing to paint. */
const useBeforePaint = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** @param openedOn the page the visit began on: someone quick can follow a link before this part has started. */
export function Arrival({ openedOn, announce }: { openedOn: Opened; announce: (title: string) => void }) {
  const location = useLocation();
  const navigation = useNavigationType();
  const seen = useRef(openedOn);
  const last = useRef<typeof location | null>(null);
  const letGo = useRef(() => {});

  useBeforePaint(() => {
    if (last.current === location) return; // the same page, back from behind a loading state
    last.current = location;
    letGo.current(); // a place still being held belongs to the page before
    const section = () => (location.hash ? document.getElementById(decodeURIComponent(location.hash.slice(1))) : null);
    const place = arrive(location);
    const newPage = seen.current.path !== location.pathname;
    const sameEntry = !newPage && seen.current.hash === location.hash;
    seen.current = { path: location.pathname, hash: location.hash };
    if (navigation === 'POP') { // Back, Forward, a plain #link, or the first page
      if (sameEntry) { /* the first page, or only its filters or step changed */ }
      else if (place !== undefined) {
        window.scrollTo({ top: place, left: 0, behavior: 'instant' as ScrollBehavior });
        // The browser's own restoring goes to the #section of the address a frame later.
        if (location.hash) letGo.current = holdPlace(place);
      }
      else if (newPage) section()?.scrollIntoView();
    } else if (location.hash) {
      section()?.scrollIntoView();
    } else if (!(location.state as { stay?: boolean } | null)?.stay) { // filters ask to stay
      const smooth = !newPage && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top: 0, left: 0, behavior: smooth ? 'smooth' : 'instant' as ScrollBehavior });
    }
    settle();
    if (!newPage) return; // a link within the page: focus stays with the section it opened
    // Metadata (and the content it depends on) loads on demand, keeping it out of the initial bundle.
    import('@/lib/seo').then(({ applyHead, resolveMeta }) => {
      // The page did not arrive: its message (ErrorBoundary) holds the title and has said so.
      if (document.querySelector('main [data-route-problem]')) return;
      const meta = resolveMeta(location.pathname);
      applyHead(meta);
      announce(meta.title);
    }).catch(() => {}); // the page itself is already on screen
    const h1 = document.querySelector<HTMLElement>('main h1');
    if (h1) {
      h1.setAttribute('tabindex', '-1');
      h1.focus({ preventScroll: true });
    }
  }, [location, navigation, announce]);

  useEffect(rememberPlaces, []);
  useEffect(() => () => letGo.current(), []);

  useEffect(() => {
    let stopParallax = () => {};
    const raf = requestAnimationFrame(() => {
      initReveal();
      stopParallax = initParallaxFallback();
    });
    return () => {
      cancelAnimationFrame(raf);
      stopParallax();
    };
  }, [location.pathname, location.hash]);

  return null;
}
