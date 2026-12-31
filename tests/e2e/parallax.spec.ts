import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { atRest } from './at-rest';

/**
 * Parallax (motion.css): pictures slide into place as they arrive on screen, rest exactly as
 * framed, and slide on as they leave; motifs drift in their lanes; the hero film recedes.
 * Text rises into place, rests while it is read and draws away under the header, and never
 * runs into anything. Films, boards, frames and forms never move, no bare edge ever shows,
 * and nothing moves under reduced motion.
 */
const OFFLINE = pathToFileURL(resolve('dist/client/downloads/weamaze-visionary.html')).href;
const ROUTES = ['/', '/services/ai-creative-studio', '/approach', '/studio', '/insights', '/insights/before-you-brief-a-creative-technology-studio', '/work', '/work/digitfms-nothing-moves-unseen', '/work/paul-mnisi-the-culture-connector', '/work/if-bugs-were-men'];
test.describe.configure({ mode: 'parallel' }); // no test depends on another
const PICTURE = '[data-parallax-layer="media"]';
/** Everything the text rules in motion.css move. */
const TEXT = ['[data-parallax-text="self"]', ...['group', 'lead', 'first', 'hero'].map((k) => `[data-parallax-text="${k}"] > :not([data-still])`)].join(', ');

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

test('every page has depth; films, boards, forms and controls of the page never move', async ({ page }) => {
  for (const route of ROUTES) {
    await page.goto(route, { waitUntil: 'load' });
    const info = await page.evaluate((text) => {
      const layers = Array.from(document.querySelectorAll<HTMLElement>('[data-parallax-layer]'));
      const pictures = layers.filter((l) => l.dataset.parallaxLayer === 'media');
      return {
        layers: layers.length,
        withText: layers.filter((l) => (l.textContent ?? '').trim().length > 0).length,
        orphan: layers.filter((l) => !l.parentElement?.closest('[data-parallax-frame]')).length,
        controls: layers.filter((l) => l.querySelector('a, button, video[controls]')).length,
        boards: pictures.filter((l) => /-board|storyboard/.test(l.querySelector('img')?.currentSrc || l.querySelector('img')?.src || '')).length,
        texts: document.querySelectorAll(text).length,
        mustStay: Array.from(document.querySelectorAll(text)).filter((t) => t.querySelector('form, input, textarea, video, img, [aria-live], [role="status"], [role="alert"]')).length,
      };
    }, TEXT);
    expect(info.layers, route).toBeGreaterThanOrEqual(1);
    expect(info.withText, route).toBe(0);
    expect(info.orphan, route).toBe(0);
    expect(info.controls, route).toBe(0);
    expect(info.boards, route).toBe(0);
    expect(info.texts, `${route}: moving text`).toBeGreaterThanOrEqual(6);
    expect(info.mustStay, `${route}: forms, films, messages in moving text`).toBe(0);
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
  await atRest(page);
  const early = await layerY(page, PICTURE);
  await scrollFrameTo(page, PICTURE, 0.95);
  await atRest(page);
  const late = await layerY(page, PICTURE);
  expect(early).toBeLessThan(-0.1 * before[1]!); // short of its place as it arrives
  expect(late).toBeGreaterThan(0.1 * before[1]!); // on past it as it leaves: reads as depth
  expect(await frameBox()).toEqual(before);

  const top = (y: number) => page.evaluate((v) => window.scrollTo({ top: v, behavior: 'instant' }), y);
  await top(0);
  await atRest(page);
  expect(await layerY(page, '[data-parallax-layer="hero"]')).toBeCloseTo(0, 0);
  await top(450);
  await atRest(page);
  const hero = await layerY(page, '[data-parallax-layer="hero"]');
  expect(hero).toBeGreaterThan(60);
  expect(hero).toBeLessThan(450); // slower than the page: the film recedes
  // The copy lies in front: it leaves ahead of the page, the upper lines most, so none closes up on another.
  const lines = () => page.locator('[data-hero-copy] > *').evaluateAll((els) => els.map((el) => parseFloat(getComputedStyle(el).translate.split(' ')[1] ?? '0')));
  const leaving = await lines();
  expect(leaving[0]).toBeLessThan(-40);
  expect(leaving.every((y, i) => i === 0 || y > leaving[i - 1]!), String(leaving)).toBe(true);
  expect(leaving.at(-1)).toBeLessThan(-15);
  await top(0);
  await atRest(page);
  for (const y of await lines()) expect(y).toBeCloseTo(0, 1);
});

/**
 * Scrolls the page in steps; at each, sets every piece of moving text on the screen against the
 * layout at rest: where it stands, and whether its shift makes it touch other text, a picture,
 * a film or a control that it does not touch at rest.
 */
const readText = (page: Page, step: number) => page.evaluate(async ({ sel, by }) => {
  const frame = () => new Promise((r) => requestAnimationFrame(r));
  type Item = { el: Element; box: () => DOMRect; mover: Element | null; name: string };
  const header = document.querySelector('header')!.getBoundingClientRect().bottom;
  const vh = document.documentElement.clientHeight;
  const shown = (e: Element) => !e.closest('.sr-only, dialog') && !(e.closest('details:not([open])') && !e.closest('summary')) && getComputedStyle(e).visibility !== 'hidden';
  const collect = (): Item[] => {
    const movers = Array.from(document.querySelectorAll(sel));
    const mover = (e: Element) => movers.filter((m) => m.contains(e)).pop() ?? null;
    const items: Item[] = [];
    const words = document.createTreeWalker(document.querySelector('main')!, NodeFilter.SHOW_TEXT);
    for (let n = words.nextNode(); n; n = words.nextNode()) {
      const e = n.parentElement!;
      if (!n.textContent!.trim() || !shown(e)) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      items.push({ el: e, box: () => range.getBoundingClientRect(), mover: mover(e), name: n.textContent!.trim().slice(0, 30) });
    }
    for (const e of document.querySelectorAll('main [data-parallax-frame]:not([data-motif-lane], [data-parallax-frame="rail"]), main video, main button, main a[class*="min-h-12"], main input, main textarea')) {
      // What moves inside a frame is cut off at the frame's edge: the frame is what shows.
      if (e.tagName === 'VIDEO' && e.closest('[data-parallax-frame]')) continue;
      if (shown(e) && e.getBoundingClientRect().width > 2) items.push({ el: e, box: () => e.getBoundingClientRect(), mover: mover(e), name: `<${e.tagName.toLowerCase()}>` });
    }
    return items;
  };
  const items = collect();
  const shift = (m: Element | null) => (m ? parseFloat(getComputedStyle(m).translate.split(' ')[1] ?? '0') || 0 : 0);
  const touch = (a: DOMRect, b: DOMRect, dy: number) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > dy;
  const seen = { up: 0, down: 0, wandering: 0, hits: new Set<string>(), sideways: 0, texts: document.querySelectorAll(sel).length };
  for (let y = 0; y <= document.documentElement.scrollHeight - vh + by; y += by) {
    window.scrollTo({ top: y, behavior: 'instant' });
    await frame();
    await frame();
    seen.sideways = Math.max(seen.sideways, document.documentElement.scrollWidth - innerWidth);
    const on = items.map((i) => ({ i, b: i.box(), s: shift(i.mover) })).filter(({ b }) => b.height > 0 && b.bottom > header && b.top < vh);
    for (const m of new Set(on.map(({ i }) => i.mover))) {
      if (!m) continue;
      const s = shift(m);
      seen.down = Math.max(seen.down, s);
      seen.up = Math.min(seen.up, s);
      const top = m.getBoundingClientRect().top - s; // its place in the layout
      const opens = m.parentElement!.matches('[data-parallax-text="lead"], [data-parallax-text="hero"]');
      if (!opens && top > header + 0.23 * vh && top < 0.59 * vh) seen.wandering = Math.max(seen.wandering, Math.abs(s));
    }
    for (const a of on) {
      if (!a.i.mover || !a.s) continue;
      for (const b of on) {
        if (a.i === b.i || a.i.mover === b.i.mover || a.i.el.contains(b.i.el) || b.i.el.contains(a.i.el) || !touch(a.b, b.b, 1)) continue;
        const rest = (q: typeof a) => new DOMRect(q.b.x, q.b.y - q.s, q.b.width, q.b.height);
        if (!touch(rest(a), rest(b), 0)) seen.hits.add(`"${a.i.name}" on "${b.i.name}" at ${y}`);
      }
    }
  }
  return { ...seen, hits: [...seen.hits].slice(0, 6) };
}, { sel: TEXT, by: step });

for (const [name, width, height] of [['desktop', 1440, 900], ['tablet', 768, 1024], ['phone', 390, 844], ['small phone', 320, 568]] as const) {
  test(`${name}: text moves at the edges, rests while it is read, and never runs into anything`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height });
    for (const route of ['/', '/work', '/services/ai-creative-studio', '/work/paul-mnisi-the-culture-connector', '/studio', '/insights']) {
      await page.goto(route, { waitUntil: 'load' });
      await page.addStyleTag({ content: '[data-reveal]{opacity:1!important;transform:none!important}' });
      const r = await readText(page, 75);
      expect(r.hits, route).toEqual([]);
      expect(r.down, `${route}: rises into place`).toBeGreaterThan(12);
      expect(r.up, `${route}: draws away`).toBeLessThan(-12);
      expect(r.wandering, `${route}: out of place while it is read`).toBeLessThanOrEqual(0.2);
      expect(r.sideways, route).toBe(0);
    }
  });
}

test('a card is one link wherever it stands on the screen, and its title keeps the focus ring', async ({ page }) => {
  for (const [width, height, route] of [[1440, 900, '/work'], [390, 844, '/insights']] as const) {
    await page.setViewportSize({ width, height });
    await page.goto(route, { waitUntil: 'load' });
    const r = await page.evaluate(async () => {
      const frame = () => new Promise((q) => requestAnimationFrame(q));
      const header = document.querySelector('header')!.getBoundingClientRect().bottom;
      const missed = new Set<string>();
      let asked = 0;
      for (let y = 0; y <= document.documentElement.scrollHeight - innerHeight; y += 120) {
        window.scrollTo({ top: y, behavior: 'instant' });
        await frame();
        await frame();
        for (const title of document.querySelectorAll('.wv-card-title')) {
          const link = title.closest('a')!;
          for (const e of title.closest('article')!.querySelectorAll('[data-parallax-frame], p, span')) {
            const b = e.getBoundingClientRect();
            const at = b.top + b.height / 2;
            if (!b.width || at < header + 2 || at > innerHeight - 2) continue;
            asked++;
            if (!link.contains(document.elementFromPoint(b.left + Math.min(40, b.width / 2), at))) missed.add(`${e.textContent!.slice(0, 30) || 'picture'} at ${y}`);
          }
        }
      }
      return { asked, missed: [...missed] };
    });
    expect(r.asked, route).toBeGreaterThan(60);
    expect(r.missed, route).toEqual([]);
  }
  await page.keyboard.press('Tab');
  const title = page.locator('.wv-card-title').first();
  await title.locator('xpath=..').focus();
  await expect(title).toHaveCSS('outline-style', 'solid');
  await expect(title).toHaveCSS('outline-width', '2px');
});

test('motifs drift inside their own lanes', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/studio', { waitUntil: 'load' });
  const motif = '[data-parallax-layer="motif"]';
  await scrollFrameTo(page, motif, 0.2);
  await atRest(page);
  const a = await layerY(page, motif);
  await scrollFrameTo(page, motif, 0.8);
  await atRest(page);
  const b = await layerY(page, motif);
  expect(b).toBeGreaterThan(a);
});

test('reduced motion: nothing drifts, text included, and media sit flush in their frames', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  for (const route of ['/', '/studio', '/work', '/work/digitfms-nothing-moves-unseen']) {
    await page.goto(route, { waitUntil: 'load' });
    for (const y of [0, 600, 1800, 3200]) {
      await page.evaluate((v) => window.scrollTo(0, v), y);
      await atRest(page);
      const moved = await page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>('[data-parallax-layer]')).filter((l) => {
        const cs = getComputedStyle(l);
        const frame = l.closest('[data-parallax-frame]')!.getBoundingClientRect();
        const r = l.getBoundingClientRect();
        return cs.translate !== 'none' || cs.animationName !== 'none' || (l.dataset.parallaxLayer !== 'motif' && Math.abs(r.height - frame.height) > 1);
      }).length);
      expect(moved, `${route} @${y}`).toBe(0);
      const text = await page.locator(TEXT).evaluateAll((els) => els.filter((e) => getComputedStyle(e).translate !== 'none' || getComputedStyle(e).animationName !== 'none').length);
      expect(text, `${route} @${y}: text`).toBe(0);
    }
  }
  await ctx.close();
});

const NO_TIMELINES = 'Without CSS scroll timelines the one-page edition stands still.';
test('offline edition: pictures and text move on CSS alone, in the sideways rails too', async ({ browser, browserName }) => {
  test.skip(browserName === 'firefox', NO_TIMELINES);
  // With JavaScript off, as in WhatsApp's viewer.
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, javaScriptEnabled: false });
  const page = await ctx.newPage();
  await page.goto(OFFLINE, { waitUntil: 'load' });
  for (const sel of [PICTURE, `[data-parallax-frame="rail"] ${PICTURE}`]) {
    await scrollFrameTo(page, sel, 0.04);
    await atRest(page, { scripts: false });
    expect(await layerY(page, sel)).toBeLessThan(-25);
    await scrollFrameTo(page, sel, 0.5);
    await atRest(page, { scripts: false });
    expect(Math.abs(await layerY(page, sel))).toBeLessThan(0.6);
    await scrollFrameTo(page, sel, 0.96);
    await atRest(page, { scripts: false });
    expect(await layerY(page, sel)).toBeGreaterThan(25);
  }
  const heading = '#work-title';
  const put = (share: number) => page.locator(heading).evaluate((el, f) => { const y = el.getBoundingClientRect().top - (parseFloat(getComputedStyle(el).translate.split(' ')[1] ?? '0') || 0); window.scrollTo({ top: window.scrollY + y - f * window.innerHeight, behavior: 'instant' }); }, share);
  for (const [share, low, high] of [[0.98, 25, 37], [0.45, -0.1, 0.1], [0.12, -33, -15]] as const) {
    await put(share);
    await atRest(page, { scripts: false });
    const y = await layerY(page, heading);
    expect(y, `heading at ${share} of the screen`).toBeGreaterThanOrEqual(low);
    expect(y, `heading at ${share} of the screen`).toBeLessThanOrEqual(high);
  }
  await ctx.close();
});

for (const [name, width, height] of [['desktop', 1440, 900], ['phone', 390, 844]] as const) {
  test(`offline edition, ${name}: no bare edge at any scroll position`, async ({ page, browserName }) => {
    test.skip(browserName === 'firefox', NO_TIMELINES);
    await page.setViewportSize({ width, height });
    await page.goto(OFFLINE, { waitUntil: 'load' });
    const r = await sweep(page, 90);
    expect(r.moved).toBeGreaterThanOrEqual(r.count - 2); // a step can pass a small one by
    expect(r.displaced).toBeLessThanOrEqual(0.6);
    expect(r.bare).toBeLessThanOrEqual(0.6);
    const t = await readText(page, 90);
    expect(t.hits).toEqual([]);
    expect(t.wandering).toBeLessThanOrEqual(0.2);
    expect(t.down).toBeGreaterThan(12);
    expect(t.up).toBeLessThan(-12);
  });
}

test('without CSS scroll timelines, script puts every picture and all text where the CSS would', async ({ browser }) => {
  const positions = [0.03, 0.12, 0.25, 0.5, 0.75, 0.88, 0.97];
  /** Where all text on the screen stands, down the whole page; by its words, as some of it is added after the page opens. */
  const readAll = (page: Page) => page.evaluate(async (sel) => {
    const out: Record<string, number> = {};
    for (let y = 0; y < document.documentElement.scrollHeight - innerHeight; y += 170) {
      window.scrollTo({ top: y, behavior: 'instant' });
      const all = () => [...document.querySelectorAll(sel)].map((el) => el.getBoundingClientRect());
      // Read once nothing has moved for four frames: on a busy computer the script learns a little later what is on the screen.
      let now = all();
      for (let still = 0, i = 0; still < 4 && i < 40; i++) {
        await new Promise((r) => requestAnimationFrame(r));
        const next = all();
        still = next.length === now.length && next.every((r, k) => r.top === now[k]!.top) ? still + 1 : 0;
        now = next;
      }
      for (const el of document.querySelectorAll(sel)) {
        const b = el.getBoundingClientRect();
        if (b.bottom > 0 && b.top < innerHeight) out[`${y} ${el.textContent!.trim().slice(0, 60)}`] = b.top;
      }
    }
    return out;
  }, TEXT);
  const read = async (page: Page) => {
    await page.waitForTimeout(800); // the script version comes in as the page is first scrolled
    const out: number[] = [];
    for (const f of positions) {
      await scrollFrameTo(page, PICTURE, f);
      await atRest(page);
      out.push(await layerY(page, PICTURE));
    }
    return out;
  };
  const css = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const one = await css.newPage();
  await one.goto('/', { waitUntil: 'load' });
  const expected = await read(one);
  await one.addStyleTag({ content: '[data-reveal]{opacity:1!important;transform:none!important}' });
  const expectedText = await readAll(one);
  await css.close();

  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(() => {
    const orig = CSS.supports.bind(CSS);
    CSS.supports = ((a: string, b?: string) => (/animation-timeline/.test(b === undefined ? a : `${a}:${b}`) ? false : b === undefined ? orig(a) : orig(a, b))) as typeof CSS.supports;
  });
  const page = await ctx.newPage();
  await page.goto('/', { waitUntil: 'load' });
  await page.addStyleTag({ content: `[data-parallax-layer], ${TEXT} {animation:none!important} [data-reveal]{opacity:1!important;transform:none!important}` });
  const actual = await read(page);
  expect(Math.min(...actual)).toBeLessThan(-40);
  expect(Math.max(...actual)).toBeGreaterThan(40);
  actual.forEach((y, i) => expect(Math.abs(y - expected[i]!), `at ${positions[i]}`).toBeLessThanOrEqual(1.5));
  const actualText = await readAll(page);
  const shared = Object.keys(expectedText).filter((k) => k in actualText);
  expect(shared.length).toBeGreaterThan(200);
  expect(shared.some((k) => k.includes('Your time zone'))).toBe(true);
  expect(shared.filter((k) => Math.abs(actualText[k]! - expectedText[k]!) > 1)).toEqual([]);
  await ctx.close();
});

test('without CSS scroll timelines the hero film moves by the same distance below the desktop layout too', async ({ browser }) => {
  const HERO = '[data-parallax-layer="hero"]';
  const read = async (page: Page) => {
    await page.goto('/', { waitUntil: 'load' });
    await page.waitForTimeout(800);
    const out: number[] = [];
    for (const y of [200, 300, 400]) { // the script version fades in over the first fifth of a screen
      await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), y);
      await atRest(page);
      out.push(await layerY(page, HERO));
    }
    return out;
  };
  for (const width of [700, 900]) {
    const css = await browser.newPage({ viewport: { width, height: 800 } });
    const expected = await read(css);
    await css.close();
    const page = await browser.newPage({ viewport: { width, height: 800 } });
    await page.addInitScript(() => {
      const orig = CSS.supports.bind(CSS);
      CSS.supports = ((a: string, b?: string) => (/animation-timeline/.test(b === undefined ? a : `${a}:${b}`) ? false : b === undefined ? orig(a) : orig(a, b))) as typeof CSS.supports;
      document.addEventListener('DOMContentLoaded', () => { document.head.append(Object.assign(document.createElement('style'), { textContent: '[data-parallax-layer="hero"]{animation:none!important}' })); });
    });
    const actual = await read(page);
    await page.close();
    expect(actual[2], `${width}px`).toBeGreaterThan(15);
    actual.forEach((y, i) => expect(Math.abs(y - expected[i]!), `${width}px, reading ${i}: ${actual} against ${expected}`).toBeLessThanOrEqual(1));
  }
});
