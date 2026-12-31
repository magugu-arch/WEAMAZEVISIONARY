import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

/** Film case studies: the film first, then the strategy, then the storyboard with its script and shots as text. */
const CASES: { slug: string; key: string; h1: string; firstLine: string; board: RegExp; label?: string }[] = [
  { slug: 'digitfms-nothing-moves-unseen', key: 'digitfms', h1: 'DigitFMS: Nothing moves unseen', firstLine: 'Every business', board: /30-second TVC storyboard/ },
  { slug: 'miss-rhee-beauty-the-space-of-restoration', key: 'mrb', h1: 'Miss Rhee Beauty: The Space of Restoration', firstLine: 'Your beauty was never lost…', board: /Director’s storyboard/ },
  { slug: 'my-backyard', key: 'backyard', h1: 'My Backyard', firstLine: 'FATHER: What’s happening?', board: /Fifteen-panel storyboard/, label: 'Studio Concept' },
  { slug: 'the-form-of-whats-next', key: 'form', h1: 'The Form of What’s Next', firstLine: '[Score and sound design]', board: /Fifteen-frame storyboard/, label: 'Studio Concept' },
  { slug: 'a-world-of-her-own', key: 'herown', h1: 'A World of Her Own', firstLine: 'Some moments begin in silence.', board: /Storyboard treatment/, label: 'Capability Demonstration' },
];

for (const c of CASES) {
  test(`${c.key}: film plays with sound only on request, storyboard opens full size, script reads as text`, async ({ page }) => {
    const filmRequests: string[] = [];
    // Safari's engine announces a film it does not go on to ask for: only what was answered counts.
    page.on('response', (r) => { if (r.status() && r.url().includes(`/video/${c.key}-720p`)) filmRequests.push(r.url()); });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/work/${c.slug}`, { waitUntil: 'load' });
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(c.h1);
    await expect(page.getByText(c.label ?? 'Client Work', { exact: true }).first()).toBeVisible();
    const film = page.locator('video').first();
    await expect(film).toHaveAttribute('preload', 'none');
    await expect(film).toHaveAttribute('poster', new RegExp(`/images/${c.key}-frame-`));
    await expect(film.locator('track[kind="captions"]')).toHaveCount(1);
    await expect(film.locator('track[kind="descriptions"]')).toHaveCount(1);
    await page.waitForTimeout(800);
    expect(filmRequests).toEqual([]);

    await page.getByRole('button', { name: /^Play film/ }).click();
    await page.waitForFunction(() => { const v = document.querySelector('video'); return Boolean(v && !v.paused && v.currentTime > 0.3); }, null, { timeout: 15_000 });
    expect(await film.evaluate((v: HTMLVideoElement) => v.muted)).toBe(false);
    await expect(page.getByRole('button', { name: /^Play film/ })).toHaveCount(0);
    await film.evaluate((v: HTMLVideoElement) => v.pause());

    // Strategy before storyboard.
    for (const h of ['Challenge', 'Insight', 'Idea', 'Execution']) await expect(page.getByRole('heading', { name: h, exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: c.board })).toBeVisible();
    await expect(page.getByText(c.firstLine, { exact: true })).toBeVisible();
    await expect(page.getByText(/to be checked/i)).toHaveCount(0); // the studio's own to-do

    const open = page.getByRole('button', { name: /^Open image 1 of 1/ }).first();
    await open.click();
    const viewer = page.getByRole('dialog');
    await expect(viewer).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(viewer).toBeHidden();
    await expect(open).toBeFocused();
  });

  test(`${c.key}: WCAG 2.2 AA scan and no overflow on a phone`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await page.goto(`/work/${c.slug}`, { waitUntil: 'load' });
    // Settle scroll reveals fully visible, so the scan checks every block at full opacity
    // (mid-fade text would read as low contrast; fully faded text would be skipped).
    await page.addStyleTag({ content: '[data-reveal]{opacity:1!important;transform:none!important;transition:none!important}' });
    await page.waitForTimeout(100);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    const summary = results.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(', ')}`);
    expect(summary, summary.join('\n')).toEqual([]);
    await ctx.close();
  });
}

const BUGS = '/work/if-bugs-were-men';

test('the Work page opens with DigitFMS, on the first screen of a desktop and a phone', async ({ page }) => {
  for (const size of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(size);
    await page.goto('/work', { waitUntil: 'load' });
    const first = page.locator('main article').first();
    // The top half of its picture shows before any scrolling, and before the filters.
    const picture = (await first.locator('img').boundingBox())!;
    expect(picture.y + picture.height / 2).toBeLessThan(size.height);
    expect(picture.y).toBeLessThan((await page.getByRole('group', { name: 'Filter work' }).boundingBox())!.y);
    await first.getByRole('link', { name: 'DigitFMS: Nothing moves unseen' }).click();
    await expect(page).toHaveURL(/\/work\/digitfms-nothing-moves-unseen$/);
  }
});

test('the Work page shows the short film, and it plays there with sound only on request', async ({ page }) => {
  const filmRequests: string[] = [];
  page.on('response', (r) => { if (r.status() && r.url().includes('/video/bugs-720p')) filmRequests.push(r.url()); });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/work', { waitUntil: 'load' });
  const feature = page.locator('article', { has: page.getByRole('heading', { level: 2, name: 'If Bugs were Men' }) });
  await expect(feature.getByText('Casey ‘Kid’ Motsisi')).toBeVisible();
  const film = feature.locator('video');
  await expect(film).toHaveAttribute('preload', 'none');
  await page.waitForTimeout(800);
  expect(filmRequests).toEqual([]);

  const watch = feature.getByRole('button', { name: /^Watch the film\s*, 6 minutes, with sound$/ });
  await expect(film).toHaveAttribute('tabindex', '-1'); // until it has its controls, the button is the only stop
  await watch.focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => { const v = document.querySelector('video'); return Boolean(v && !v.paused && v.currentTime > 0.3); }, null, { timeout: 15_000 });
  expect(await film.evaluate((v: HTMLVideoElement) => v.muted)).toBe(false);
  await expect(film).toHaveAttribute('controls', '');
  await expect(watch).toHaveCount(0);
  await expect(film).toBeFocused(); // the keyboard stays with the film when the button leaves
  await film.evaluate((v: HTMLVideoElement) => v.pause());
  await feature.getByRole('link', { name: 'Story, script and full credits' }).click();
  await expect(page).toHaveURL(new RegExp(`${BUGS}$`));
});

for (const path of ['/work', BUGS]) test(`${path}: the film can be played without script`, async ({ browser }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false });
  const page = await ctx.newPage();
  await page.goto(path);
  const film = page.locator('video').first();
  await expect(film).toHaveAttribute('controls', '');
  await expect(page.getByRole('button', { name: /^Watch the film/ })).toHaveCount(0); // nothing that would do nothing
  await ctx.close();
});

test('the short film’s page bills its makers, its source, its stills, storyboard and script', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(BUGS, { waitUntil: 'load' });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('If Bugs were Men');
  const film = page.locator('video').first();
  await expect(film.locator('track[kind="captions"]')).toHaveCount(1);
  await expect(film.locator('track[kind="descriptions"]')).toHaveCount(1);
  const credits = page.locator('section', { has: page.getByRole('heading', { level: 2, name: 'Credits', exact: true }) });
  for (const t of ['Created and directed by', 'Screenplay by', 'Based on', 'From the book', '66 shots in eight scenes']) await expect(credits.getByText(t, { exact: true })).toBeVisible();
  await expect(credits.getByText(/first published in Drum/)).toBeVisible();
  await expect(credits.getByText(/copyright of its rights holders/)).toBeVisible();
  // A film is not dressed up as a client brief.
  for (const h of ['Challenge', 'Insight', 'Idea', 'Outcome']) await expect(page.getByRole('heading', { name: h, exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 2, name: /Casey ‘Kid’ Motsisi/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Open image \d of 8/ })).toHaveCount(8);
  await expect(page.getByRole('button', { name: /^Open image \d of 4/ })).toHaveCount(4);

  const scenes = page.locator('details');
  await expect(scenes).toHaveCount(8);
  await expect(scenes.first()).toHaveAttribute('open', '');
  await scenes.nth(1).locator('summary').click();
  await expect(scenes.nth(1).getByText('He said the same thing twice.')).toBeVisible();

  await page.getByRole('button', { name: /^Watch the film/ }).click();
  await page.waitForFunction(() => { const v = document.querySelector('video'); return Boolean(v && !v.paused && v.currentTime > 0.3); }, null, { timeout: 15_000 });
});

for (const path of ['/work', BUGS]) {
  test(`${path}: WCAG 2.2 AA scan and no overflow on a phone, every scene open`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await page.goto(path, { waitUntil: 'load' });
    await page.addStyleTag({ content: '[data-reveal]{opacity:1!important;transform:none!important;transition:none!important}' });
    await page.evaluate(() => document.querySelectorAll('details').forEach((d) => { d.open = true; }));
    await page.waitForTimeout(100);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    const summary = results.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(', ')}`);
    expect(summary, summary.join('\n')).toEqual([]);
    await ctx.close();
  });
}

test('home leads with the DigitFMS film, then the website and the next film', async ({ page }) => {
  await page.goto('/');
  const cards = page.locator('#work-title').locator('xpath=ancestor::section').locator('article');
  await expect(cards).toHaveCount(3); // a featured lead and two more, filling the grid
  await expect(cards.first()).toContainText('DigitFMS: Nothing moves unseen');
  await expect(cards.first()).toContainText('Film 0:30');
  await expect(cards.nth(1)).toContainText('Paul Mnisi: The Culture Connector');
  await expect(cards.nth(1)).toContainText('Websites & Digital Experiences');
  await expect(cards.nth(2)).toContainText('Miss Rhee Beauty');
});

test('offline edition carries every film, their storyboards and scripts', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, javaScriptEnabled: false });
  const page = await ctx.newPage();
  await page.goto(pathToFileURL(resolve('dist/client/downloads/weamaze-visionary.html')).href, { waitUntil: 'load' });
  for (const c of [...CASES, { h1: 'If Bugs were Men', board: /Sheet 1 of 4/ }]) {
    const article = page.locator('article', { has: page.getByRole('heading', { name: c.h1 }) });
    const video = article.locator('video');
    expect(await video.getAttribute('src')).toMatch(/^data:video\/mp4;base64,/);
    await expect(video).toHaveAttribute('controls', '');
    expect(await video.locator('track[kind="captions"]').getAttribute('src')).toMatch(/^data:text\/vtt/);
    await expect(article.getByText(c.board).first()).toBeVisible();
    await expect(article.getByText('Script and shots')).toBeVisible();
  }
  await ctx.close();
});

test('the fragrance film shows its character board whole, beside the storyboard', async ({ page }) => {
  await page.goto('/work/a-world-of-her-own', { waitUntil: 'load' });
  await expect(page.getByRole('heading', { level: 3, name: 'Character board' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Open image 1 of 1/ })).toHaveCount(2);
  await expect(page.locator('img[src*="herown-character-board"], source[srcset*="herown-character-board"]').first()).toBeAttached();
});
