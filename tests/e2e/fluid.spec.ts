import { expect, test } from '@playwright/test';
import type { CDPSession, Page } from '@playwright/test';

/** Fluid-interface and platform features (gestures, sharing, offline download, preview metadata). */

async function touchDrag(page: Page, cdp: CDPSession, from: { x: number; y: number }, to: { x: number; y: number }, steps = 8, stepMs = 0, holdMs = 0) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y }] });
  for (let i = 1; i <= steps; i++) {
    const x = from.x + ((to.x - from.x) * i) / steps;
    const y = from.y + ((to.y - from.y) * i) / steps;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
    if (stepMs) await page.waitForTimeout(stepMs);
  }
  if (holdMs) await page.waitForTimeout(holdMs);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
const settle = (page: Page) => page.waitForTimeout(900);

test('gallery: a sideways swipe moves one image and a downward swipe dismisses', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/work/digitfms-nothing-moves-unseen');
  await page.getByRole('button', { name: /Open image 1 of 6/ }).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByText('Image 1 of 6')).toBeVisible();
  const box = (await page.getByTestId('gallery-viewport').boundingBox())!;
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  // Drag left past the midpoint → next image, even with no release velocity (one image per gesture).
  await page.mouse.move(cx + box.width * 0.35, cy);
  await page.mouse.down();
  await page.mouse.move(cx - box.width * 0.3, cy, { steps: 6 });
  await page.mouse.up();
  await expect(dlg.getByText('Image 2 of 6')).toBeVisible();
  // Small, slow drag springs back without changing image.
  await settle(page);
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx - 30, cy, { steps: 10 });
  await page.waitForTimeout(150);
  await page.mouse.up();
  await settle(page);
  await expect(dlg.getByText('Image 2 of 6')).toBeVisible();
  // Rubber-band at the first image: dragging right from image 1 stays on image 1.
  await page.keyboard.press('ArrowLeft');
  await expect(dlg.getByText('Image 1 of 6')).toBeVisible();
  await settle(page);
  await page.mouse.move(cx - 100, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 300, cy, { steps: 6 });
  await page.mouse.up();
  await settle(page);
  await expect(dlg.getByText('Image 1 of 6')).toBeVisible();
  // Swipe down past 35% of the height to close; focus returns to the thumbnail.
  await page.mouse.move(cx, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(cx, box.y + box.height * 0.8, { steps: 6 });
  await page.mouse.up();
  await expect(dlg).toBeHidden({ timeout: 3000 });
  await expect(page.getByRole('button', { name: /Open image 1 of 6/ })).toBeFocused();
});

test('mobile drawer: swipe right with touch to dismiss; a short swipe springs back', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Menu' }).click();
  const dlg = page.getByRole('dialog', { name: 'Menu' });
  await expect(dlg).toBeVisible();
  await settle(page);
  // Slow drag, then the finger rests before lifting: no momentum, so it springs home.
  await touchDrag(page, cdp, { x: 120, y: 420 }, { x: 170, y: 422 }, 10, 30, 150);
  await settle(page);
  await expect(dlg).toBeVisible();
  // Quick flick to the right: momentum carries it past 40% of the width, so it dismisses.
  await touchDrag(page, cdp, { x: 80, y: 420 }, { x: 220, y: 425 }, 5);
  await expect(dlg).toBeHidden({ timeout: 3000 });
  await expect(page.getByRole('button', { name: 'Menu' })).toBeFocused();
  await ctx.close();
});

test('share controls: WhatsApp universal link and copy-link confirmation', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ permissions: ['clipboard-write'] });
  const page = await ctx.newPage();
  // The site's Permissions-Policy forbids reading the clipboard (clipboard-read=()), so record
  // what the page writes instead of reading it back.
  await page.addInitScript(() => {
    const write = navigator.clipboard.writeText.bind(navigator.clipboard);
    navigator.clipboard.writeText = (text: string) => { (window as unknown as { copied: string }).copied = text; return write(text); };
  });
  await page.goto(`${baseURL}/insights/human-led-ai-how-we-direct-review-and-stay-accountable`);
  const wa = page.getByRole('link', { name: /WhatsApp/ });
  const href = (await wa.getAttribute('href'))!;
  expect(href).toMatch(/^https:\/\/wa\.me\/\?text=/);
  expect(decodeURIComponent(href)).toContain('/insights/human-led-ai-how-we-direct-review-and-stay-accountable');
  await page.getByRole('button', { name: 'Copy link' }).click();
  await expect(page.getByRole('button', { name: 'Link copied' })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { copied: string }).copied)).toContain('/insights/human-led-ai');
  expect(await page.evaluate(() => navigator.clipboard.readText().then(() => 'read', () => 'refused'))).toBe('refused');
  await ctx.close();
});

test('offline edition is downloadable from every page footer', async ({ page, request }) => {
  await page.goto('/');
  const link = page.getByRole('link', { name: 'Offline edition (HTML)' });
  await expect(link).toHaveAttribute('download', '');
  const res = await request.get('/downloads/weamaze-visionary.html');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toContain('text/html');
  expect((await res.body()).length).toBeGreaterThan(1_000_000);
});

test('link previews (WhatsApp, iMessage, Android) get complete Open Graph image metadata', async ({ request }) => {
  for (const path of ['/', '/services/apps-digital-products', '/work/digitfms-nothing-moves-unseen']) {
    const html = await (await request.get(path)).text();
    for (const prop of ['og:title', 'og:description', 'og:image', 'og:image:width', 'og:image:height', 'og:image:alt']) {
      expect(html, `${path} ${prop}`).toContain(`property="${prop}"`);
    }
    expect(html).toContain('name="twitter:image:alt"');
  }
  const film = await (await request.get('/work/digitfms-nothing-moves-unseen')).text();
  expect(film).toContain('"@type":"VideoObject"');
  expect(film).toContain('kind="descriptions"');
  const home = await (await request.get('/')).text();
  expect(home).toContain('"@type":"VideoObject"');
  expect(home).toContain('"duration":"PT1M45S"');
  expect(home).toContain('kind="captions"');
});

test('a board is never smaller full screen than in the page, can be enlarged with two fingers, and says what happens', async ({ browser }) => {
  const path = '/work/digitfms-nothing-moves-unseen';
  const drawn = (el: Element) => { // the picture itself, without the empty space around it
    const i = el as HTMLImageElement; const b = i.getBoundingClientRect();
    return Math.min(b.width, (b.height * i.naturalWidth) / i.naturalHeight);
  };
  for (const [width, height] of [[1440, 900], [1920, 1080], [1366, 633], [1280, 585], [812, 340], [375, 812]] as const) {
    const phone = width < 900;
    const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: phone, isMobile: phone });
    const page = await ctx.newPage();
    await page.goto(path, { waitUntil: 'load' });
    const board = page.getByRole('button', { name: /^Open image 1 of 1/ }).first();
    await board.scrollIntoViewIfNeeded();
    await expect(page.locator('figure').filter({ has: board })).toContainText('storyboard. Select to open it full screen.');
    // The board in the page has arrived: measured before that, it has no shape to compare with.
    await expect.poll(() => board.locator('img').evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
    const inPage = await board.locator('img').evaluate(drawn);
    await board.click();
    const viewer = page.getByRole('dialog');
    await expect(viewer).not.toContainText(/select to|swipe|next/i);
    const img = viewer.locator('img');
    await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
    expect(await img.evaluate(drawn), `${width}×${height}`).toBeGreaterThan(inPage);
    const low = height < 700; // too low for all of the board: it scrolls to its last line, by wheel, finger or keyboard
    const sheet = viewer.locator('figure');
    expect(await sheet.evaluate((f) => f.scrollHeight > f.clientHeight + 1), `${width}×${height} scrolls`).toBe(low);
    if (low) {
      await sheet.focus();
      await page.keyboard.press('End');
      await expect.poll(() => img.evaluate((i) => Math.round(i.getBoundingClientRect().bottom - i.closest('figure')!.getBoundingClientRect().bottom))).toBeLessThanOrEqual(1);
      await sheet.evaluate((f) => { f.scrollTop = 0; });
      if (phone) {
        const cdp = await ctx.newCDPSession(page);
        for (const [type, y] of [['touchStart', 300], ...Array.from({ length: 10 }, (_, i) => ['touchMove', 290 - i * 10]), ['touchEnd', 0]] as [('touchStart' | 'touchMove' | 'touchEnd'), number][]) await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: 400, y }] });
      } else {
        await img.hover();
        await page.mouse.wheel(0, 300);
      }
      await expect.poll(() => sheet.evaluate((f) => f.scrollTop)).toBeGreaterThan(50);
      await expect(viewer).toBeVisible();
    } else if (!phone) {
      expect(await sheet.evaluate((f) => { const [b, s] = [f.querySelector('img')!.getBoundingClientRect(), f.getBoundingClientRect()]; return Math.round(Math.abs((b.top - s.top) - (s.bottom - b.bottom))); })).toBeLessThanOrEqual(1); // centred
    }
    if (width < 600) {
      // Two fingers spread on the board, then one finger moves around it: the board neither slides away nor closes.
      const cdp = await ctx.newCDPSession(page);
      const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...points: number[][]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x: x!, y: y!, id })) });
      await touch('touchStart', [180, 400], [200, 400]);
      for (let i = 1; i <= 10; i++) await touch('touchMove', [180 - i * 8, 400], [200 + i * 8, 400]);
      await touch('touchEnd');
      await expect.poll(() => page.evaluate(() => visualViewport!.scale)).toBeGreaterThan(1.5);
      await expect(page.getByTestId('gallery-viewport')).toHaveCSS('touch-action', 'auto');
      const from = await page.evaluate(() => visualViewport!.offsetLeft);
      await touch('touchStart', [250, 400]);
      for (let i = 1; i <= 10; i++) await touch('touchMove', [250 - i * 12, 400]);
      await touch('touchEnd');
      await expect.poll(() => page.evaluate(() => visualViewport!.offsetLeft)).toBeGreaterThan(from);
      await expect(viewer).toBeVisible();
      expect(await img.evaluate((i) => i.closest('.will-change-transform')!.getBoundingClientRect().left)).toBeCloseTo(0, 0);
    }
    await ctx.close();
  }
});

test('a board on its own is swiped away with a finger, like the pictures of a gallery', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto('/work/digitfms-nothing-moves-unseen');
  await page.getByRole('button', { name: /^Open image 1 of 1/ }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await page.waitForTimeout(500);
  await touchDrag(page, await ctx.newCDPSession(page), { x: 200, y: 380 }, { x: 204, y: 700 }, 8);
  await expect(dialog).toBeHidden();
  await ctx.close();
});

test('a tap while an image is still sliding never leaves it between two places', async ({ page }) => {
  await page.goto('/work/digitfms-nothing-moves-unseen', { waitUntil: 'load' });
  await page.getByRole('button', { name: /^Open image 1 of ([2-9]|\d\d)/ }).first().click();
  const viewer = page.getByRole('dialog');
  const box = (await page.getByTestId('gallery-viewport').boundingBox())!;
  await viewer.getByRole('button', { name: 'Next' }).click();
  await page.waitForTimeout(60);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const track = page.getByTestId('gallery-viewport').locator('> div');
  await expect.poll(() => track.evaluate((t) => Math.round(new DOMMatrix(getComputedStyle(t).transform).m41) + t.clientWidth)).toBe(0);
});

test('the picture in the viewer can be swiped with a mouse too: sideways to the next, down to close', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/work/digitfms-nothing-moves-unseen', { waitUntil: 'load' });
  // Past halfway, so it counts by distance: on a busy machine these moves are too slow to be a flick.
  const drag = async (dx: number, dy: number) => {
    const box = (await page.getByTestId('gallery-viewport').boundingBox())!;
    const [x, y] = [box.x + box.width * 0.6, box.y + box.height * 0.4];
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(x + dx * i, y + dy * i);
    await page.mouse.up();
  };
  const viewer = page.getByRole('dialog');
  await page.getByRole('button', { name: /^Open image 1 of ([2-9]|\d\d)/ }).first().click();
  await drag(-90, 0);
  await expect(viewer.getByText(/^Image 2 of/)).toBeVisible();
  await page.waitForTimeout(600);
  await drag(0, 40);
  await expect(viewer).toBeHidden();
  await page.getByRole('button', { name: /^Open image 1 of 1/ }).first().click();
  await drag(0, 40);
  await expect(viewer).toBeHidden();
});

test('in a very low window the viewer still shows the picture, and its caption is scrolled to', async ({ page }) => {
  // 320 by 256 is a 1280 by 1024 screen with the page enlarged four times.
  await page.setViewportSize({ width: 320, height: 256 });
  await page.goto('/work/paul-mnisi-the-culture-connector', { waitUntil: 'load' });
  await page.getByRole('button', { name: /^Open image 1 of 6/ }).evaluate((b: HTMLElement) => b.click());
  const viewer = page.getByRole('dialog');
  const room = (await page.getByTestId('gallery-viewport').boundingBox())!;
  for (let i = 1; i <= 6; i++) {
    await expect(viewer.getByText(`Image ${i} of 6`)).toBeVisible();
    const shown = viewer.locator('figure:not([inert])');
    const picture = (await shown.locator('img').boundingBox())!;
    expect(picture.height, `picture ${i}`).toBeGreaterThanOrEqual(room.height - 1);
    expect(picture.height, `picture ${i}`).toBeGreaterThan(100);
    // The caption is below the picture, inside a part that scrolls and can take the keyboard's focus.
    await expect(shown).toHaveAttribute('tabindex', '0');
    expect(await shown.evaluate((f) => f.scrollHeight > f.clientHeight && getComputedStyle(f).overflowY === 'auto')).toBe(true);
    if (i < 6) await page.keyboard.press('ArrowRight');
  }
});

test('in a very low window the arrow keys go on working from the picture that has the focus', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 256 });
  await page.goto('/work/paul-mnisi-the-culture-connector', { waitUntil: 'load' });
  await page.getByRole('button', { name: /^Open image 1 of 6/ }).evaluate((b: HTMLElement) => b.click());
  const viewer = page.getByRole('dialog');
  const shown = viewer.locator('figure:not([inert])');
  await expect(viewer.getByText('Image 1 of 6')).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(viewer.getByRole('button', { name: 'Close' })).toBeFocused();
  await page.keyboard.press('Tab'); // to the picture, which is scrolled with the keys
  await expect(shown).toBeFocused();
  for (const n of [2, 3, 4]) {
    await page.keyboard.press('ArrowRight');
    await expect(viewer.getByText(`Image ${n} of 6`)).toBeVisible();
    // The picture that had the focus has left the view. The focus went along to the one now shown.
    await expect(shown).toBeFocused();
    await expect(shown.locator('img')).toHaveAttribute('src', /.+/);
  }
  await page.keyboard.press('ArrowLeft');
  await expect(viewer.getByText('Image 3 of 6')).toBeVisible();
  await expect(shown).toBeFocused();
  // The window is made large again: nothing scrolls now, and the keys stay with the viewer.
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(shown).not.toHaveAttribute('tabindex');
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('DIALOG');
  await page.keyboard.press('ArrowRight');
  await expect(viewer.getByText('Image 4 of 6')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /^Open image 1 of 6/ })).toBeFocused();
});

test('the viewer promises swipes only where a touch swipes: not where it moves the picture', async ({ page }) => {
  const hint = page.getByRole('dialog').getByText(/Swipe or use the arrow keys/);
  for (const [height, swipes] of [[800, true], [280, false]] as const) {
    await page.setViewportSize({ width: 640, height });
    await page.goto('/work/paul-mnisi-the-culture-connector', { waitUntil: 'load' });
    await page.getByRole('button', { name: /^Open image 1 of 6/ }).evaluate((b: HTMLElement) => b.click());
    const shown = page.getByRole('dialog').locator('figure:not([inert])');
    await expect(page.getByRole('dialog').getByText('Image 1 of 6')).toBeVisible();
    if (swipes) { await expect(shown).not.toHaveAttribute('tabindex'); await expect(hint).toBeVisible(); }
    else { await expect(shown).toHaveAttribute('tabindex', '0'); await expect(hint).toHaveCount(0); }
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Next' })).toBeVisible();
  }
});

test('at ordinary sizes the viewer is as it was: the whole caption under the picture, nothing to scroll', async ({ page }) => {
  for (const [width, height] of [[1280, 800], [390, 844], [844, 390], [568, 320]] as const) {
    await page.setViewportSize({ width, height });
    await page.goto('/work/paul-mnisi-the-culture-connector', { waitUntil: 'load' });
    await page.getByRole('button', { name: /^Open image 1 of 6/ }).evaluate((b: HTMLElement) => b.click());
    const shown = page.getByRole('dialog').locator('figure:not([inert])');
    await expect(shown).toBeVisible();
    const size = `${width}x${height}`;
    expect(await shown.evaluate((f) => [f.scrollHeight - f.clientHeight, f.getAttribute('tabindex'), getComputedStyle(f).overflowY]), size).toEqual([0, null, 'hidden']);
    const room = (await page.getByTestId('gallery-viewport').boundingBox())!;
    const caption = (await shown.locator('figcaption').boundingBox())!;
    expect(caption.y + caption.height, size).toBeLessThanOrEqual(room.y + room.height + 0.5);
    await expect(page.getByTestId('gallery-viewport'), size).toHaveCSS('touch-action', 'pinch-zoom');
  }
});

test('the focus ring can be seen in a viewer opened from a light part of the page', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/work/digitfms-nothing-moves-unseen', { waitUntil: 'load' });
  const opener = page.getByRole('button', { name: /^Open image 1 of 1/ }).first();
  expect(await opener.evaluate((b) => b.closest('[data-surface]')?.getAttribute('data-surface'))).toBe('light');
  await opener.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  const close = page.getByRole('dialog').getByRole('button', { name: 'Close' });
  await expect(close).toBeFocused();
  // Gold on the viewer's Onyx ground; it was Onyx on Onyx.
  await expect(close).toHaveCSS('outline-color', 'rgb(198, 161, 106)');
  await expect(close).toHaveCSS('outline-style', 'solid');
});
