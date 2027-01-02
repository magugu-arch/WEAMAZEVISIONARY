import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/** Moving around the site: every link opens its page, on slow connections and after an update too. */
const follow = (page: Page, href: string) => page.locator(`main a[href="${href}"]`).first().evaluate((a: HTMLElement) => a.click());
const y = (page: Page) => page.evaluate(() => Math.round(window.scrollY));

test('every link on every page opens a real page, and every in-page link has its section', async ({ request }) => {
  test.setTimeout(120_000);
  const start = ['/', '/work', '/services', '/approach', '/studio', '/insights', '/contact', '/start-a-project', '/book-a-call', '/privacy', '/terms', '/cookies'];
  const queue = [...start];
  const visited = new Set<string>();
  const answered = new Map<string, number>();
  const problems: string[] = [];
  while (queue.length) {
    const path = queue.shift()!;
    if (visited.has(path)) continue;
    visited.add(path);
    const html = await (await request.get(path)).text();
    const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
    for (const [, raw] of html.matchAll(/<a\b[^>]*?\shref="([^"]*)"/g)) {
      const href = raw!.replaceAll('&amp;', '&');
      if (href.startsWith('#')) { if (!ids.has(decodeURIComponent(href.slice(1)))) problems.push(`${path}: ${href} has no section`); continue; }
      if (/^(https:|mailto:)/.test(href)) continue;
      if (!href.startsWith('/')) { problems.push(`${path}: "${href}" is not an address`); continue; }
      const target = href.split(/[?#]/)[0]!;
      if (!answered.has(target)) answered.set(target, (await request.head(target, { maxRedirects: 0 })).status());
      if (answered.get(target) !== 200) problems.push(`${path}: ${href} answers ${answered.get(target)}`);
      else if (!/\.\w+$/.test(target) && !visited.has(target)) queue.push(target);
    }
  }
  expect(problems).toEqual([]);
  expect(visited.size).toBeGreaterThan(25);
});

test('Back and Forward return to the place the visitor left; a new page opens at its top', async ({ page }) => {
  await page.goto('/work', { waitUntil: 'load' });
  // As in browsers that leave the position to the page.
  await page.evaluate(() => { window.history.scrollRestoration = 'manual'; });
  await page.evaluate(() => window.scrollTo(0, 1500));
  await page.waitForTimeout(150);
  await follow(page, '/work/my-backyard');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Backyard');
  await expect.poll(() => y(page)).toBe(0);
  await page.evaluate(() => { window.history.scrollRestoration = 'manual'; window.scrollTo(0, 700); });
  await page.waitForTimeout(150);
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Selected work');
  await expect.poll(() => y(page)).toBe(1500);
  await page.goForward();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Backyard');
  await expect.poll(() => y(page)).toBe(700);
});

test('Back returns to a place reached while the page was still getting ready', async ({ page }) => {
  // Scrolls as soon as the page has noted its opening place, and keeps the one scroll event from
  // the site, as when it comes before the site listens. On a busy machine that happens by itself.
  await page.addInitScript(() => {
    window.history.scrollRestoration = 'manual';
    const replace = window.history.replaceState;
    let scrolled = false;
    window.history.replaceState = function (state: { wvPlaces?: unknown } | null, ...rest: [string, (string | URL | null)?]) {
      replace.call(window.history, state, ...rest);
      if (scrolled || !state?.wvPlaces || window.location.pathname !== '/work') return;
      scrolled = true;
      window.addEventListener('scroll', (e) => e.stopImmediatePropagation(), { capture: true, once: true });
      window.scrollTo({ top: 1500, behavior: 'instant' });
    };
  });
  await page.goto('/work', { waitUntil: 'load' });
  await expect.poll(() => y(page)).toBe(1500);
  await page.waitForTimeout(300);
  await follow(page, '/work/my-backyard');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Backyard');
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Selected work');
  await expect.poll(() => y(page)).toBe(1500);
});

test('Back returns to the right place after a refresh too, on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/insights', { waitUntil: 'load' });
  await page.evaluate(() => window.scrollTo(0, 900));
  await page.waitForTimeout(150);
  await follow(page, '/insights/what-an-ai-creative-studio-does');
  await expect(page).toHaveURL(/what-an-ai-creative-studio-does$/);
  await page.reload({ waitUntil: 'load' });
  await page.goBack();
  await expect(page).toHaveURL(/\/insights$/);
  await expect.poll(() => y(page)).toBe(900);
  await page.waitForTimeout(400);
  expect(await y(page)).toBe(900);
});

test('a link to the page already open closes the menu and returns to the top', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/services', { waitUntil: 'load' });
  await page.evaluate(() => window.scrollTo(0, 1500));
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('dialog', { name: 'Menu' }).getByRole('link', { name: 'All services' }).click();
  await expect(page.locator('#mobile-menu[open]')).toHaveCount(0);
  await expect.poll(() => y(page)).toBe(0);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/services/ai-creative-studio', { waitUntil: 'load' });
  await page.evaluate(() => window.scrollTo(0, 1200));
  const services = page.getByRole('navigation', { name: 'Primary' }).getByRole('button', { name: 'Services' });
  await services.click();
  await page.getByRole('navigation', { name: 'Primary' }).locator('a[href="/services/ai-creative-studio"]').click();
  await expect(services).toHaveAttribute('aria-expanded', 'false');
  await expect.poll(() => y(page)).toBe(0);
  await page.goto('/', { waitUntil: 'load' });
  await page.evaluate(() => window.scrollTo(0, 2500));
  await page.locator('header').getByRole('link', { name: 'WeAmaze Visionary — home' }).click();
  await expect.poll(() => y(page)).toBe(0);
});

test('after a link in the phone menu, focus is on the new page’s heading, and Close returns it to the button', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/contact', { waitUntil: 'load' });
  const menu = page.getByRole('button', { name: 'Menu' });
  await menu.click();
  await page.getByRole('dialog', { name: 'Menu' }).getByRole('button', { name: 'Close' }).click();
  await expect(menu).toBeFocused();
  await menu.click();
  await page.getByRole('dialog', { name: 'Menu' }).getByRole('link', { name: 'Studio', exact: true }).click();
  await expect(page).toHaveURL(/\/studio$/);
  await expect(page.locator('#mobile-menu[open]')).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
});

test('the phone menu closes after a link from the home page, where the film was waiting to start', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/', { waitUntil: 'load' });
  // Pressed from inside the page. The browser numbers timers and idle tasks separately, each from
  // 1, and the home page once cancelled its idle task as if it were a timer: that stopped the
  // menu's own closing timer. The test must not use up a number itself, as a real tap does not.
  const press = (selector: string) => page.evaluate((s) => [...document.querySelectorAll<HTMLElement>(s)].find((el) => el.getClientRects().length)!.click(), selector);
  // Pressed again until it opens: a press before the site's code has started is lost.
  await expect(async () => {
    await press('header button[aria-controls="mobile-menu"]');
    await expect(page.locator('#mobile-menu[open]')).toHaveCount(1, { timeout: 500 });
  }).toPass({ timeout: 15_000 });
  // The new page's code is fetched first (reaching the link does that, as a finger does), so that
  // the home page leaves while the menu is still closing. That is when the fault showed.
  const code = page.waitForResponse(/\/assets\/StudioPage-[^/]+\.js$/);
  await page.evaluate(() => document.querySelector<HTMLElement>('#mobile-menu a[href="/studio"]')!.focus());
  await code;
  await press('#mobile-menu a[href="/studio"]');
  await expect(page).toHaveURL(/\/studio$/);
  await expect(page.locator('section[aria-labelledby="hero-title"]')).toHaveCount(0); // the home page has gone
  await expect(page.locator('#mobile-menu[open]')).toHaveCount(0);
  // And the page under it answers: the first link in it can be pressed.
  await page.locator('main a[href]:visible').first().click({ trial: true });
});

test('a filtered Work address opens filtered, without errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/work?service=ai-creative-studio', { waitUntil: 'load' });
  await expect(page.locator('main button[aria-pressed="true"]').first()).not.toHaveText('All');
  await expect(page.getByRole('button', { name: 'Clear filters' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('the work filters keep the visitor where they are', async ({ page }) => {
  await page.goto('/work', { waitUntil: 'load' });
  const chip = page.getByRole('group', { name: /Filter/ }).getByRole('button').nth(1);
  await chip.scrollIntoViewIfNeeded();
  const before = (await chip.boundingBox())!.y;
  await chip.click();
  await expect(page).toHaveURL(/\/work\?/);
  await page.waitForTimeout(500);
  expect(Math.abs((await chip.boundingBox())!.y - before)).toBeLessThan(40);
});

test('image viewer: the arrow keys work after the last image, and the page behind stays put', async ({ page }) => {
  await page.goto('/work/my-backyard', { waitUntil: 'load' });
  await page.getByRole('button', { name: /^Open image 1 of ([2-9]|\d\d)/ }).first().click();
  const dialog = page.locator('dialog[open]');
  const place = await y(page);
  const next = dialog.getByRole('button', { name: 'Next' });
  while ((await next.getAttribute('aria-disabled')) !== 'true') await next.click();
  const last = (await dialog.getByText(/^Image \d+ of/).textContent())!;
  await next.press('ArrowLeft');
  await expect(dialog.getByText(/^Image \d+ of/)).not.toHaveText(last);
  await page.mouse.wheel(0, 1500);
  await page.waitForTimeout(300);
  expect(await y(page)).toBe(place);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(await y(page)).toBe(place);
});

test('on a slow connection the page stays until the next is ready, and focus goes to its heading', async ({ page }) => {
  await page.goto('/work', { waitUntil: 'load' });
  await page.route(/\/assets\/.*\.js$/, async (route) => { await new Promise((r) => setTimeout(r, 500)); await route.continue(); });
  await page.evaluate(() => {
    const w = window as unknown as { gaps: number };
    w.gaps = 0;
    const watch = () => { if (!document.querySelector('main h1')) w.gaps += 1; requestAnimationFrame(watch); };
    watch();
  });
  await follow(page, '/work/my-backyard');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Backyard');
  expect(await page.evaluate(() => (window as unknown as { gaps: number }).gaps)).toBe(0);
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
});

test('after an update removes the old code, a link still opens its page', async ({ page }) => {
  await page.goto('/work', { waitUntil: 'load' });
  let missing = 0;
  await page.route(/\/assets\/CaseStudyPage-.*\.js$/, (route) => (missing++ === 0 ? route.fulfill({ status: 404, contentType: 'text/html', body: 'gone' }) : route.continue()));
  await follow(page, '/work/my-backyard');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Backyard');
  await expect(page).toHaveURL(/\/work\/my-backyard$/);
  expect(missing).toBeGreaterThan(1);
});

test('if the code never arrives the site says so once, without reloading for ever', async ({ page }) => {
  await page.goto('/work', { waitUntil: 'load' });
  let loads = 0;
  page.on('request', (r) => { if (r.isNavigationRequest()) loads += 1; });
  await page.route(/\/assets\/CaseStudyPage-.*\.js$/, (route) => route.abort());
  await follow(page, '/work/my-backyard');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/could not load/);
  await page.waitForTimeout(800);
  expect(loads).toBe(1);
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
});

test('with no connection the visitor gets the site’s own message, not the browser’s error page', async ({ page, context }) => {
  await page.goto('/work', { waitUntil: 'load' });
  await context.setOffline(true);
  await follow(page, '/work/my-backyard');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/could not load/);
});

test('a link within an article moves to its section and leaves the keyboard there', async ({ page }) => {
  await page.goto('/insights/what-an-ai-creative-studio-does', { waitUntil: 'load' });
  const link = page.locator('a[href="#questions"]:visible').first();
  await link.click();
  const box = await page.locator('#questions').boundingBox();
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.y).toBeLessThan(400);
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('H1');
});

for (const [typed, opened] of [['/index.html', '/'], ['/work/index.html?utm=1', '/work?utm=1'], ['/WORK', '/work'], ['/Work/My-Backyard', '/work/my-backyard']] as const) {
  test(`${typed} opens ${opened}, without errors`, async ({ page, baseURL }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${new URL(baseURL!).origin}${typed}`);
    await expect(page).toHaveURL(`${new URL(baseURL!).origin}${opened}`);
    await expect(page.getByRole('heading', { level: 1 })).not.toHaveText(/does not exist/);
    expect(errors).toEqual([]);
    await expect(page).not.toHaveTitle(/not found/i);
  });
}

test('offline edition: the email it opens keeps its spaces, plus signs and line breaks', async ({ page }) => {
  await page.goto(pathToFileURL(resolve('dist/client/downloads/weamaze-visionary.html')).href, { waitUntil: 'load' });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Page.enable');
  const opened = new Promise<string>((done) => cdp.on('Page.frameRequestedNavigation', (e) => done(e.url)));
  await page.locator('#sa-subject').fill('Brand film for launch');
  await page.locator('#sa-body').fill('We want a film.\nBudget is 1 + 1');
  await page.getByRole('button', { name: 'Open in your email app' }).click();
  expect(await opened).toBe('mailto:weamazevisionary@gmail.com?subject=Brand%20film%20for%20launch&body=We%20want%20a%20film.%0D%0ABudget%20is%201%20%2B%201');
});

test.describe('Back opens the place that was left', () => {
  // As in a browser that leaves the position to the page.
  test.beforeEach(async ({ page }) => { await page.addInitScript(() => { window.history.scrollRestoration = 'manual'; }); });
  const leaveAt = async (page: Page, place: number) => {
    await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), place);
    await page.waitForTimeout(150);
    return y(page);
  };

  for (const [name, viewport] of [['phone', { width: 390, height: 844 }], ['desktop', { width: 1440, height: 900 }]] as const) {
    test(`even when that page has to be fetched again, far down it (${name})`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto('/work', { waitUntil: 'load' });
      const place = await leaveAt(page, 1700);
      await follow(page, '/work/my-backyard');
      await expect(page.getByRole('heading', { level: 1 })).toContainText('Backyard');
      await page.reload({ waitUntil: 'load' });
      await page.route(/\/assets\/.*\.js$/, async (route) => { await new Promise((r) => setTimeout(r, 700)); await route.continue(); });
      await page.goBack();
      await expect(page.getByRole('heading', { level: 1, name: 'Selected work' })).toBeFocused();
      await expect.poll(() => y(page)).toBe(place);
    });
  }

  test('in an article, after using its contents list', async ({ page }) => {
    await page.goto('/insights/what-an-ai-creative-studio-does', { waitUntil: 'load' });
    await page.locator('a[href="#questions"]:visible').first().click();
    // However slow the machine: the section has to be at the top before the place is taken.
    await expect.poll(() => page.locator('#questions').evaluate((el) => Math.round(el.getBoundingClientRect().top))).toBeLessThan(200);
    const place = await leaveAt(page, (await y(page)) + 200);
    // Pressed where it is. A real click would first scroll down to the footer, and a visitor who
    // scrolls there is rightly brought back there.
    await page.locator('footer a[href="/cookies"]').first().evaluate((a: HTMLElement) => a.click());
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
    await page.goBack();
    await expect(page).toHaveURL(/#questions$/);
    await expect.poll(() => y(page)).toBe(place);
  });

  test('in a filtered list, without having scrolled since', async ({ page }) => {
    await page.goto('/work', { waitUntil: 'load' });
    await page.getByRole('group', { name: /Filter/ }).scrollIntoViewIfNeeded();
    const place = await leaveAt(page, 700);
    await page.getByRole('group', { name: /Filter/ }).getByRole('button').nth(1).click();
    await expect(page).toHaveURL(/\/work\?/);
    await expect(page.locator('main ul article').first()).not.toContainText('Paul Mnisi'); // filtered out: only cards still on screen can be chosen
    await page.locator('main ul a[href^="/work/"]').first().evaluate((a: HTMLElement) => a.click());
    await expect(page).toHaveURL(/\/work\/[a-z]/);
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
    await page.goBack();
    await expect.poll(() => y(page)).toBe(place);
  });

  test('on Book a call, below the form that waits for the scheduling check', async ({ page }) => {
    await page.route('**/api/booking/config', async (r) => { await new Promise((done) => setTimeout(done, 300)); await r.fulfill({ json: { mode: 'unavailable', provider: 'none', meetingTypes: [] } }); });
    await page.goto('/book-a-call', { waitUntil: 'load' });
    await expect(page.getByRole('form', { name: 'Call request' })).toBeVisible();
    const place = await leaveAt(page, 1200);
    await page.locator('footer a[href="/studio"]').first().evaluate((el: HTMLElement) => el.click());
    await expect(page).toHaveURL(/\/studio$/);
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
    await page.goBack();
    await expect(page).toHaveURL(/\/book-a-call$/);
    await page.waitForTimeout(500);
    expect(await y(page)).toBe(place);
  });
});

test('Back to an article section opens the place that was left, in a browser that restores positions itself', async ({ page }) => {
  // No scrollRestoration = 'manual' here: this is every visitor's browser as it comes.
  await page.goto('/insights/what-an-ai-creative-studio-does', { waitUntil: 'load' });
  expect(await page.evaluate(() => window.history.scrollRestoration)).toBe('auto');
  await page.locator('a[href="#questions"]:visible').first().click();
  await expect.poll(() => page.locator('#questions').evaluate((el) => Math.round(el.getBoundingClientRect().top))).toBeLessThan(200);
  const section = await y(page);
  await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), section + 450);
  await page.waitForTimeout(150);
  const place = await y(page);
  expect(place).toBeGreaterThan(section + 300);
  await page.locator('footer a[href="/cookies"]').first().evaluate((a: HTMLElement) => a.click());
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  await page.goBack();
  await expect(page).toHaveURL(/#questions$/);
  await expect.poll(() => y(page)).toBe(place);
  await page.waitForTimeout(400); // the browser's own jump to the section has had its turn
  expect(await y(page)).toBe(place);
  // And the visitor is not held there: the page scrolls on as usual.
  await page.mouse.wheel(0, 300);
  await expect.poll(() => y(page)).toBeGreaterThan(place + 200);
});

test('a page that cannot load says so to everyone: its message takes the focus and the tab\'s title', async ({ page, context }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/privacy', { waitUntil: 'load' });
  await expect(page).toHaveTitle(/^Privacy/);
  await context.setOffline(true);
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Studio' }).focus();
  await page.keyboard.press('Enter');
  const message = page.getByRole('heading', { level: 1, name: 'This page could not load. Your connection may have dropped.' });
  await expect(message).toBeFocused({ timeout: 20_000 });
  await expect(page).toHaveTitle('This page could not load | WeAmaze Visionary');
  await page.waitForTimeout(500); // nothing that arrives late takes the title back
  await expect(page).toHaveTitle('This page could not load | WeAmaze Visionary');
  // Back, the connection still down: the page that did load is under its own title again.
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1, name: 'Privacy notice' })).toBeVisible();
  await expect(page).toHaveTitle(/^Privacy/);
  await context.setOffline(false);
  await page.waitForTimeout(500);
  await expect(page).toHaveTitle(/^Privacy/);
});

test('the message for a page that could not load keeps the title when the page\'s name arrives late', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  // The part of the site that names pages is slow to arrive: it is held back until the message is up.
  let release = () => {};
  const held = new Promise<void>((done) => { release = done; });
  let asked = 0;
  await page.route(/\/assets\/seo-[^/]+\.js$/, async (route) => { asked++; await held; await route.continue(); });
  await page.goto('/privacy', { waitUntil: 'load' });
  // The Studio page's own code is lost on the way, and the address does not answer either.
  await page.route(/\/assets\/StudioPage-[^/]+\.js$/, (route) => route.abort());
  await page.route('**/studio', (route) => (route.request().method() === 'HEAD' ? route.abort() : route.continue()));
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Studio' }).click();
  const message = page.getByRole('heading', { level: 1, name: 'This page could not load. Your connection may have dropped.' });
  await expect(message).toBeFocused({ timeout: 20_000 });
  await expect(page).toHaveTitle('This page could not load | WeAmaze Visionary');
  expect(asked).toBeGreaterThan(0); // the name of the Studio page was asked for, and is still on its way
  const arrived = page.waitForResponse(/\/assets\/seo-[^/]+\.js$/);
  release();
  await arrived;
  await page.waitForTimeout(500);
  await expect(page).toHaveTitle('This page could not load | WeAmaze Visionary');
  await expect(message).toBeFocused();
});

test('Enter on the Services link of the page already open leaves the keyboard on the Services button', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const services = page.getByRole('navigation', { name: 'Primary' }).getByRole('button', { name: 'Services' });
  for (const [path, href] of [['/services/ai-creative-studio', '/services/ai-creative-studio'], ['/services', '/services']] as const) {
    await page.goto(path, { waitUntil: 'load' });
    await expect(async () => { // until the page's script answers
      await services.focus();
      await page.keyboard.press('Enter');
      await expect(services).toHaveAttribute('aria-expanded', 'true', { timeout: 500 });
    }).toPass();
    const link = page.getByRole('navigation', { name: 'Primary' }).locator(`a[href="${href}"]`).last();
    await link.focus();
    await page.keyboard.press('Enter');
    await expect(services).toHaveAttribute('aria-expanded', 'false');
    await expect(services).toBeFocused(); // not lost to the page behind
    expect(new URL(page.url()).pathname).toBe(path);
  }
  // A link to another page: the new page's heading takes the focus, as before.
  await services.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('navigation', { name: 'Primary' }).locator('a[href="/services/brand-strategy-creative-direction"]').focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/services\/brand-strategy-creative-direction$/);
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
});

test('a page whose code is missing never disturbs the page a visitor has gone on to', async ({ page }) => {
  await page.goto('/work', { waitUntil: 'load' });
  await page.route(/\/assets\/CaseStudyPage-.*\.js$/, (route) => route.fulfill({ status: 404, contentType: 'text/html', body: 'gone' }));
  await page.route('**/work/my-backyard', async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.continue(); });
  await follow(page, '/work/my-backyard');
  await page.waitForTimeout(300);
  await page.locator('header a[href="/contact"], footer a[href="/contact"]').locator('visible=true').first().click();
  await page.getByLabel('Your name').fill('Still Here');
  let reloads = 0;
  page.on('request', (r) => { if (r.isNavigationRequest()) reloads += 1; });
  await page.waitForTimeout(1800);
  expect(reloads).toBe(0);
  await expect(page.getByLabel('Your name')).toHaveValue('Still Here');
});

test('if the server does not answer at all, the site says so instead of staying empty', async ({ page }) => {
  await page.goto('/work', { waitUntil: 'load' });
  await page.route(/\/assets\/CaseStudyPage-.*\.js$/, (route) => route.abort());
  await page.route('**/work/my-backyard', () => { /* never answered */ });
  await follow(page, '/work/my-backyard');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/could not load/, { timeout: 8000 });
});

test('“Skip to content” moves past the menu and adds nothing to the history', async ({ page }) => {
  await page.goto('/contact', { waitUntil: 'load' });
  const steps = await page.evaluate(() => window.history.length);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();
  await expect(page).toHaveURL(/\/contact$/);
  expect(await page.evaluate(() => window.history.length)).toBe(steps);
});

test('in a low window every service in the menu can be reached; in an ordinary one the menu does not scroll', async ({ page }) => {
  await page.setViewportSize({ width: 1093, height: 500 });
  await page.goto('/studio', { waitUntil: 'load' });
  const button = page.locator('header').getByRole('button', { name: 'Services' });
  await button.click();
  const panel = page.locator(`[id="${await button.getAttribute('aria-controls')}"]`);
  const last = panel.getByRole('link', { name: /Digital Innovation/ });
  await last.focus();
  await expect.poll(() => last.evaluate((e) => e.getBoundingClientRect().bottom)).toBeLessThanOrEqual(500);
  await panel.evaluate((e) => { e.scrollTop = 0; });
  await panel.hover();
  await page.mouse.wheel(0, 400);
  await expect.poll(() => last.evaluate((e) => e.getBoundingClientRect().bottom)).toBeLessThanOrEqual(500);

  await page.setViewportSize({ width: 1440, height: 900 });
  expect(await panel.evaluate((e) => e.scrollHeight - e.clientHeight)).toBe(0);
});
