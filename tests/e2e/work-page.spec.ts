import { expect, test } from '@playwright/test';

/** The Work page's filters: what a visitor is watching, reading or holding stays with them. */
test.describe.configure({ mode: 'parallel' });

const FILTER = (name: string | RegExp) => ({ name });

test('a film that is playing plays on when a filter that includes it is turned on and off', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/work', { waitUntil: 'load' });
  await page.getByRole('button', { name: /Watch the film/ }).click();
  const video = page.locator('main video');
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0.2);
  const state = () => video.evaluate((v: HTMLVideoElement) => ({ paused: v.paused, at: v.currentTime }));
  let before = (await state()).at;
  for (const [press, showing] of [[/^Studio Concept/, 'Showing 3 of 7'], ['Clear filters', 'Showing 7 of 7'], ['3D & Motion', 'Showing 6 of 7'], ['Clear filters', 'Showing 7 of 7']] as const) {
    await page.getByRole('button', FILTER(press)).click();
    await expect(page.getByText(showing)).toBeVisible();
    await expect(video).toHaveCount(1);
    const now = await state();
    expect(now.paused, String(press)).toBe(false);
    expect(now.at, String(press)).toBeGreaterThanOrEqual(before);
    before = now.at;
  }
  // A filter that leaves the film out takes it, and its sound, off the page.
  await page.getByRole('button', FILTER('Digital Experiences')).click();
  await expect(video).toHaveCount(0);
});

for (const [name, width, height] of [['phone', 390, 844], ['desktop', 1280, 800]] as const) {
  test(`${name}: refreshing a filtered list returns to the card the visitor was at`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/work?status=studio-concept', { waitUntil: 'load' });
    await expect(page.getByText('Showing 3 of 7')).toBeVisible();
    const last = page.locator('main ul > li article').last();
    await last.scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy({ top: 120, behavior: 'instant' }));
    await page.waitForTimeout(300);
    const left = await page.evaluate(() => window.scrollY);
    expect(left).toBeGreaterThan(600);
    await page.reload({ waitUntil: 'load' });
    await expect(page.getByText('Showing 3 of 7')).toBeVisible();
    // The browser goes back to what was on screen, so give or take a line or two.
    await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - left)).toBeLessThanOrEqual(2);
    await expect(last).toBeInViewport();
  });
}

test('Clear filters leaves keyboard focus in the filters', async ({ page }) => {
  const all = page.getByRole('group', { name: 'Capability' }).getByRole('button', FILTER('All'));
  await page.goto('/work?service=websites-digital-experiences', { waitUntil: 'load' });
  await page.getByRole('button', FILTER('Clear filters')).focus();
  await page.keyboard.press('Enter');
  await expect(all).toBeFocused();
  // From the empty state too.
  await page.goto('/work?service=websites-digital-experiences&status=studio-concept', { waitUntil: 'load' });
  await page.getByRole('button', FILTER('Clear filters')).last().click();
  await expect(all).toBeFocused();
  await expect(all).toBeInViewport();
});

for (const width of [390, 320]) {
  test(`text at 200% fits a ${width} px screen: buttons wrap, nothing scrolls sideways`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    for (const path of ['/work', '/work?service=websites-digital-experiences&status=studio-concept', '/']) {
      await page.goto(path, { waitUntil: 'load' });
      await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
      const past = await page.evaluate(() => {
        const w = document.documentElement.clientWidth;
        return {
          page: document.documentElement.scrollWidth - w,
          controls: Array.from(document.querySelectorAll<HTMLElement>('main a, main button')).filter((e) => {
            const r = e.getBoundingClientRect();
            return r.width > 0 && getComputedStyle(e).position !== 'fixed' && (r.right > w + 1 || r.left < -1);
          }).map((e) => (e.textContent ?? '').trim().slice(0, 40)),
        };
      });
      expect(past.controls, path).toEqual([]);
      expect(past.page, path).toBeLessThanOrEqual(0);
    }
  });
}

test('with JavaScript off the filters, which need it, are not shown', async ({ browser }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false });
  const page = await ctx.newPage();
  await page.goto('/work', { waitUntil: 'load' });
  await expect(page.getByRole('button', { name: /^Client Work/ })).toBeHidden();
  await expect(page.locator('main article')).toHaveCount(7);
  await ctx.close();
});

test('buttons that need JavaScript are not shown without it, and are with it', async ({ browser }) => {
  const NEED: [string, RegExp][] = [
    ['/work/my-backyard', /^Play film/], ['/work/my-backyard', /^Copy link/],
    ['/', /^Watch the film/], ['/contact', /^Copy email address/],
  ];
  for (const js of [false, true]) {
    const ctx = await browser.newContext({ javaScriptEnabled: js });
    const page = await ctx.newPage();
    for (const [path, name] of NEED) {
      await page.goto(path, { waitUntil: 'load' });
      const button = page.locator('main').getByRole('button', { name }).first();
      if (js) await expect(button, `${path} ${name}`).toBeVisible(); else await expect(button, `${path} ${name}`).toBeHidden();
    }
    await page.goto('/work/my-backyard', { waitUntil: 'load' });
    const words = page.getByText('Select to open it full screen.').first();
    if (js) await expect(words).toBeVisible(); else await expect(words).toBeHidden();
    await expect(page.locator('main video').first()).toHaveAttribute('controls', '');
    await ctx.close();
  }
});

test('with a contrast theme the chosen filter can still be told from the others', async ({ browser }) => {
  for (const colorScheme of ['dark', 'light'] as const) {
    const ctx = await browser.newContext({ forcedColors: 'active', colorScheme, viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    await page.goto('/work', { waitUntil: 'load' });
    const filters = page.getByRole('group', { name: /Filter/ });
    // The theme's own colours for "selected", as this browser gives them. The site's fills are taken
    // away by the theme, so only these can tell the chosen filter from the others.
    const selected = await page.evaluate(() => {
      const probe = document.body.appendChild(document.createElement('i'));
      probe.style.cssText = 'forced-color-adjust:none;background:Highlight;color:HighlightText';
      const s = getComputedStyle(probe);
      const colours = `${s.backgroundColor} ${s.color}`;
      probe.remove();
      return colours;
    });
    const look = (pressed: boolean) => filters.locator(`button[aria-pressed="${pressed}"]`).first().evaluate((b) => { const s = getComputedStyle(b); return `${s.forcedColorAdjust}: ${s.backgroundColor} ${s.color}`; });
    expect(await look(true), colorScheme).toBe(`none: ${selected}`);
    expect(await look(false), colorScheme).toMatch(/^auto: /);
    await filters.getByRole('button').nth(1).click();
    await expect(filters.getByRole('button').nth(1)).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => look(true), { message: colorScheme }).toBe(`none: ${selected}`); // once its colours have settled
    // The one chosen until now has given the colours back.
    await expect(filters.getByRole('button').first()).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => filters.getByRole('button').first().evaluate((b) => { const s = getComputedStyle(b); return `${s.forcedColorAdjust}: ${s.backgroundColor} ${s.color}`; }), { message: colorScheme }).toBe(await look(false));
    expect(await look(false), colorScheme).not.toBe(`auto: ${selected}`);
    await ctx.close();
  }
});
