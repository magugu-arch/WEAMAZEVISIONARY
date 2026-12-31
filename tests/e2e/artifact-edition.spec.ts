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

async function open(page: Page): Promise<{ frame: Frame; problems: string[] }> {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  await page.route('https://fonts.googleapis.com/**', (r) => r.fulfill({ contentType: 'text/css', body: '' }));
  await page.route(`${HOST}/**`, (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path === '/') return r.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="en"><meta name="viewport" content="width=device-width, initial-scale=1"><title>host</title><style>html,body{margin:0;height:100%}iframe{border:0;width:100%;height:100%;display:block}</style><iframe title="page" allow="clipboard-write" sandbox="allow-scripts allow-forms allow-popups" src="/page/index.html"></iframe>' });
    const file = join(DIR, path.replace(/^\/page\//, ''));
    if (!path.startsWith('/page/') || !existsSync(file)) { problems.push(`missing ${path}`); return r.fulfill({ status: 404 }); }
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
