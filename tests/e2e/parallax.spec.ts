import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

/**
 * Parallax (motion.css): pictures slide into place as they arrive on screen, rest exactly as
 * framed, and slide on as they leave; motifs drift in their lanes; the hero film recedes.
 * Text, films, boards and frames never move, no bare edge ever shows, and nothing moves
 * under reduced motion.
 */
const OFFLINE = pathToFileURL(resolve('dist/client/downloads/weamaze-visionary.html')).href;
const ROUTES = ['/', '/services/ai-creative-studio', '/approach', '/studio', '/insights', '/insights/before-you-brief-a-creative-technology-studio', '/work', '/work/digitfms-nothing-moves-unseen', '/work/paul-mnisi-the-culture-connector', '/work/if-bugs-were-men'];
test.describe.configure({ mode: 'parallel' }); // no test depends on another
const PICTURE = '[data-parallax-layer="media"]';

const layerY = (page: Page, sel: string) => page.locator(sel).first().evaluate((el) => {
  const t = getComputedStyle(el).translate;
  if (t === 'none') return 0;
  const y = t.split(' ')[1] ?? '0px';
  return y.endsWith('%') ? (parseFloat(y) / 100) * (el as HTMLElement).offsetHeight : parseFloat(y);
});
const scrollFrameTo = (page: Page, sel: string, fraction: number) => page.locator(sel).first().evaluate((el, f) => {
  const frame = el.closest('[data-parallax-frame]')!;
  const r = frame.getBoundingClientRect();
  // fraction 0 → frame just entering at the bottom; 1 → just leaving at the top
  const y = window.scrollY + r.top - window.innerHeight + f * (window.innerHeight + r.height);
  window.scrollTo({ top: Math.max(0, y), behavior: 'instant' });
}, fraction);

/** Scrolls the page in steps; at each, measures every picture against its own window. */
const sweep = (page: Page, step: number) => page.evaluate(async ({ sel, by }) => {
  const frame = () => new Promise((r) => requestAnimationFrame(r)); // timelines are brought up to date before it runs
  const layers = Array.from(document.querySelectorAll<HTMLElement>(sel));
  const seen = { bare: 0, displaced: 0, moved: new Set<HTMLElement>(), whole: new Set<HTMLElement>(), steps: 0 };
  const vh = document.documentElement.clientHeight;
  for (let y = 0; y <= document.documentElement.scrollHeight - vh + by; y += by) {
    window.scrollTo({ top: y, behavior: 'instant' });
    await frame();
    seen.steps++;
    for (const l of layers) {
      const box = l.parentElement!.getBoundingClientRect();
      if (!box.height || box.bottom <= 0 || box.top >= vh) continue;
      const r = l.getBoundingClientRect();
      const off = r.top - box.top;
      // What of the window is on screen must be covered by the picture.
      seen.bare = Math.max(seen.bare, r.top - Math.max(0, box.top), Math.min(vh, box.bottom) - r.bottom);
      if (Math.abs(off) > 8) seen.moved.add(l);
      if (box.top >= 0 && box.bottom <= vh) { seen.whole.add(l); seen.displaced = Math.max(seen.displaced, Math.abs(off)); }
    }
  }
  return { count: layers.length, bare: seen.bare, displaced: seen.displaced, moved: seen.moved.size, whole: seen.whole.size, steps: seen.steps };
}, { sel: PICTURE, by: step });

test('every page has depth; text, films and boards never move', async ({ page }) => {
  for (const route of ROUTES) {
    await page.goto(route, { waitUntil: 'load' });
    const info = await page.evaluate(() => {
      const layers = Array.from(document.querySelectorAll<HTMLElement>('[data-parallax-layer]'));
      const pictures = layers.filter((l) => l.dataset.parallaxLayer === 'media');
      return {
        layers: layers.length,
        withText: layers.filter((l) => (l.textContent ?? '').trim().length > 0).length,
        orphan: layers.filter((l) => !l.parentElement?.closest('[data-parallax-frame]')).length,
        controls: layers.filter((l) => l.querySelector('a, button, video[controls]')).length,
        boards: pictures.filter((l) => /-board|storyboard/.test(l.querySelector('img')?.currentSrc || l.querySelector('img')?.src || '')).length,
      };
    });
    expect(info.layers, route).toBeGreaterThanOrEqual(1);
    expect(info.withText, route).toBe(0);
    expect(info.orphan, route).toBe(0);
    expect(info.controls, route).toBe(0);
    expect(info.boards, route).toBe(0);
  }
});

test('the Work page and the home page: every project picture moves', async ({ page }) => {
  await page.goto('/work', { waitUntil: 'load' });
  const cards = page.locator('article:has(a[href^="/work/"]) picture');
  expect(await cards.count()).toBeGreaterThanOrEqual(6);
  expect(await cards.evaluateAll((els) => els.filter((e) => !e.closest('[data-parallax-layer="media"]')).length)).toBe(0);
  await page.goto('/', { waitUntil: 'load' });
  expect(await page.locator('article:has(a[href^="/work/"]) [data-parallax-layer="media"]').count()).toBeGreaterThanOrEqual(2);
});

for (const [name, width, height] of [['desktop', 1440, 900], ['phone', 390, 844]] as const) {
  test(`${name}: pictures move at the edges, rest exactly in place, and never show a bare edge`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const route of ['/work', '/', '/work/paul-mnisi-the-culture-connector', '/studio']) {
      await page.goto(route, { waitUntil: 'load' });
      const r = await sweep(page, 60);
      expect(r.count, route).toBeGreaterThanOrEqual(1);
      expect(r.moved, `${route}: pictures that moved`).toBe(r.count);
      expect(r.whole, `${route}: pictures seen whole`).toBeGreaterThanOrEqual(1);
      expect(r.displaced, `${route}: out of place while whole on screen`).toBeLessThanOrEqual(0.6);
      expect(r.bare, `${route}: bare edge`).toBeLessThanOrEqual(0.6);
    }
  });
}

test('desktop: a frame keeps its size, and the hero film eases away from its copy', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/', { waitUntil: 'load' });
  const frameBox = () => page.locator(PICTURE).first().evaluate((el) => { const r = el.closest('[data-parallax-frame]')!.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; });
  const before = await frameBox();
  await scrollFrameTo(page, PICTURE, 0.05);
  await page.waitForTimeout(200);
  const early = await layerY(page, PICTURE);
  await scrollFrameTo(page, PICTURE, 0.95);
  await page.waitForTimeout(200);
  const late = await layerY(page, PICTURE);
  expect(early).toBeLessThan(-0.1 * before[1]!); // short of its place as it arrives
  expect(late).toBeGreaterThan(0.1 * before[1]!); // on past it as it leaves: reads as depth
  expect(await frameBox()).toEqual(before);

  const top = (y: number) => page.evaluate((v) => window.scrollTo({ top: v, behavior: 'instant' }), y);
  await top(0);
  await page.waitForTimeout(200);
  expect(await layerY(page, '[data-parallax-layer="hero"]')).toBeCloseTo(0, 0);
  await top(450);
  await page.waitForTimeout(200);
  const hero = await layerY(page, '[data-parallax-layer="hero"]');
  expect(hero).toBeGreaterThan(60);
  expect(hero).toBeLessThan(450); // slower than the page: the film recedes
  // Copy does not move with it.
  const copyTop = await page.locator('[data-hero-copy]').evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  await top(0);
  await page.waitForTimeout(100);
  expect(await page.locator('[data-hero-copy]').evaluate((el) => el.getBoundingClientRect().top + window.scrollY)).toBeCloseTo(copyTop, 0);
});

test('motifs drift inside their own lanes', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/studio', { waitUntil: 'load' });
  const motif = '[data-parallax-layer="motif"]';
  await scrollFrameTo(page, motif, 0.2);
  await page.waitForTimeout(200);
  const a = await layerY(page, motif);
  await scrollFrameTo(page, motif, 0.8);
  await page.waitForTimeout(200);
  const b = await layerY(page, motif);
  expect(b).toBeGreaterThan(a);
});

test('reduced motion: nothing drifts and media sit flush in their frames', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  for (const route of ['/', '/studio', '/work', '/work/digitfms-nothing-moves-unseen']) {
    await page.goto(route, { waitUntil: 'load' });
    for (const y of [0, 600, 1800, 3200]) {
      await page.evaluate((v) => window.scrollTo(0, v), y);
      await page.waitForTimeout(120);
      const moved = await page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>('[data-parallax-layer]')).filter((l) => {
        const cs = getComputedStyle(l);
        const frame = l.closest('[data-parallax-frame]')!.getBoundingClientRect();
        const r = l.getBoundingClientRect();
        return cs.translate !== 'none' || cs.animationName !== 'none' || (l.dataset.parallaxLayer !== 'motif' && Math.abs(r.height - frame.height) > 1);
      }).length);
      expect(moved, `${route} @${y}`).toBe(0);
    }
  }
  await ctx.close();
});

test('offline edition: pictures move on CSS alone, in the sideways rails too', async ({ browser }) => {
  // With JavaScript off, as in WhatsApp's viewer.
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, javaScriptEnabled: false });
  const page = await ctx.newPage();
  await page.goto(OFFLINE, { waitUntil: 'load' });
  for (const sel of [PICTURE, `[data-parallax-frame="rail"] ${PICTURE}`]) {
    await scrollFrameTo(page, sel, 0.04);
    await page.waitForTimeout(200);
    expect(await layerY(page, sel)).toBeLessThan(-25);
    await scrollFrameTo(page, sel, 0.5);
    await page.waitForTimeout(200);
    expect(Math.abs(await layerY(page, sel))).toBeLessThan(0.6);
    await scrollFrameTo(page, sel, 0.96);
    await page.waitForTimeout(200);
    expect(await layerY(page, sel)).toBeGreaterThan(25);
  }
  await ctx.close();
});

for (const [name, width, height] of [['desktop', 1440, 900], ['phone', 390, 844]] as const) {
  test(`offline edition, ${name}: no bare edge at any scroll position`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto(OFFLINE, { waitUntil: 'load' });
    const r = await sweep(page, 90);
    expect(r.moved).toBeGreaterThanOrEqual(r.count - 2); // a step can pass a small one by
    expect(r.displaced).toBeLessThanOrEqual(0.6);
    expect(r.bare).toBeLessThanOrEqual(0.6);
  });
}

test('without CSS scroll timelines, script puts every picture where the CSS would', async ({ browser }) => {
  const positions = [0.03, 0.12, 0.25, 0.5, 0.75, 0.88, 0.97];
  const read = async (page: Page) => {
    const out: number[] = [];
    for (const f of positions) {
      await scrollFrameTo(page, PICTURE, f);
      await page.waitForTimeout(150);
      out.push(await layerY(page, PICTURE));
    }
    return out;
  };
  const css = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const one = await css.newPage();
  await one.goto('/', { waitUntil: 'load' });
  const expected = await read(one);
  await css.close();

  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(() => {
    const orig = CSS.supports.bind(CSS);
    CSS.supports = ((a: string, b?: string) => (/animation-timeline/.test(b === undefined ? a : `${a}:${b}`) ? false : b === undefined ? orig(a) : orig(a, b))) as typeof CSS.supports;
  });
  const page = await ctx.newPage();
  await page.goto('/', { waitUntil: 'load' });
  await page.addStyleTag({ content: '[data-parallax-layer]{animation:none!important}' });
  const actual = await read(page);
  expect(Math.min(...actual)).toBeLessThan(-40);
  expect(Math.max(...actual)).toBeGreaterThan(40);
  actual.forEach((y, i) => expect(Math.abs(y - expected[i]!), `at ${positions[i]}`).toBeLessThanOrEqual(1.5));
  await ctx.close();
});
