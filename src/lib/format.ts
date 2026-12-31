export function formatDate(iso: string, locale = 'en-GB'): string {
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso));
}
export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** Ends a short title with a full stop unless it already ends in punctuation (avoids “Fuel..”). */
export const withStop = (t: string) => (/[.!?…]$/.test(t) ? t : `${t}.`);

/** “1:30” as it should be read aloud: “1 minute 30 seconds”. */
export function spokenDuration(label: string): string {
  const [m = 0, s = 0] = label.split(':').map(Number);
  const part = (n: number, unit: string) => (n ? `${n} ${unit}${n === 1 ? '' : 's'}` : '');
  return [part(m, 'minute'), part(s, 'second')].filter(Boolean).join(' ');
}

/** A title inside a sentence: ordinary words in lower case, abbreviations (AI, 3D) as they are. */
export const midSentence = (title: string) => title.replace(/\b[A-Z][a-z]+/g, (w) => w.toLowerCase());
