import { expect, test } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { textOffset } from '../../src/lib/parallax';
import { atRest } from './at-rest';

/**
 * Moving text (motion.css): the space it needs, worked out for every page; what stands on one
 * line stays on one line; and the script version, for browsers without CSS scroll timelines.
 * How it looks while scrolling is measured in parallax.spec.ts.
 */
const OFFLINE = pathToFileURL(resolve('dist/client/downloads/weamaze-visionary.html')).href;
const MOVES = ['[data-parallax-text="self"]', ...['group', 'lead', 'first', 'hero'].map((k) => `[data-parallax-text="${k}"] > :not([data-still])`)].join(', ');
test.describe.configure({ mode: 'parallel' });

const everyPage = async (page: Page) => {
  const xml = await (await page.request.get('/sitemap.xml')).text();
  const paths = [...xml.matchAll(/<loc>https?:\/\/[^/<]+([^<]*)<\/loc>/g)].map((m) => m[1] || '/');
  expect(paths.length).toBeGreaterThan(25);
  return [...paths, OFFLINE];
};

/** The page at rest: every word, picture, button and ruled line, where it stands and which moving element carries it. */
const layout = (page: Page) => page.evaluate((sel) => {
  type Thing = { name: string; left: number; right: number; top: number; bottom: number; line: number; size: number; mover: number };
  // A page's opening block only ever draws away from what is below it.
  const leads = `[data-parallax-text="lead"] > *${innerWidth >= 1024 ? ', [data-parallax-text="hero"] > *' : ''}`;
  const elements = Array.from(document.querySelectorAll(sel)).filter((e) => !e.matches(leads));
  const px = (e: Element, name: string) => parseFloat(getComputedStyle(e).getPropertyValue(name)) || 0;
  const movers = elements.map((e) => ({ top: e.getBoundingClientRect().top + scrollY, rise: px(e, '--wv-text-in'), leave: px(e, '--wv-text-out') }));
  const main = document.querySelector('main')!;
  const shown = (e: Element) => !e.closest('.sr-only, dialog') && !e.closest(leads) && !(e.closest('details:not([open])') && !e.closest('summary')) && getComputedStyle(e).visibility !== 'hidden';
  const things: Thing[] = [];
  const add = (e: Element, b: DOMRect, name: string, line = NaN) => {
    if (b.width <= 1) return;
    let mover = -1;
    elements.forEach((m, i) => { if (m.contains(e)) mover = i; }); // the innermost comes last
    things.push({ name, left: b.left, right: b.right, top: b.top + scrollY, bottom: b.bottom + scrollY, line: line + scrollY, size: parseFloat(getComputedStyle(e).fontSize), mover });
  };
  const words = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
  for (let n = words.nextNode(); n; n = words.nextNode()) {
    if (!n.textContent!.trim() || !shown(n.parentElement!)) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    const first = range.getClientRects()[0];
    if (!first) continue; // not displayed at this size
    add(n.parentElement!, range.getBoundingClientRect(), `"${n.textContent!.trim().slice(0, 34)}"`, first.top + first.height / 2);
  }
  for (const e of main.querySelectorAll('*')) {
    if (!shown(e)) continue;
    const b = e.getBoundingClientRect();
    const framed = e.parentElement!.closest('[data-parallax-frame]');
    if (e.matches('[data-parallax-frame]:not([data-motif-lane], [data-parallax-frame="rail"]), button, a[class*="min-h-12"], input, textarea') || (e.matches('video') && !framed)) add(e, b, `<${e.tagName.toLowerCase()}>`);
    const cs = getComputedStyle(e);
    for (const [width, colour, y] of [[cs.borderTopWidth, cs.borderTopColor, b.top], [cs.borderBottomWidth, cs.borderBottomColor, b.bottom - 1]] as const) {
      if (parseFloat(width) > 0 && !/, 0\)$/.test(colour)) add(e, new DOMRect(b.left, y, b.width, 1), 'a ruled line');
    }
  }
  things.sort((a, b) => a.top - b.top);
  return { movers, things, header: px(document.documentElement, '--wv-header-h') };
}, MOVES);

for (const [width, height] of [[1440, 900], [1024, 768], [820, 1180], [390, 844], [320, 568]] as const) {
  test(`${width}×${height}: wherever the visitor stops, moving text keeps its distance on every page, and its line`, async ({ browser }) => {
    test.setTimeout(120_000);
    const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    let neighbours = 0;
    for (const path of await everyPage(page)) {
      await page.goto(path, { waitUntil: 'load' });
      const { movers, things, header } = await layout(page);
      const shift = (mover: number, scroll: number) => {
        const m = movers[mover];
        return m ? textOffset(m.top - scroll, height, header, m.rise, m.leave) : 0;
      };
      const crowded: string[] = [];
      const uneven: string[] = [];
      things.forEach((upper, i) => {
        for (const lower of things.slice(i + 1)) {
          if (lower.top > upper.bottom + 80) break;
          if (upper.mover === lower.mover) continue;
          const [a, b] = [movers[upper.mover], movers[lower.mover]];
          const opens = (!a || upper.top - a.top < 16) && (!b || lower.top - b.top < 16); // the first line of what moves
          if (opens && Math.abs(upper.line - lower.line) < 3 && Math.abs(upper.size - lower.size) < 3 && !(a && b && Math.abs(a.top - b.top) < 1.5 && a.rise === b.rise && a.leave === b.leave)) uneven.push(`${upper.name} and ${lower.name}`);
          const space = lower.top - upper.bottom;
          if (space < -0.5 || Math.min(upper.right, lower.right) - Math.max(upper.left, lower.left) < 1) continue;
          neighbours++;
          for (let y = Math.max(0, lower.top - height - 40); y <= upper.bottom - header + 40; y += 6) {
            const from = upper.bottom + shift(upper.mover, y);
            const to = lower.top + shift(lower.mover, y);
            if (from - y < header || to - y > height || to - from >= Math.min(space, 10) - 0.5) continue;
            crowded.push(`${upper.name} above ${lower.name}: ${space.toFixed(0)}px, only ${(to - from).toFixed(0)}px at ${Math.round(y)}`);
            break;
          }
        }
      });
      expect(crowded, path).toEqual([]);
      expect(uneven, `${path}: on one line, but moving apart`).toEqual([]);
    }
    expect(neighbours).toBeGreaterThan(800);
    await ctx.close();
  });
}

/** A mouse-driven browser without CSS scroll timelines: neither the stylesheet nor the script finds them. */
const withoutTimelines = async (browser: Browser, width: number, height: number) => {
  const ctx = await browser.newContext({ viewport: { width, height } });
  await ctx.addInitScript(() => {
    const orig = CSS.supports.bind(CSS);
    CSS.supports = ((a: string, b?: string) => (/animation-timeline/.test(b === undefined ? a : `${a}:${b}`) ? false : b === undefined ? orig(a) : orig(a, b))) as typeof CSS.supports;
  });
  // The page would refuse a changed stylesheet: its integrity check has to go first.
  await ctx.route((url) => !/\.\w+$/.test(url.pathname), async (route) => {
    if (route.request().resourceType() !== 'document') return route.fallback();
    const res = await route.fetch();
    await route.fulfill({ response: res, body: (await res.text()).replaceAll(/ integrity="[^"]*"/g, '') });
  });
  await ctx.route('**/*.css', async (route) => {
    const res = await route.fetch();
    const css = (await res.text()).replaceAll('@supports (animation-timeline:view())', '@supports (animation-timeline:none-of-that())');
    expect(css).toContain('none-of-that');
    await route.fulfill({ response: res, body: css });
  });
  return ctx;
};
/** How far each piece of moving text on the screen stands from its place, by its words. */
const shifts = (page: Page) => page.evaluate((sel) => Array.from(document.querySelectorAll(sel)).flatMap((e) => {
  const b = e.getBoundingClientRect();
  const y = parseFloat(getComputedStyle(e).translate.split(' ')[1] ?? '0') || 0;
  const cs = getComputedStyle(e);
  return b.bottom > 0 && b.top < innerHeight ? [{ words: e.textContent!.trim().slice(0, 40), top: b.top - y, y, rise: parseFloat(cs.getPropertyValue('--wv-text-in')) || 0, leave: parseFloat(cs.getPropertyValue('--wv-text-out')) || 0, opens: Boolean(e.parentElement!.matches('[data-parallax-text="lead"], [data-parallax-text="hero"]')) }] : [];
}), MOVES);

test('script version: nothing on the screen hops when the script starts', async ({ browser }) => {
  const ctx = await withoutTimelines(browser, 1440, 900);
  const page = await ctx.newPage();
  await page.addInitScript((sel) => {
    const w = window as unknown as { hops: string[] };
    w.hops = [];
    const at = new Map<Element, number>();
    const look = () => {
      if (window.scrollY === 0) {
        for (const e of document.querySelectorAll(`${sel}, [data-parallax-layer]`)) {
          const y = parseFloat(getComputedStyle(e).translate.split(' ')[1] ?? '0') || 0;
          const b = e.getBoundingClientRect();
          if (b.top - y < innerHeight && Math.abs(y - (at.get(e) ?? 0)) > 0.5) w.hops.push(`${e.textContent!.trim().slice(0, 30) || 'picture or motif'}: ${y}px`);
          at.set(e, y);
        }
      }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  }, MOVES);
  for (const path of ['/work', '/insights', '/approach', '/']) {
    await page.goto(path, { waitUntil: 'load' });
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => (window as unknown as { hops: string[] }).hops), path).toEqual([]);
    // The script did start, and what comes onto the screen later does rise.
    await page.evaluate(async () => { for (let y = 0; y < 1500; y += 60) { window.scrollTo({ top: y, behavior: 'instant' }); await new Promise((r) => requestAnimationFrame(r)); } });
    await atRest(page);
    expect((await shifts(page)).some((t) => Math.abs(t.y) > 5), path).toBe(true);
  }
  await ctx.close();
});

test('script version: after a filter, text is on the curve without any scrolling', async ({ browser }) => {
  const ctx = await withoutTimelines(browser, 1280, 1200);
  const page = await ctx.newPage();
  await page.goto('/work', { waitUntil: 'load' });
  await page.addStyleTag({ content: '[data-reveal]{opacity:1!important;transform:none!important}' });
  await page.waitForTimeout(300); // the motion comes in as the page is first scrolled
  await page.getByRole('button', { name: 'Digital Experiences', exact: true }).first().evaluate((b) => window.scrollTo({ top: b.getBoundingClientRect().top + window.scrollY - 120, behavior: 'instant' }));
  await atRest(page);
  let compared = 0;
  for (const name of ['Digital Experiences', '3D & Motion', 'Brand Strategy', 'Creative Studio']) {
    await page.getByRole('button', { name, exact: true }).first().click();
    await atRest(page);
    for (const t of await shifts(page)) {
      if (t.opens) continue;
      compared++;
      expect(Math.abs(t.y - textOffset(t.top, 1200, 88, t.rise, t.leave)), `${name}: ${t.words}`).toBeLessThanOrEqual(0.5);
    }
  }
  expect(compared).toBeGreaterThan(12);
  await ctx.close();
});

test('script version: everything is in its place on paper, and as soon as less motion is asked for', async ({ browser }) => {
  const ctx = await withoutTimelines(browser, 1440, 900);
  const page = await ctx.newPage();
  await page.goto('/studio', { waitUntil: 'load' });
  await atRest(page); // the motion comes in as the page is first scrolled
  await page.evaluate(() => window.scrollTo({ top: 700, behavior: 'instant' }));
  await atRest(page);
  const moved = () => page.locator(`${MOVES}, [data-parallax-layer]`).evaluateAll((els) => els.filter((e) => getComputedStyle(e).translate !== 'none').length);
  expect(await moved()).toBeGreaterThan(5);
  await page.emulateMedia({ media: 'print' });
  expect(await moved()).toBe(0);
  await page.emulateMedia({ media: 'screen', reducedMotion: 'reduce' });
  expect(await moved()).toBe(0);
  await ctx.close();
});

test('forced colours: the focus ring of a card title is the system highlight, as everywhere else', async ({ browser }) => {
  const ctx = await browser.newContext({ forcedColors: 'active' });
  const page = await ctx.newPage();
  await page.goto('/insights', { waitUntil: 'load' });
  await page.keyboard.press('Tab');
  const highlight = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement('i'));
    probe.style.cssText = 'forced-color-adjust: none; color: Highlight';
    return getComputedStyle(probe).color;
  });
  await page.locator('a:has(> .wv-card-title)').first().focus();
  expect(await page.locator('.wv-card-title').first().evaluate((e) => getComputedStyle(e).outlineColor)).toBe(highlight);
  await ctx.close();
});

test('contrast themes: a main button keeps its shape, and the name in the logo can be read', async ({ browser }) => {
  const ctx = await browser.newContext({ forcedColors: 'active', colorScheme: 'light', viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const letters = 'svg path[fill="var(--color-ivory)"]';
  for (const path of ['/', '/contact', '/downloads/weamaze-visionary.html']) {
    await page.goto(path, { waitUntil: 'load' });
    expect(parseFloat(await page.locator('.btn-primary:visible').first().evaluate((e) => getComputedStyle(e).borderTopWidth))).toBeGreaterThanOrEqual(1);
    for (const at of ['header', 'footer']) for (const fill of await page.locator(`${at} ${letters}`).evaluateAll((all) => all.map((e) => getComputedStyle(e).fill))) expect(fill, `${path} ${at}`).not.toBe('rgb(244, 240, 232)');
  }
  // With the menu open the header is solid: its letters still follow the theme.
  await page.goto('/contact', { waitUntil: 'load' });
  await page.locator('header').getByRole('button', { name: 'Services' }).click();
  expect(await page.locator(`header ${letters}`).first().evaluate((e) => getComputedStyle(e).fill)).not.toBe('rgb(244, 240, 232)');
  await ctx.close();
});
