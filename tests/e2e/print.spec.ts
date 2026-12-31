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
