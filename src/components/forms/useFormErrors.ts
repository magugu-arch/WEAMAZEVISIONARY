import { useCallback, useState } from 'react';

const NONE: ReadonlySet<string> = new Set();

/**
 * The problems a Send found. The box at the top of the form keeps its whole list until the
 * next Send: taking a line away would move the field someone is typing in. The message beside
 * a field, and its "invalid" mark, go as soon as that answer changes, so that a field which has
 * been put right no longer says it is wrong, to the eye or to a screen reader.
 */
export function useFormErrors() {
  const [errors, setAll] = useState<Record<string, string>>({});
  const [changed, setChanged] = useState(NONE);
  const setErrors = useCallback((next: Record<string, string>) => { setAll(next); setChanged(NONE); }, []);
  /** Call with the name of each answer as it changes. */
  const answerChanged = useCallback((...keys: string[]) => {
    setChanged((c) => {
      const fresh = keys.filter((k) => k in errors && !c.has(k));
      return fresh.length ? new Set([...c, ...fresh]) : c;
    });
  }, [errors]);
  /** The message to show beside the field of that name, if it still applies. */
  const beside = useCallback((key: string) => (changed.has(key) ? undefined : errors[key]), [errors, changed]);
  return { errors, setErrors, answerChanged, beside };
}
