import { useCallback, useEffect, useRef, useState } from 'react';
import type { SyntheticEvent } from 'react';

/** A picture that fails is asked for twice more before it is given up: on a phone one dropped request is common. */
export const RETRY_AFTER = [1000, 4000];

/**
 * Second tries for a <picture>. Give `attempt` to the <picture> as its key, add `mark` to every address in it, and
 * spread `picture` on its <img>. Each try is then a new element with an address of its own: a browser may remember
 * that an address failed (Safari's engine does, for a preloaded one), or join a request that never got an answer.
 */
export function usePictureRetry() {
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const tries = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const el = useRef<HTMLImageElement>(null);

  const lost = useCallback(() => {
    clearTimeout(timer.current);
    const wait = RETRY_AFTER[tries.current++];
    if (wait === undefined) setFailed(true);
    else timer.current = setTimeout(() => setAttempt((n) => n + 1), wait);
  }, []);

  useEffect(() => {
    // The page arrives with its pictures already loading: one that failed before this script ran reported it to nobody.
    const i = el.current;
    if (i?.complete && i.currentSrc && !i.naturalWidth) lost();
    // Once the connection is back, a picture that was given up is asked for again, and so is one nothing has arrived of.
    const again = () => {
      const img = el.current;
      if (img && (img.naturalWidth || (img.complete && !img.currentSrc))) return;
      clearTimeout(timer.current);
      tries.current = 0;
      setFailed(false);
      setAttempt((n) => n + 1);
    };
    window.addEventListener('online', again);
    return () => { clearTimeout(timer.current); window.removeEventListener('online', again); };
  }, [lost]);

  const picture = {
    ref: el,
    onError: lost,
    // Firefox reports half a picture as loaded.
    onLoad: (e: SyntheticEvent<HTMLImageElement>) => { if (!e.currentTarget.naturalWidth) lost(); },
  };
  return { failed, attempt, mark: attempt ? `?again=${attempt}` : '', picture };
}
