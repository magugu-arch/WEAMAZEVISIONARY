/**
 * Recovery when a page's code cannot be loaded.
 *
 * The usual cause is an update: each upload gives the site's script files new names and the
 * old ones are gone, so a visitor who had the site open meets a missing file on their next
 * click. The page itself is there, so loading it afresh from the server is all it takes.
 * It is tried once per visit to an address, and only if the address answers, so a dropped
 * connection still gets the site's own message instead of the browser's error page. Someone
 * who has gone on to another page meanwhile is left alone there.
 */
const FLAG = 'wvReloaded';

/** Chrome and Edge, Firefox, Safari, and Vite's own message for a missing stylesheet. */
export const isMissingCode = (error: Error): boolean =>
  /dynamically imported module|importing a module script failed|unable to preload css|loading chunk|failed to fetch/i.test(error.message);

/** Kept with the history entry, not in storage, so it lasts through the reload and no longer. */
export const alreadyReloaded = (): boolean => Boolean((window.history.state as Record<string, unknown> | null)?.[FLAG]);

const here = () => `${window.location.pathname} ${(window.history.state as { key?: string } | null)?.key ?? ''}`;

export async function reloadIfReachable(): Promise<boolean> {
  const asked = here();
  try {
    const signal = typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(5000) : null; // no answer counts as no connection
    const res = await fetch(window.location.pathname, { method: 'HEAD', cache: 'no-store', signal });
    if (res.status >= 500) return false;
  } catch {
    return false;
  }
  if (here() !== asked) return false;
  window.history.replaceState({ ...(window.history.state as object | null), [FLAG]: true }, '');
  window.location.reload();
  return true;
}
