/**
 * Back and Forward return to the place the visitor left, in every browser.
 *
 * Browsers restore the position themselves, but often before the page being returned to is
 * on screen, and the place is lost. Places are kept with this tab's own history (in
 * history.state), so they also survive a refresh; nothing is stored in the browser.
 */
type HistoryState = { key?: string; idx?: number; wvEntry?: string; wvPlaces?: Record<string, number> } | null;
const KEEP = 50;

let places: Map<string, number> | undefined;
export type Opened = { path: string; hash: string };
let opened: Opened | undefined;
/** The history entry whose page is on screen. While the next page is on its way it is still the last one. */
let shown: string | undefined;

const state = () => window.history.state as HistoryState;

/** React Router gives each entry a key; the first has only a number, and a plain #link is given a name below. */
function currentEntry(): string | undefined {
  const s = state();
  return s?.key ?? (s?.idx === undefined ? s?.wvEntry : `entry-${s.idx}`);
}

/**
 * Call as soon as the site's code starts. Someone quick can press Back while the page is still
 * getting ready; by then the address and its history entry are already those of another page.
 */
export function noteOpening(): void {
  opened = { path: window.location.pathname, hash: window.location.hash };
  places = new Map(Object.entries(state()?.wvPlaces ?? {}));
}
/** The page the visit (or this refresh) began on. */
export const openedOn = () => opened;

/**
 * Call when a page is on screen, with its address. Returns the place left on it, if known.
 *
 * Someone who presses Back before the site's code has started is already at the entry of the
 * page before, while this page is still on screen. That entry's place is not this page's to
 * change, so until its own page arrives nothing is remembered.
 */
export function arrive(page: { pathname: string; hash: string }): number | undefined {
  places ??= new Map(Object.entries(state()?.wvPlaces ?? {}));
  shown = undefined;
  if (page.pathname !== window.location.pathname || page.hash !== window.location.hash) return undefined;
  if (!currentEntry()) window.history.replaceState({ ...state(), wvEntry: `link-${Date.now()}` }, '');
  shown = currentEntry();
  return shown === undefined ? undefined : places.get(shown);
}

/** Call once that page has been scrolled to where it opens: this is its place until the visitor scrolls. */
export function settle(): void {
  if (!shown || !places) return;
  if (!places.has(shown)) places.set(shown, window.scrollY);
  window.history.replaceState({ ...state(), wvPlaces: Object.fromEntries([...places].slice(-KEEP)) }, '');
}

/** Keeps the place on the page being read. */
export function rememberPlaces(): () => void {
  const remember = () => {
    const entry = currentEntry();
    if (!entry || entry !== shown || !places) return;
    places.delete(entry); // the page read last goes last, so the oldest are the ones let go
    places.set(entry, window.scrollY);
  };
  window.addEventListener('scroll', remember, { passive: true });
  // On a slow device a visitor may have scrolled after settle() and before this listened; that
  // scroll has already been announced and will not be again, so the place is taken once now.
  remember();
  return () => window.removeEventListener('scroll', remember);
}
