import { describe, expect, it } from 'vitest';
import { publishedInsights } from '@/content/insights';
import { ON_THIS_PAGE, onePageText, onePageWordingSources } from '@/features/standalone/onePageWording';

const texts = publishedInsights.flatMap((a) => a.body.flatMap((b) => ('items' in b ? b.items : [b.text])));

describe('one-page editions', () => {
  it('rewords what the articles say about pages that are not there, and every rewording still finds its sentence', () => {
    for (const from of onePageWordingSources) expect(texts.filter((t) => t.includes(from)), from).toHaveLength(1);
    const shown = texts.map(onePageText).join('\n');
    expect(shown).not.toMatch(/project builder|any answer before sending|own time zone|\[book a/i);
    // Every invitation to act leads somewhere on the page.
    for (const [, to] of shown.matchAll(/\]\((\/[^)]+)\)/g)) if (!to!.startsWith('/insights/')) expect(ON_THIS_PAGE[to!], to).toMatch(/^#/);
  });
});
