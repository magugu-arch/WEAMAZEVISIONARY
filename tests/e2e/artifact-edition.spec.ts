import { expect, test } from '@playwright/test';
import type { Frame, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';

/**
 * The one-page edition for Claude Artifacts (dist/artifact), shown as claude.ai shows it: in a
 * sandboxed frame without same-origin rights, under the platform's content policy.
 */
const DIR = resolve('dist/artifact');
const HOST = 'http://artifact.test';
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.webp': 'image/webp', '.mp4': 'video/mp4' };
const POLICY = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; media-src 'self'; form-action 'none'; base-uri 'none'";
const EMAIL = 'weamazevisionary@gmail.com';

/** What becomes of a request for a picture: how often it has been asked for, and whether to answer. */
type Trouble = (picture: string, time: number, query: string) => 'refuse' | 'ignore' | Promise<void> | undefined;

async function open(page: Page, trouble?: Trouble, clock = false): Promise<{ frame: Frame; problems: string[] }> {
  const problems: string[] = [];
  const asked: Record<string, number> = {};
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  await page.route('https://fonts.googleapis.com/**', (r) => r.fulfill({ contentType: 'text/css', body: '' }));
  if (clock) await page.clock.install(); // waiting is then a matter of page.clock
  await page.route(`${HOST}/**`, async (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path === '/') return r.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="en"><meta name="viewport" content="width=device-width, initial-scale=1"><title>host</title><style>html,body{margin:0;height:100%}iframe{border:0;width:100%;height:100%;display:block}</style><iframe title="page" allow="clipboard-write" sandbox="allow-scripts allow-forms allow-popups" src="/page/index.html"></iframe>' });
    const file = join(DIR, path.replace(/^\/page\//, ''));
    if (!path.startsWith('/page/') || !existsSync(file)) { problems.push(`missing ${path}`); return r.fulfill({ status: 404 }); }
    if (trouble && extname(file) === '.webp') {
      asked[path] = (asked[path] ?? 0) + 1;
      const what = trouble(path, asked[path], new URL(r.request().url()).search);
      if (what === 'refuse') return r.fulfill({ status: 503, body: '' });
      if (what === 'ignore') return;
      await what;
    }
    const body = readFileSync(file);
    const contentType = TYPES[extname(file)] ?? 'application/octet-stream';
    const range = /^bytes=(\d+)-(\d*)$/.exec(r.request().headers()['range'] ?? ''); // films are fetched in parts, so they can be moved through
    if (range) {
      const from = Number(range[1]); const to = range[2] ? Number(range[2]) : body.length - 1;
      return r.fulfill({ status: 206, contentType, headers: { 'accept-ranges': 'bytes', 'content-range': `bytes ${from}-${to}/${body.length}` }, body: body.subarray(from, to + 1) });
    }
    return r.fulfill({ contentType, headers: { 'content-security-policy': POLICY }, body });
  });
  await page.goto(`${HOST}/`);
  const frame = page.frame({ url: /\/page\/index\.html/ })!;
  await frame.waitForLoadState('domcontentloaded');
  return { frame, problems };
}

test('it is one complete page that only asks for its own files and Google Fonts', () => {
  const html = readFileSync(join(DIR, 'index.html'), 'utf8');
  expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
  expect(html.match(/<meta name="claude:search" content="([^"]+)"/)![1]!.length).toBeLessThan(600);
  expect(html).not.toMatch(/offline edition/i);
  expect(html).not.toMatch(/<track\b|\.vtt/);
  expect(html).not.toContain('4,000 characters'); // the request field has no limit here
  // Links that leave open in a tab of their own: the studio's channel and a client's live site.
  const leaving = [...html.matchAll(/<a [^>]*href="(https:[^"]+)"[^>]*>/g)];
  expect(leaving.map((m) => m[1])).toEqual(['https://paulmnisi.com/', 'https://www.youtube.com/@weamazevisionary']);
  for (const [tag] of leaving) expect(tag).toMatch(/target="_blank".*rel="[^"]*noopener/);
  expect(html).not.toMatch(/data:(?!image\/(?:jpeg|png|gif|webp))[a-z]+\//);
  for (const [, file] of html.matchAll(/(?:src|poster)="(media\/[^"]+)"/g)) expect(statSync(join(DIR, file!)).size, file).toBeLessThan(32 * 1024 * 1024);
});

/** How many of the pictures within a number of screens below the visitor are there. */
const missing = (frame: Frame, screens: number) => frame.evaluate((n) => [...document.images].filter((i) => {
  const r = i.getBoundingClientRect();
  return r.width > 0 && r.bottom > 0 && r.top < innerHeight * (n + 1) && !(i.complete && i.naturalWidth);
}).map((i) => i.getAttribute('src')), screens);
const goTo = (frame: Frame, picture: string) => frame.evaluate((q) => document.querySelector(`img[src*="${q}"]`)!.parentElement!.scrollIntoView({ block: 'center', behavior: 'instant' }), picture);

test('no picture is an empty box: each shows a preview, and is asked for before the visitor reaches it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  const { frame, problems } = await open(page);
  // Its own small preview lies behind every picture, placed the same way.
  const previews = await frame.evaluate(() => [...document.images].map((i) => {
    const s = getComputedStyle(i);
    return [s.backgroundImage.startsWith('url("data:image/webp;base64,'), s.backgroundSize, s.backgroundPosition === s.objectPosition].join(' ');
  }));
  expect(previews.length).toBeGreaterThan(50);
  expect([...new Set(previews)]).toEqual(['true cover true']);
  // So does each film, behind its cover, until there is something of the film to show. Only the first cover is asked for at once.
  const films = readFileSync(join(DIR, 'index.html'), 'utf8').match(/<video\b[^>]*>/g)!;
  expect(films).toHaveLength(7);
  for (const film of films) expect(film).toMatch(/ data-poster="media\/[^"]+\.webp" style="background:url\(data:image\/webp;base64,[^)]+\) center\/cover no-repeat"/);
  expect(films.filter((film) => / poster="/.test(film))).toHaveLength(1);
  // Films ask for nothing on their own: seven of them left a phone connection no room for the pictures.
  expect(await frame.locator('video').evaluateAll((all) => [...new Set(all.map((v) => v.getAttribute('preload')))])).toEqual(['none']);
  // Three screens ahead of the visitor, wherever they stop, everything is there without scrolling on.
  for (const picture of ['digitfms-frame-eye', 'mrb-storyboard', 'bugs-storyboard-2']) {
    await goTo(frame, picture);
    await expect.poll(() => missing(frame, 3), { timeout: 10_000 }).toEqual([]);
  }
  // A film the visitor stops at learns its length.
  await frame.locator('video[src*="mrb-"]').evaluate((v) => v.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await expect(frame.locator('video[src*="mrb-"]')).toHaveAttribute('preload', 'metadata', { timeout: 10_000 });
  await expect(frame.locator('video[src*="herown-"]')).toHaveAttribute('preload', 'none');
  expect(problems).toEqual([]);
});

test('a picture or a film cover that fails is asked for again', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  const { frame } = await open(page, (_, time) => (time > 1 ? undefined : 'refuse')); // each is refused once
  await goTo(frame, 'digitfms-frame-eye');
  await expect.poll(() => missing(frame, 0), { timeout: 10_000 }).toEqual([]);
  const film = frame.locator('video[src*="digitfms-"]');
  await film.evaluate((v) => v.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await expect(film).toHaveAttribute('poster', /digitfms-frame-truck-at-dawn/, { timeout: 10_000 });
});

test('a picture that gets no answer is asked for again, and the first request may still win', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  let answer = () => {};
  const late = new Promise<void>((done) => { answer = done; });
  const board: string[] = [];
  const other: string[] = [];
  const { frame } = await open(page, (path, time, query) => {
    if (path.includes('mrb-storyboard')) { other.push(query); return time > 1 ? undefined : 'ignore'; }
    if (!path.includes('digitfms-storyboard')) return undefined;
    board.push(query);
    return time > 1 ? 'ignore' : late; // a very slow line: the first answer comes last
  }, true);
  await goTo(frame, 'digitfms-storyboard');
  await expect.poll(() => board).toEqual(['']);
  await page.clock.runFor(15_000);
  expect(board).toEqual(['']); // left in peace for a good while
  await page.clock.runFor(9_000);
  await expect.poll(() => board).toEqual(['', '?again=1']);
  answer();
  await expect.poll(() => missing(frame, 0), { timeout: 10_000 }).toEqual([]);
  expect(await frame.locator('img[src*="digitfms-storyboard"]').getAttribute('src')).not.toContain('again');
  // Here the second request is the one that is answered, as soon as the connection is back.
  await goTo(frame, 'mrb-storyboard');
  await expect.poll(() => other).toEqual(['']);
  await page.clock.runFor(8_500);
  expect(await missing(frame, 0)).toHaveLength(1);
  await frame.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => missing(frame, 0), { timeout: 10_000 }).toEqual([]);
  expect(other).toEqual(['', '?again=1']);
});

test('a host that refuses the marked address: the first request is let go, and the plain address asked for anew', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  const asked: Record<string, string[]> = { 'digitfms-storyboard': [], 'digitfms-frame-truck-at-dawn': [] };
  const { frame } = await open(page, (path, time, query) => {
    const name = Object.keys(asked).find((n) => path.includes(n));
    if (!name) return undefined;
    asked[name]!.push(query);
    return query ? 'refuse' : time === 1 ? 'ignore' : undefined;
  }, true);
  for (const [name, there] of [
    ['digitfms-frame-truck-at-dawn', () => frame.locator('video[src*="digitfms-"]').getAttribute('poster')],
    ['digitfms-storyboard', async () => ((await missing(frame, 0)).length ? null : 'all')],
  ] as const) {
    if (name.endsWith('storyboard')) await goTo(frame, name);
    else await frame.locator('video[src*="digitfms-"]').evaluate((v) => v.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await expect.poll(() => asked[name]).toContain('');
    // Second by second, and no further than the moment the marked address is asked for (see below).
    for (let s = 0; s < 40 && !asked[name]!.some(Boolean); s++) await page.clock.runFor(1_000);
    await expect.poll(() => asked[name]!.filter(Boolean).length).toBeGreaterThan(0);
    // The refusal arrives and the page waits a second before it asks anew. That second passes in
    // real time: a jump of the clock could make it no time at all, and the browser would then
    // still be letting go of the earlier request and join the new one to it.
    await expect.poll(there, { timeout: 10_000 }).not.toBeNull();
  }
});

test('a cover that comes after the film has begun is not laid behind it', async ({ page }) => {
  let answer = () => {};
  const late = new Promise<void>((done) => { answer = done; });
  const { frame } = await open(page, (path) => (path.includes('digitfms-frame-truck-at-dawn') ? late : undefined));
  const film = frame.locator('video[src*="digitfms-"]');
  await film.evaluate((v) => { v.scrollIntoView({ block: 'center', behavior: 'instant' }); v.dispatchEvent(new Event('loadeddata')); });
  expect(await film.evaluate((v) => v.style.backgroundImage)).toBe('');
  answer();
  await expect(film).toHaveAttribute('poster', /truck-at-dawn/, { timeout: 10_000 });
  expect(await film.evaluate((v) => v.style.backgroundImage)).toBe('');
});

test('every film carries the same captions as the site', async ({ page }) => {
  const { frame, problems } = await open(page);
  const films = await frame.locator('video').evaluateAll((all) => (all as HTMLVideoElement[]).map((v) => ({
    src: v.getAttribute('src')!, kinds: [...v.textTracks].map((t) => t.kind),
    text: [...v.textTracks].flatMap((t) => { t.mode = 'hidden'; return [...(t.cues ?? [])].map((c) => (c as VTTCue).text); }),
  })));
  expect(films.length).toBeGreaterThan(5);
  for (const film of films) {
    const name = /media\/(.+)-\d+p\.mp4$/.exec(film.src)![1]!;
    const lines = readFileSync(resolve(`public/video/${name}-captions.vtt`), 'utf8').replace(/\r/g, '').split('\n');
    expect(film.kinds, name).toEqual(['captions']);
    expect(film.text, name).toHaveLength(lines.filter((l) => l.includes('-->')).length);
    for (const text of film.text) expect(lines.join('\n'), name).toContain(text);
  }
  expect(problems).toEqual([]);
});

test('one film sounds at a time, and the hero film is shown whole while it is watched', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const { frame, problems } = await open(page);
  const hero = frame.locator('video[data-sa-film]');
  const film = frame.locator('video:not([data-sa-film])').first();
  const sounding = () => frame.locator('video').evaluateAll((all) => (all as HTMLVideoElement[]).filter((v) => !v.paused && !v.muted).map((v) => v.getAttribute('src')));
  const fit = () => hero.evaluate((v) => getComputedStyle(v).objectFit);
  expect(await fit()).toBe('cover');
  await expect(frame.getByRole('button', { name: 'Pause film' })).not.toHaveAttribute('aria-pressed');
  await frame.getByRole('button', { name: /^Watch the film/ }).click();
  await expect.poll(sounding).toEqual([await hero.getAttribute('src')]);
  expect(await fit()).toBe('contain');
  // Scrolled part of the way, the picture and its controls stay inside the frame.
  await frame.evaluate(() => scrollTo({ top: 260, behavior: 'instant' }));
  const gap = () => hero.evaluate((v) => Math.abs(v.getBoundingClientRect().bottom - v.closest('[data-parallax-frame]')!.getBoundingClientRect().bottom));
  await expect.poll(gap).toBeLessThan(2);
  // A project film takes over the sound; watching the hero film again takes it back.
  await film.evaluate((v) => (v as HTMLVideoElement).play());
  await expect.poll(sounding).toEqual([await film.getAttribute('src')]);
  await hero.evaluate((v) => (v as HTMLVideoElement).play());
  await expect.poll(sounding).toEqual([await hero.getAttribute('src')]);
  // At its end the film goes back to the silent loop, framed as before, with no caption left on it.
  await hero.evaluate((el) => { const v = el as HTMLVideoElement; v.textTracks[0]!.mode = 'showing'; v.currentTime = v.duration - 0.2; });
  await expect.poll(fit).toBe('cover');
  await expect.poll(() => hero.evaluate((v) => (v as HTMLVideoElement).textTracks[0]!.mode)).toBe('disabled');
  expect(await sounding()).toEqual([]);
  expect(problems).toEqual([]);
});

test('a request can be copied, and the page never says that it was sent', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: HOST }).catch(() => undefined);
  const { frame, problems } = await open(page);
  await frame.getByLabel('Your request').fill('x'.repeat(6000));
  await expect(frame.getByLabel('Your request')).toHaveValue('x'.repeat(6000)); // a long brief is never cut
  await frame.getByLabel('Your request').fill('A film.\nSpring & summer <2027>');
  const note = frame.getByRole('status');
  await frame.getByRole('button', { name: 'Copy message' }).click();
  await expect(note).toContainText(EMAIL);
  await frame.getByRole('button', { name: 'Open in your email app' }).click();
  await expect(note).toContainText('If no email opened');
  await expect(note).not.toContainText(/\bsent\b/i);
  await expect(frame.getByLabel('Your request')).toHaveValue('A film.\nSpring & summer <2027>');
  expect(problems.filter((p) => !/mailto|external protocol/i.test(p))).toEqual([]);
});

for (const [name, width, height] of [['the pane beside a chat', 720, 900], ['a phone', 360, 740]] as const) {
  test(`${name}: links lead somewhere, nothing is wider than the screen, and it is accessible`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const { frame, problems } = await open(page);
    expect(await frame.locator('a[href^="#"]').evaluateAll((all) => all.map((a) => a.getAttribute('href')!).filter((h) => h !== '#top' && !document.getElementById(h.slice(1))))).toEqual([]);
    await frame.locator('details').evaluateAll((all) => { for (const d of all) (d as HTMLDetailsElement).open = true; });
    expect(await frame.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    expect(problems).toEqual([]); // before the scan, which itself tries to fetch the font stylesheet
    // Text follows the visitor's own size, body text included, and stays on the screen.
    await frame.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    expect(await frame.evaluate(() => getComputedStyle(document.body).fontSize)).toBe('32px');
    if (width < 400) expect(await frame.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await frame.evaluate(() => { document.documentElement.style.fontSize = ''; });
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`)).toEqual([]);
  });
}
