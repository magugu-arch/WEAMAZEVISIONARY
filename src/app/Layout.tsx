import { Suspense, useEffect, useState } from 'react';
import type { MouseEvent } from 'react';
import { Outlet, useLocation } from 'react-router';
import { Header } from '@/components/navigation/Header';
import { Footer } from '@/components/navigation/Footer';
import { ConsentPanel } from '@/components/overlays/ConsentPanel';
import { SITE_ENV } from '@/lib/env';
import { openedOn as notedOpening } from '@/lib/scroll-memory';
import { Arrival } from './Arrival';
import { ErrorBoundary } from './ErrorBoundary';

/** Pages whose first section is a full-bleed dark hero the header may float over. */
const OVERLAY_ROUTES = new Set(['/']);

/** Moves past the menu without adding a step to the history, so Back still leaves the page. */
const skip = (e: MouseEvent) => {
  const main = document.getElementById('main');
  if (!main) return;
  e.preventDefault();
  main.focus({ preventScroll: true });
  main.scrollIntoView();
};

export function Layout() {
  const location = useLocation();
  const overlay = OVERLAY_ROUTES.has(location.pathname);
  const [announcement, setAnnouncement] = useState('');
  const [openedOn] = useState(() => notedOpening() ?? { path: location.pathname, hash: location.hash });

  // A closed section (a film's script, a transcript) cannot be opened on paper: each is opened
  // for the sheet and closed again after it. Browsers that can print a closed section's
  // content do so by the style sheet alone (globals.css, print block).
  useEffect(() => {
    let shut: HTMLDetailsElement[] = [];
    const before = () => { shut = [...document.querySelectorAll<HTMLDetailsElement>('details:not([open])')]; for (const d of shut) d.open = true; };
    const after = () => { for (const d of shut) d.open = false; shut = []; };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => { window.removeEventListener('beforeprint', before); window.removeEventListener('afterprint', after); };
  }, []);

  return (
    <>
      <a className="skip-link" href="#main" onClick={skip}>Skip to content</a>
      <Header overlay={overlay} />
      <main id="main" tabIndex={-1} className={overlay ? 'outline-none' : 'pt-[var(--wv-header-h)] outline-none'}>
        {/* Suspense sits outside the keyed boundary, so the page being left stays on screen
            until the next one is ready, instead of an empty gap between them. */}
        <Suspense fallback={<div className="min-h-[70svh]" aria-busy="true" />}>
          <ErrorBoundary key={location.pathname}>
            <Outlet />
          </ErrorBoundary>
          <Arrival openedOn={openedOn} announce={setAnnouncement} />
        </Suspense>
      </main>
      <Footer />
      {SITE_ENV !== 'production' ? (
        <p className="surface-dark t-caption border-t border-[color-mix(in_srgb,var(--color-ivory)_10%,transparent)] py-3 text-center text-platinum">
          Staging build · not indexed · content pending owner approval
        </p>
      ) : null}
      <div aria-live="polite" aria-atomic="true" className="sr-only">{announcement}</div>
      <ConsentPanel />
    </>
  );
}
