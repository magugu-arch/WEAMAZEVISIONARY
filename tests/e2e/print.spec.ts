import { expect, test } from '@playwright/test';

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

test('on paper the text is dark on white in every band, whatever the browser does with backgrounds', async ({ page }) => {
  const INK = 'rgb(17, 17, 20)';
  const SECOND = 'rgb(52, 52, 58)';
  for (const path of ['/terms', '/', '/work/digitfms-nothing-moves-unseen', '/contact']) {
    await page.goto(path, { waitUntil: 'load' });
    await page.emulateMedia({ media: 'print' });
    // Every piece of text: its colour, and the nearest ground behind it.
    const pale = await page.evaluate(([ink, second]) => {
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
    }, [INK, SECOND]);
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
      await page.setViewportSize({ width: 1280, height: 720 });
    }
    // What only works on a screen and lies over a film or a picture is not printed over it.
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
