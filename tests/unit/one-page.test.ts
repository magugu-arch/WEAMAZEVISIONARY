import { describe, expect, it } from 'vitest';
import { publishedInsights } from '@/content/insights';
import { projects } from '@/content/projects';
import { ON_THIS_PAGE, onePageText, onePageWordingSources, withoutReminder } from '@/features/standalone/onePageWording';

const texts = publishedInsights.flatMap((a) => a.body.flatMap((b) => ('items' in b ? b.items : [b.text])));

describe('one-page editions', () => {
  it('rewords what the articles say about pages that are not there, and every rewording still finds its sentence', () => {
    for (const from of onePageWordingSources) expect(texts.filter((t) => t.includes(from)), from).toHaveLength(1);
    const shown = texts.map(onePageText).join('\n');
    expect(shown).not.toMatch(/project builder|any answer before sending|own time zone|\[book a/i);
    // Every invitation to act leads somewhere on the page.
    for (const [, to] of shown.matchAll(/\]\((\/[^)]+)\)/g)) if (!to!.startsWith('/insights/')) expect(ON_THIS_PAGE[to!], to).toMatch(/^#/);
  });
  it('leaves the studio’s own to-do out of the film scripts, and the rest of each note as it is', () => {
    for (const { film } of projects) {
      if (!film) continue;
      const note = withoutReminder(film.scriptNote);
      expect(note).not.toMatch(/to be checked/i);
      expect(note.length).toBeGreaterThan(20);
      expect(film.scriptNote.startsWith(note)).toBe(true);
    }
  });
});
