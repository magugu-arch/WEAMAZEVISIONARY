import { afterAll, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-expect-error -- plain ES module used by the build (scripts/prerender.mjs)
import { pageFingerprint, sitemapDates } from '../../scripts/sitemap-dates.mjs';

const scratch = mkdtempSync(join(tmpdir(), 'wv-dates-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const page = ({ title = 'Work | WeAmaze Visionary', main = '<h1>Work</h1><p>Films.</p>', ld = '{"@type":"BreadcrumbList"}', script = 'index-AbC123xY', footer = 'YouTube' } = {}) =>
  `<html><head><title>${title}</title><meta name="description" content="Films and case studies." /><link rel="canonical" href="https://weamazevisionary.com/work" /><meta name="robots" content="index, follow" /><script type="module" src="/assets/${script}.js"></script><script type="application/ld+json">${ld}</script></head><body><header>Menu</header><main id="main"><img src="/assets/${script}.js" />${main}</main><footer>${footer}</footer></body></html>`;

describe('sitemap dates follow real changes only', () => {
  it('ignores what changes on every build or on every page', () => {
    const base = pageFingerprint(page());
    expect(pageFingerprint(page({ script: 'index-Zz99Qq00' }))).toBe(base); // renamed build files
    expect(pageFingerprint(page({ footer: 'YouTube LinkedIn' }))).toBe(base); // footer links
  });

  it('ignores how the page looks and moves', () => {
    const base = pageFingerprint(page());
    expect(pageFingerprint(page({ main: '<h1 class="t-h1" data-parallax-text="lead">Work</h1><p style="opacity:1">Films.</p>' }))).toBe(base);
    expect(pageFingerprint(page({ main: '<div data-parallax-text><div><h1>Work</h1></div><p><span>Films.</span></p></div>' }))).toBe(base);
    for (const p of ['<em>Films</em>.', 'Films<!-- -->.', '<b>Fil</b>ms.']) expect(pageFingerprint(page({ main: `<h1>Work</h1><p>${p}</p>` })), p).toBe(base);
  });

  it('notices a change to what the page says', () => {
    const base = pageFingerprint(page());
    expect(pageFingerprint(page({ title: 'Our work | WeAmaze Visionary' }))).not.toBe(base);
    expect(pageFingerprint(page({ main: '<h1>Work</h1><p>Films and apps.</p>' }))).not.toBe(base);
    expect(pageFingerprint(page({ ld: '{"@type":"VideoObject"}' }))).not.toBe(base);
    const media = (a: string, b: string, c: string) => pageFingerprint(page({ main: `<h1>Work</h1><a href="${a}"><img src="/images/${b}.jpg" alt="${c}" /></a><p>Films.</p>` }));
    const pictured = media('/work', 'truck', 'A truck at dawn');
    expect(pictured).not.toBe(base);
    expect(media('/services', 'truck', 'A truck at dawn')).not.toBe(pictured); // where a link leads
    expect(media('/work', 'depot', 'A truck at dawn')).not.toBe(pictured); // which picture
    expect(media('/work', 'truck', 'A truck at night')).not.toBe(pictured); // its description
  });

  it('keeps a date while a page is unchanged, and dates a changed or new page today', () => {
    const file = join(scratch, 'dates.json');
    writeFileSync(file, JSON.stringify({ '/': { date: '2026-11-24', fingerprint: 'aaa' }, '/work': { date: '2026-11-24', fingerprint: 'bbb' }, '/gone': { date: '2026-11-01', fingerprint: 'ccc' } }));
    const fingerprints = new Map([['/', 'aaa'], ['/work', 'changed'], ['/new', 'ddd']]);
    const dates = sitemapDates({ file, fingerprints, today: '2026-11-27', write: false });
    expect(Object.fromEntries(dates)).toEqual({ '/': '2026-11-24', '/work': '2026-11-27', '/new': '2026-11-27' });
    expect(readFileSync(file, 'utf8')).toContain('/gone'); // a staging build never writes
    sitemapDates({ file, fingerprints, today: '2026-11-27', write: true });
    const saved = JSON.parse(readFileSync(file, 'utf8'));
    expect(Object.keys(saved)).toEqual(['/', '/work', '/new']); // removed pages drop out
    expect(saved['/work']).toEqual({ date: '2026-11-27', fingerprint: 'changed' });
  });

  it('keeps a valid record in the project', () => {
    const file = join(process.cwd(), 'scripts/sitemap-dates.json');
    expect(existsSync(file)).toBe(true);
    const record = JSON.parse(readFileSync(file, 'utf8')) as Record<string, { date: string; fingerprint: string }>;
    expect(record['/']).toBeDefined();
    for (const [route, v] of Object.entries(record)) {
      expect(route).toMatch(/^\/[a-z0-9/-]*$/);
      expect(v.date, route).toMatch(/^2\d{3}-\d{2}-\d{2}$/);
      expect(v.fingerprint, route).toMatch(/^[0-9a-f]{16}$/);
    }
  });
});
