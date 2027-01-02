import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/** On paper: nothing waits to be scrolled into view, and nothing fixed to the screen is printed over the text of every sheet. */
test.describe.configure({ mode: 'parallel' });

for (const path of ['/', '/studio', '/work', '/terms', '/insights/rights-in-ai-assisted-creative-work']) {
  test(`${path}: printed without scrolling, it is complete and nothing lies over it`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(path, { waitUntil: 'load' });
    const header = page.locator('header').first();
    const skip = page.locator('.skip-link');
    const blocks = page.locator('main [data-reveal]');
    if (path !== '/terms') await expect(page.locator('main [data-reveal="pending"]')).not.toHaveCount(0);
    await expect(header).toHaveCSS('position', 'fixed');

    await page.emulateMedia({ media: 'print' });
    await expect(header).toHaveCSS('position', 'absolute');
    await expect(skip).toBeHidden();
    const states = await blocks.evaluateAll((all) => all.map((e) => { const s = getComputedStyle(e); return `${s.opacity} ${s.transform}`; }));
    expect(states.filter((s) => s !== '1 none')).toEqual([]);
    expect((await page.pdf({ format: 'A4' })).length).toBeGreaterThan(10_000);

    await page.emulateMedia({ media: 'screen' });
    await expect(header).toHaveCSS('position', 'fixed');
    await page.keyboard.press('Tab');
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
  });
}

test('with less motion asked for, blocks still fade in on screen', async ({ browser }) => {
  const ctx = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await page.goto('/', { waitUntil: 'load' });
  const block = page.locator('main [data-reveal]').first();
  await expect(block).toHaveCSS('transition-property', 'opacity');
  expect(parseFloat(await block.evaluate((e) => getComputedStyle(e).transitionDuration))).toBeGreaterThan(0);
  await ctx.close();
});

/** Every piece of text: its colour against the nearest ground behind it. Those under 4.5:1 are returned. */
const paleText = (page: Page, ink: string, second: string) => page.evaluate(([ink, second]) => {
  const lum = (c: string) => { const [r, g, b] = c.match(/[\d.]+/g)!.slice(0, 3).map((v) => { const x = Number(v) / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!; };
  const out: string[] = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement!;
    if (!n.textContent!.trim() || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) || el.closest('dialog, noscript, script, style')) continue;
    const color = getComputedStyle(el).color;
    let ground = 'rgb(255, 255, 255)';
    for (let p: Element | null = el; p; p = p.parentElement) { const bg = getComputedStyle(p).backgroundColor; if (!/rgba\(.*, 0\)$|transparent/.test(bg)) { ground = bg; break; } }
    const ratio = (Math.max(lum(color), lum(ground)) + 0.05) / (Math.min(lum(color), lum(ground)) + 0.05);
    if (ratio < 4.5) out.push(`${ratio.toFixed(2)} ${color} on ${ground}: ${n.textContent!.trim().slice(0, 40)}`);
  }
  const main = getComputedStyle(document.querySelector('main h1')!).color;
  return { out: [...new Set(out)].slice(0, 12), main, ok: main === ink || main === second };
}, [ink, second]);

const INK = 'rgb(17, 17, 20)';
const SECOND = 'rgb(52, 52, 58)';

test('on paper the text is dark on white in every band, whatever the browser does with backgrounds', async ({ page }) => {
  for (const path of ['/terms', '/', '/work/digitfms-nothing-moves-unseen', '/contact']) {
    await page.goto(path, { waitUntil: 'load' });
    await page.emulateMedia({ media: 'print' });
    const pale = await paleText(page, INK, SECOND);
    expect(pale.out, path).toEqual([]);
    // The header's words are not printed over the opening film either: the film begins below them.
    if (path === '/') {
      // On a sheet as wide as a desktop screen the opening words would lie on the film: it makes room for them.
      await expect(page.locator('[data-hero-film]')).toBeHidden();
      // On a sheet of paper the film has its own window, below the header.
      await page.setViewportSize({ width: 794, height: 1123 });
      const [header, film] = await Promise.all([page.locator('header').first().boundingBox(), page.locator('[data-hero-film]').boundingBox()]);
      expect(film!.y).toBeGreaterThanOrEqual(header!.y + header!.height - 1);
      expect(film!.height).toBeGreaterThan(200);
      // Its Pause and Watch buttons work on a screen only: they are not printed over it.
      await expect(page.locator('[data-hero-film] button:visible')).toHaveCount(0);
      await page.emulateMedia({ media: 'screen' });
      await expect(page.locator('[data-hero-film] button:visible')).not.toHaveCount(0);
      await page.emulateMedia({ media: 'print' });
      await page.setViewportSize({ width: 1280, height: 720 });
    }
    // What only works on a screen and lies over a film or a picture is not printed over it (more on this below).
    await expect(page.locator('main button:has-text("film"):visible')).toHaveCount(0);
    expect(pale.main, path).toBe(INK);
    expect(await page.evaluate(() => [getComputedStyle(document.body).backgroundColor, getComputedStyle(document.querySelector('footer')!).backgroundColor])).toEqual(['rgb(255, 255, 255)', 'rgb(255, 255, 255)']);
    await page.emulateMedia({ media: 'screen' });
    await expect(page.locator('body')).toHaveCSS('background-color', INK); // and the screen is as it was
  }
});

test('on paper every answer is printed: a closed one cannot be opened there', async ({ page }) => {
  await page.goto('/services', { waitUntil: 'load' });
  const answers = page.locator('[data-disclosure][role="region"]');
  expect(await answers.count()).toBeGreaterThan(2);
  const heights = () => answers.evaluateAll((all) => all.map((a) => Math.round(a.getBoundingClientRect().height)));
  expect((await heights()).filter((h) => h === 0).length).toBeGreaterThan(1); // closed on screen
  await page.emulateMedia({ media: 'print' });
  expect((await heights()).filter((h) => h < 20)).toEqual([]);
  expect(await answers.evaluateAll((all) => all.map((a) => getComputedStyle(a).opacity))).not.toContain('0');
  await page.emulateMedia({ media: 'screen' });
  await expect.poll(async () => (await heights()).filter((h) => h === 0).length).toBeGreaterThan(1); // and they close again on screen
});

test('asked for more contrast or for less transparency, the sheet is still dark ink on white', async ({ page }) => {
  // Both are settings of the visitor's device, and both change colours on the screen: neither may reach the paper.
  const cdp = await page.context().newCDPSession(page);
  for (const path of ['/', '/work/digitfms-nothing-moves-unseen']) {
    await page.goto(path, { waitUntil: 'load' });
    await page.mouse.wheel(0, 600); // the header has its ground, as it has on every sheet but the first
    await expect(page.locator('header').first()).toHaveClass(/wv-glass/);
    for (const [name, value] of [['prefers-contrast', 'more'], ['prefers-reduced-transparency', 'reduce']] as const) {
      await cdp.send('Emulation.setEmulatedMedia', { media: 'print', features: [{ name, value }] });
      expect(await page.evaluate((q) => matchMedia(q).matches, `print and (${name}: ${value})`), name).toBe(true);
      const pale = await paleText(page, INK, SECOND);
      expect(pale.out, `${path} ${name}`).toEqual([]);
      expect(pale.main, `${path} ${name}`).toBe(INK);
      // More contrast is given on paper too: the secondary text is as dark as the main text.
      const second = await page.locator('main .text-2').first().evaluate((e) => getComputedStyle(e).color);
      expect(second, `${path} ${name}`).toBe(name === 'prefers-contrast' ? INK : SECOND);
      await cdp.send('Emulation.setEmulatedMedia', { media: '', features: [{ name, value: '' }] });
    }
  }
});

test('what only works on a screen is not printed over a film or a picture', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/work/digitfms-nothing-moves-unseen', { waitUntil: 'load' });
  // The mark that says a picture opens full screen.
  const marks = page.locator('main button > span[data-needs-js]:visible');
  await expect(marks).not.toHaveCount(0);
  await page.emulateMedia({ media: 'print' });
  await expect(marks).toHaveCount(0);
  await expect(page.locator('main button:has-text("film"):visible')).toHaveCount(0);
  // The browser's own player bar: the cover is printed as it is without one.
  const film = page.locator('main video').first();
  await expect.poll(() => film.evaluate((v: HTMLVideoElement) => v.controls)).toBe(true);
  await film.scrollIntoViewIfNeeded();
  await expect(async () => {
    const printed = await film.screenshot();
    await film.evaluate((v: HTMLVideoElement) => { v.controls = false; });
    const bare = await film.screenshot();
    await film.evaluate((v: HTMLVideoElement) => { v.controls = true; });
    expect(printed.equals(bare)).toBe(true);
  }).toPass({ timeout: 15_000 });
});

test('on paper every closed section is printed too: a film\'s script is complete', async ({ page }) => {
  await page.goto('/work/if-bugs-were-men', { waitUntil: 'load' });
  const scenes = page.locator('main details');
  expect(await scenes.count()).toBeGreaterThan(4);
  /** For each section: is it open, and can what it holds be seen. */
  const state = () => scenes.evaluateAll((all) => all.map((d) => [(d as HTMLDetailsElement).open, [...d.children].filter((c) => c.tagName !== 'SUMMARY').every((c) => c.checkVisibility())]));
  const onScreen = await state();
  expect(onScreen.filter(([open, seen]) => !open && !seen).length).toBeGreaterThan(3); // closed on screen
  // By the style sheet alone, where the browser can.
  await page.emulateMedia({ media: 'print' });
  expect((await state()).filter(([, seen]) => !seen)).toEqual([]);
  expect((await page.pdf({ format: 'A4' })).length).toBeGreaterThan(10_000);
  await page.emulateMedia({ media: 'screen' });
  await expect.poll(state).toEqual(onScreen);
  // And by opening them for the sheet, where it cannot: they are closed again after it.
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
  expect((await state()).filter(([open]) => !open)).toEqual([]);
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect.poll(state).toEqual(onScreen);
});
