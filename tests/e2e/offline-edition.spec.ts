import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

/**
 * The downloadable single-file edition, opened from disk (file://) as it would
 * be after downloading on Android/iOS or opening from WhatsApp. Chromium with
 * phone emulation; real iOS Safari/Quick Look must still be checked on a device.
 */
const FILE = pathToFileURL(resolve('dist/client/downloads/weamaze-visionary.html')).href;
const PHONES = {
  iphone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' },
  android: { viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.6, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0 Mobile Safari/537.36' },
} as const;

for (const [name, device] of Object.entries(PHONES)) {
  for (const js of [true, false]) {
    test(`${name}, JavaScript ${js ? 'on' : 'off (WhatsApp/iOS Quick Look)'}: complete, self-contained and readable`, async ({ browser }) => {
      const ctx = await browser.newContext({ ...device, javaScriptEnabled: js });
      const page = await ctx.newPage();
      const external: string[] = [];
      page.on('request', (r) => { const u = r.url(); if (!u.startsWith('file:') && !u.startsWith('data:') && !u.startsWith('blob:')) external.push(u); });
      await page.goto(FILE, { waitUntil: 'load' });
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ideas with intent.Experiences with impact.');
      expect(await page.locator('h2').count()).toBeGreaterThanOrEqual(9);
      // Every image decoded from embedded data, none put off: a "lazy" one comes up late in Safari's engine.
      await expect(page.locator('img[loading="lazy"]')).toHaveCount(0);
      await expect.poll(() => page.evaluate(() => Array.from(document.images).filter((i) => !(i.complete && i.naturalWidth)).length), { timeout: 15_000 }).toBe(0);
      // Film: embedded source; with JS off, native controls give a way to pause.
      const film = page.locator('video[data-sa-film]');
      await expect(film).toHaveAttribute('poster', /^data:image\/webp/);
      expect(await film.getAttribute('src')).toMatch(/^data:video\/mp4;base64,/);
      expect(await film.locator('track[kind="captions"]').getAttribute('src')).toMatch(/^data:text\/vtt/);
      expect(await film.locator('track[kind="descriptions"]').getAttribute('src')).toMatch(/^data:text\/vtt/);
      await page.waitForFunction(() => ((document.querySelector('video[data-sa-film]') as HTMLVideoElement | null)?.readyState ?? 0) >= 1, null, { timeout: 15_000 });
      expect(await film.evaluate((v: HTMLVideoElement) => v.duration)).toBeGreaterThan(100); // the whole film, not a loop
      if (!js) {
        // Quick Look / WhatsApp viewer: a poster with native controls; nothing starts by itself.
        await expect(film).toHaveAttribute('controls', '');
        expect(await film.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
      } else {
        await expect(page.getByRole('button', { name: /^Watch the film.*with sound/ })).toBeVisible();
        await expect(page.getByRole('button', { name: /Pause film|Play film/ })).toBeVisible();
      }
      // Native accordions open without script.
      const first = page.locator('#services details').first();
      await first.locator('summary').click();
      await expect(first).toHaveAttribute('open', '');
      await expect(first.getByText('How it works')).toBeVisible();
      // In-page navigation only, plus the studio's email, its own channels (rel="me") and the
      // live site of a client whose website is shown. All are followed only when tapped.
      const links = await page.locator('a[href]').evaluateAll((as) => as.map((a) => ({ href: a.getAttribute('href') ?? '', rel: a.getAttribute('rel') ?? '' })));
      const channels = links.filter((l) => /^https:\/\//.test(l.href) && l.rel.split(/\s+/).includes('me')).map((l) => l.href);
      expect(channels).toEqual(['https://www.youtube.com/@weamazevisionary']);
      expect(links.map((l) => l.href).filter((h) => !h.startsWith('#') && !h.startsWith('mailto:') && !channels.includes(h))).toEqual(['https://paulmnisi.com/']);
      // No horizontal overflow.
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      expect(external).toEqual([]);
      await page.screenshot({ path: `docs/qa/screens/offline-edition_${name}_js-${js ? 'on' : 'off'}.jpg`, type: 'jpeg', quality: 70 });
      await ctx.close();
    });
  }
}

test('offline edition: 320 px reflow, reduced motion and WCAG 2.2 AA scan', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 320, height: 720 }, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await page.goto(FILE, { waitUntil: 'load' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  // Reduced motion: the film never starts by itself; it waits as a poster with native controls.
  const film = page.locator('video[data-sa-film]');
  await expect(film).toBeVisible();
  await expect(film).toHaveAttribute('controls', '');
  expect(await film.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
  // One pass in the page itself: the page has no frames, and the usual way takes four times as long on so large a file.
  const results = await new AxeBuilder({ page }).setLegacyMode().withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  const summary = results.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(', ')}`);
  expect(summary, summary.join('\n')).toEqual([]);
  await ctx.close();
});

test('offline edition: desktop gallery buttons and keyboard-focusable rails', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(FILE, { waitUntil: 'load' });
  const rail = page.locator('[data-sa-rail]').first();
  await rail.scrollIntoViewIfNeeded();
  const before = await rail.evaluate((el) => el.scrollLeft);
  await page.getByRole('button', { name: 'Next image' }).first().click();
  await expect.poll(() => rail.evaluate((el) => el.scrollLeft)).toBeGreaterThan(before);
  await rail.focus();
  await expect(rail).toBeFocused();
  await page.screenshot({ path: 'docs/qa/screens/offline-edition_desktop_1440.jpg', type: 'jpeg', quality: 70 });
  await ctx.close();
});

test('the offline file may load nothing from anywhere, and its own script is pinned by hash', async ({ page }) => {
  const { readFileSync } = await import('node:fs');
  const { createHash } = await import('node:crypto');
  const html = readFileSync(resolve('dist/client/downloads/weamaze-visionary.html'), 'utf8');
  const csp = /<meta http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1] ?? '';
  expect(csp).toContain("default-src 'none'");
  expect(csp).toContain("connect-src 'none'");
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!);
  expect(scripts).toHaveLength(1);
  expect(csp).toContain(`'sha256-${createHash('sha256').update(scripts[0]!).digest('base64')}'`);
  expect(html).toContain('<meta name="referrer" content="no-referrer" />');

  const violations: string[] = [];
  await page.exposeFunction('reportViolation', (v: string) => violations.push(v));
  await page.addInitScript(() => document.addEventListener('securitypolicyviolation', (e) => void (window as unknown as { reportViolation: (v: string) => void }).reportViolation(`${e.violatedDirective} ${e.blockedURI}`)));
  await page.goto(FILE);
  await page.waitForTimeout(800);
  expect(violations).toEqual([]);
  expect(await page.evaluate(() => fetch('https://example.com').then(() => 'loaded', () => 'blocked'))).toBe('blocked');
});

test('offline edition: Back to top is a plain link that works with scripts off', async ({ browser }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  await page.goto(FILE);
  const top = page.getByTestId('return-home');
  await expect(top).toHaveAttribute('href', '#top');
  await top.scrollIntoViewIfNeeded();
  await top.click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(50);
  await ctx.close();
});

test('opened by its web address, the offline edition still plays its films and shows its fonts', async ({ page, request }) => {
  // Its own policy governs it; the site's header policy would block everything embedded in it.
  const head = await request.head('/downloads/weamaze-visionary.html');
  expect(head.status()).toBe(200);
  expect(head.headers()['content-security-policy']).toBeUndefined();
  expect(head.headers()['x-frame-options']).toBe('DENY');
  expect((await request.head('/')).headers()['content-security-policy']).toContain("default-src 'self'");

  const problems: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text().slice(0, 120)); });
  await page.exposeFunction('reportViolation', (v: string) => problems.push(v));
  await page.addInitScript(() => document.addEventListener('securitypolicyviolation', (e) => void (window as unknown as { reportViolation: (v: string) => void }).reportViolation(`${e.violatedDirective} ${e.blockedURI.slice(0, 40)}`)));
  await page.goto('/downloads/weamaze-visionary.html', { waitUntil: 'load' });
  const film = page.locator('video').first();
  await film.evaluate((v: HTMLVideoElement) => { v.muted = true; return v.play(); });
  await page.waitForFunction(() => { const v = document.querySelector('video'); return Boolean(v && v.currentTime > 0.2 && !v.error); }, null, { timeout: 15_000 });
  expect(await page.evaluate(() => document.fonts.check('16px "Cormorant Garamond"'))).toBe(true);
  expect(problems).toEqual([]);
});

const desktop = { viewport: { width: 1280, height: 800 } };

test('offline edition: at its end the film leaves full screen and returns the visitor to its button', async ({ browser }) => {
  const ctx = await browser.newContext(desktop);
  const page = await ctx.newPage();
  await page.goto(FILE, { waitUntil: 'load' });
  const film = page.locator('video[data-sa-film]');
  const watch = page.getByRole('button', { name: /^Watch the film/ });
  for (const full of [true, false]) {
    await watch.click();
    await expect(film).toHaveAttribute('controls', '');
    if (full) {
      await film.evaluate((v) => v.requestFullscreen());
      await expect.poll(() => page.evaluate(() => document.fullscreenElement?.tagName)).toBe('VIDEO');
    }
    await expect.poll(() => film.evaluate((v) => { const t = (v as HTMLVideoElement).currentTime; return t > 0.1 && t < 60; })).toBe(true); // it has started from the beginning
    await film.evaluate((el) => { const v = el as HTMLVideoElement; v.currentTime = v.duration - 0.3; });
    await expect(watch, full ? 'full screen' : 'in the page').toBeFocused({ timeout: 10_000 });
    expect(await page.evaluate(() => document.fullscreenElement)).toBeNull();
    await expect(film).not.toHaveAttribute('controls');
  }
  await ctx.close();
});

test('offline edition, JavaScript off: the film has a frame of its own shape and is shown whole and still', async ({ browser }) => {
  for (const js of [false, true]) {
    const ctx = await browser.newContext({ ...PHONES.iphone, javaScriptEnabled: js });
    const page = await ctx.newPage();
    await page.goto(FILE, { waitUntil: 'load' });
    const film = page.locator('video[data-sa-film]');
    await expect(film).toHaveCSS('object-fit', js ? 'cover' : 'contain');
    if (!js) {
      await page.evaluate(() => window.scrollBy(0, 160));
      await page.waitForTimeout(300);
      const [box, frame] = [(await film.boundingBox())!, (await page.locator('[data-parallax-frame]').first().boundingBox())!];
      expect(Math.abs(box.y + box.height - frame.y - frame.height)).toBeLessThan(1);
      expect(frame.width / frame.height).toBeCloseTo(16 / 9, 1);
    }
    await ctx.close();
  }
});

for (const width of [390, 1280]) {
  test(`offline edition, ${width}px: the focus frame round every link of the menu is whole and in view`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width, height: 800 } });
    const page = await ctx.newPage();
    await page.goto(FILE, { waitUntil: 'load' });
    const menu = page.getByRole('navigation', { name: 'Sections' });
    await menu.getByRole('link').first().focus();
    await page.keyboard.press('Shift+Tab');
    for (let i = 0; i < (await menu.getByRole('link').count()); i++) {
      await page.keyboard.press('Tab');
      await page.waitForTimeout(150);
      // On a phone the menu's last 56 px fade out: the frame stays in the half that is still clear.
      const cut = await menu.evaluate((nav, faded) => {
        const link = document.activeElement!;
        const cs = getComputedStyle(link);
        const grow = parseFloat(cs.outlineOffset) + parseFloat(cs.outlineWidth);
        const a = link.getBoundingClientRect(); const n = nav.getBoundingClientRect();
        const last = !link.closest('li')!.nextElementSibling;
        return { link: link.textContent, style: cs.outlineStyle, top: a.top - grow < n.top, bottom: a.bottom + grow > n.bottom, left: a.left - grow < n.left - 0.5, right: a.right + grow > n.right - (faded && !last ? 28 : 0) + 0.5 };
      }, width < 576);
      expect(cut).toMatchObject({ style: 'solid', top: false, bottom: false, left: false, right: false });
    }
    await ctx.close();
  });
}

test('offline edition: text at 200% stays on a phone screen with everything open', async ({ browser }) => {
  const page = await browser.newPage();
  await page.goto(FILE, { waitUntil: 'load' });
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; for (const d of document.querySelectorAll('details')) d.open = true; });
  for (const width of [390, 360, 320]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${width}px`).toBeLessThanOrEqual(0);
  }
  await page.close();
});

test('offline edition: every service and article is a heading, in order, and Studio leads to the studio', async ({ browser }) => {
  const ctx = await browser.newContext(desktop);
  const page = await ctx.newPage();
  await page.goto(FILE, { waitUntil: 'load' });
  // Closed, as a visitor finds them.
  await expect(page.locator('#services').getByRole('heading', { level: 3 })).toHaveCount(8);
  await expect(page.locator('#insights').getByRole('heading', { level: 3 })).toHaveCount(await page.locator('#insights details').count());
  await page.locator('details').evaluateAll((all) => { for (const d of all) (d as HTMLDetailsElement).open = true; });
  const order = await new AxeBuilder({ page }).setLegacyMode().withRules(['heading-order']).analyze();
  expect(order.violations.flatMap((v) => v.nodes.map((n) => n.html.slice(0, 120)))).toEqual([]);

  await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Studio' }).click();
  const studio = page.locator('#studio');
  await expect(studio).toContainText('The studio');
  await expect(studio.getByRole('heading', { level: 2 })).toBeInViewport();
  // The request field has a limit here, and says so.
  await expect(page.getByLabel('Your request')).toHaveAttribute('maxlength', '4000');
  await expect(page.getByLabel('Your request')).toHaveAccessibleDescription(/Up to 4,000 characters\.$/);
  await ctx.close();
});

test('offline edition: on paper every chapter is printed, with scripts on or off', async ({ browser }) => {
  for (const js of [false, true]) {
    const ctx = await browser.newContext({ javaScriptEnabled: js, viewport: { width: 794, height: 1123 } });
    const page = await ctx.newPage();
    await page.goto(FILE, { waitUntil: 'load' });
    const chapters = page.locator('details');
    expect(await chapters.count()).toBeGreaterThan(10);
    /** For each chapter: is it open, and can what it holds be seen. */
    const state = () => chapters.evaluateAll((all) => all.map((d) => [(d as HTMLDetailsElement).open, [...d.children].filter((c) => c.tagName !== 'SUMMARY').every((c) => c.checkVisibility())]));
    const onScreen = await state();
    expect(onScreen.filter(([open, seen]) => !open && !seen).length, `scripts ${js}`).toBeGreaterThan(10); // closed on screen
    await page.emulateMedia({ media: 'print' });
    expect((await state()).filter(([, seen]) => !seen), `scripts ${js}`).toEqual([]);
    await page.emulateMedia({ media: 'screen' });
    await expect.poll(state, { message: `scripts ${js}` }).toEqual(onScreen); // they close again, at the pace they close on screen
    if (js) { // browsers that cannot print a closed chapter have it opened for the sheet, and closed again after it
      await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
      expect((await state()).filter(([open]) => !open)).toEqual([]);
      await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
      await expect.poll(state).toEqual(onScreen);
    }
    await ctx.close();
  }
});
