import { expect, test } from '@playwright/test';

/** Addresses and states real visitors and crawlers produce, which must never throw. */
test('repeated slashes redirect once to the canonical page, which hydrates without errors', async ({ page, request, baseURL }) => {
  // Absolute URLs: a bare "//work" would be read as a host named "work".
  const origin = new URL(baseURL!).origin;
  const cases: [string, string][] = [['//work', '/work'], ['/work//my-backyard', '/work/my-backyard'], ['///', '/']];
  for (const [from, to] of cases) {
    const res = await request.get(`${origin}${from}`, { maxRedirects: 0 });
    expect(res.status(), from).toBe(301);
    expect(new URL(res.headers()['location']!, 'http://x').pathname, from).toBe(to);
  }
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${origin}//work`);
  await expect(page).toHaveURL(/\/work$/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(errors).toEqual([]);
});

test('the booking management page without its private link explains itself and asks the server nothing', async ({ page }) => {
  const calls: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/api/booking/manage')) calls.push(r.url()); });
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/book-a-call/manage');
  await expect(page.getByText(/link in your booking confirmation email/)).toBeVisible();
  expect(calls).toEqual([]);
  expect(errors).toEqual([]);
});

test('hostile requests get clean refusals, never a server error', async ({ request, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  expect((await request.get(`${origin}/%E0%A4%A`)).status()).toBe(400);
  const big = await request.post(`${origin}/api/enquiries`, { headers: { 'content-type': 'application/json' }, data: 'a'.repeat(200_000) });
  expect(big.status()).toBe(413);
  const cross = await request.post(`${origin}/api/enquiries`, { headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, data: '{}' });
  expect(cross.status()).toBe(403);
  // The build's own records, a second address for a page, and the "not found" page under a name of its own.
  for (const path of ['/.env', '/data/dev', '/server/node.js', '/package.json', '/%2e%2e/%2e%2e/etc/passwd', '/.vite/manifest.json', '/redirects.json', '/index', '/work/index', '/404', '/404.html', '/work%2f', '/downloads/weamaze-visionary']) {
    expect((await request.get(`${origin}${path}`)).status(), path).toBe(404);
  }
  const trace = await request.fetch(`${origin}/api/enquiries`, { method: 'TRACE' });
  expect(trace.status()).toBe(405);
  // "www." in front of the site's name is sent to the one address, path and query kept; a form post is not.
  const www = await request.get(`${origin}/work?utm_source=x`, { headers: { host: 'www.weamazevisionary.com' }, maxRedirects: 0 });
  expect([www.status(), www.headers().location]).toEqual([301, 'https://weamazevisionary.com/work?utm_source=x']);
  const bare = await request.get(`${origin}/work`, { headers: { host: 'weamazevisionary.com' }, maxRedirects: 0 });
  expect(bare.status()).toBe(200);
  const api = await request.get(`${origin}/api/health`, { headers: { host: 'www.weamazevisionary.com' }, maxRedirects: 0 });
  expect(api.status()).toBe(200);
  expect((await request.get(`${origin}/`)).status()).toBe(200); // still serving
});

test('security.txt says where to report a vulnerability', async ({ request }) => {
  const res = await request.get('/.well-known/security.txt');
  expect(res.status()).toBe(200);
  const body = await res.text();
  expect(body).toMatch(/^Contact: mailto:weamazevisionary@gmail\.com$/m);
  expect(new Date(body.match(/^Expires: (.+)$/m)![1]!).getTime()).toBeGreaterThan(Date.now());
});

test('every page carries its security metadata, and every script and stylesheet is pinned to what was built', async ({ request, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const { createHash } = await import('node:crypto');
  for (const path of ['/', '/work', '/contact', '/start-a-project', '/does-not-exist']) {
    const html = await (await request.get(`${origin}${path}`)).text();
    expect(html, path).toMatch(/<meta charset="UTF-8" \/>\s*<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self';/);
    expect(html, path).toContain('<meta name="referrer" content="strict-origin-when-cross-origin" />');
    const pinned = [...html.matchAll(/<(?:script|link)\b[^>]*\s(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"[^>]*>/g)].filter((m) => !m[0].includes('rel="preload"'));
    expect(pinned.length, path).toBeGreaterThan(2);
    for (const [tag, file] of pinned) {
      const integrity = /integrity="(sha384-[^"]+)"/.exec(tag)?.[1];
      expect(integrity, `${path} ${file}`).toBeTruthy();
      const body = await (await request.get(`${origin}${file}`)).body();
      expect(integrity, file).toBe(`sha384-${createHash('sha384').update(body).digest('base64')}`);
    }
  }
  const res = await request.get(`${origin}/`);
  expect(res.headers()['reporting-endpoints']).toBe('csp="/api/csp-report"');
  expect(res.headers()['content-security-policy']).toContain('report-to csp');
});

test('the form pages run without a single security-policy violation, on phones as well as desktops', async ({ browser, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    const ctx = await browser.newContext({ viewport });
    const page = await ctx.newPage();
    const violations: string[] = [];
    await page.exposeFunction('reportViolation', (v: string) => violations.push(v));
    await page.addInitScript(() => document.addEventListener('securitypolicyviolation', (e) => void (window as unknown as { reportViolation: (v: string) => void }).reportViolation(`${e.violatedDirective} ${e.blockedURI}`)));
    // What production serves: no calendar, so Book a call shows the call request form.
    await page.route('**/api/booking/config', (r) => r.fulfill({ json: { mode: 'unavailable', provider: 'none', meetingTypes: [] } }));
    for (const path of ['/contact', '/start-a-project', '/book-a-call']) {
      await page.goto(`${origin}${path}`, { waitUntil: 'networkidle' });
      // Submitting empty runs the validation library, which is where an eval probe would surface.
      // A page without its form fails here, and so does one whose validation did not run.
      await page.locator('main form').first().evaluate((f: HTMLFormElement) => f.requestSubmit());
      await expect(page.locator('#error-summary'), path).toBeVisible();
    }
    expect(violations, `${viewport.width}px`).toEqual([]);
    await ctx.close();
  }
});

test('a picture whose request fails is asked for again, and says so only when it stays away', async ({ page }) => {
  const asked: Record<string, number> = {};
  let away = '';
  await page.route('**/images/**', (r) => {
    const { pathname } = new URL(r.request().url());
    asked[pathname] = (asked[pathname] ?? 0) + 1;
    return away && pathname.includes(away) ? r.fulfill({ status: 503, body: '' }) : asked[pathname] === 1 ? r.fulfill({ status: 503, body: '' }) : r.continue();
  });
  const broken = () => page.evaluate(() => [...document.images].filter((i) => i.currentSrc && i.complete && !i.naturalWidth).map((i) => i.currentSrc));
  const board = page.locator('main img[src*="digitfms-storyboard"]').first();
  // Refused once, some of them before the page's script runs: everything comes on the second request.
  await page.goto('/work/digitfms-nothing-moves-unseen');
  const reach = () => board.evaluate((i) => i.scrollIntoView({ block: 'center', behavior: 'instant' })); // a second try is a new element, which scrollIntoViewIfNeeded loses
  await reach();
  await expect.poll(() => board.evaluate((i) => (i as HTMLImageElement).naturalWidth), { timeout: 10_000 }).toBeGreaterThan(0);
  await expect.poll(broken, { timeout: 10_000 }).toEqual([]);
  expect(Math.max(...Object.values(asked))).toBeGreaterThan(1);
  // Refused every time: its place says so, and it returns with the connection.
  away = 'digitfms-storyboard';
  await page.reload();
  const gone = page.getByText('Image unavailable');
  await reach();
  await expect(gone).toBeVisible({ timeout: 12_000 });
  away = '';
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(gone).toHaveCount(0);
  await expect.poll(() => board.evaluate((i) => (i as HTMLImageElement).naturalWidth), { timeout: 10_000 }).toBeGreaterThan(0);
});

test('the opening picture and a film cover come on a second request too', async ({ page }) => {
  const asked: Record<string, number> = {};
  await page.route(/\/(images|video)\/.*\.(avif|webp|jpg)$/, (r) => {
    const { pathname } = new URL(r.request().url());
    asked[pathname] = (asked[pathname] ?? 0) + 1;
    return asked[pathname] === 1 ? r.fulfill({ status: 503, body: '' }) : r.continue();
  });
  // With reduced motion no film ever covers the opening picture.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const opening = page.locator('main picture img').first();
  await expect.poll(() => opening.evaluate((i) => (i as HTMLImageElement).naturalWidth), { timeout: 10_000 }).toBeGreaterThan(0);
  await page.goto('/work/digitfms-nothing-moves-unseen');
  const film = page.locator('main video').first();
  const cover = await film.getAttribute('poster');
  // The still is laid behind the film once it is there, and taken away when the film has something to show.
  await expect.poll(() => film.evaluate((v) => v.style.backgroundImage), { timeout: 10_000 }).toContain(cover!);
  expect(asked[cover!]).toBeGreaterThan(1);
  await page.getByRole('button', { name: /^Play film/ }).click();
  await expect.poll(() => film.evaluate((v) => v.style.backgroundImage), { timeout: 10_000 }).toBe('');
});

test('the opening picture comes under a new address when its own one is lost for good', async ({ page }) => {
  // Safari's engine remembers that a preloaded address failed. With the loop paused on an earlier visit, no film covers the gap.
  await page.route(/studio-film-poster.*\.(avif|webp|jpg)/, (r) => (new URL(r.request().url()).search ? r.continue() : r.abort('connectionfailed')));
  await page.addInitScript(() => localStorage.setItem('wv:hero-film', 'paused'));
  await page.goto('/');
  const opening = page.locator('main picture img').first();
  await expect.poll(() => opening.evaluate((i) => (i as HTMLImageElement).naturalWidth), { timeout: 10_000 }).toBeGreaterThan(0);
});

test('a picture and a film cover that got no answer are asked for again when the connection returns', async ({ page }) => {
  // The first requests stay open for ever; a browser would let another one for the same address wait with them.
  await page.route(/\/(images|video)\/.*\.(avif|webp|jpg)/, (r) => (new URL(r.request().url()).search ? r.continue() : undefined));
  await page.goto('/work/digitfms-nothing-moves-unseen', { waitUntil: 'domcontentloaded' });
  const film = page.locator('main video').first();
  const board = page.locator('main img[src*="digitfms-storyboard"]').first();
  const width = () => board.evaluate((i) => (i as HTMLImageElement).naturalWidth);
  const covered = () => film.evaluate((v) => v.style.backgroundImage);
  expect([await width(), await covered()]).toEqual([0, '']);
  // However slow the machine: the connection "returns" until the page's script is there to hear it.
  await expect(async () => {
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    expect(await covered()).toContain('?again=');
  }).toPass({ timeout: 15_000 });
  await board.evaluate((i) => i.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await expect.poll(width, { timeout: 10_000 }).toBeGreaterThan(0);
});

test('a copy the visitor already has is not sent again', async ({ request, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  for (const path of ['/work', '/assets/' + (await (await request.get(`${origin}/`)).text()).match(/\/assets\/(index-[^"]+\.css)/)![1], '/video/backyard-720p.mp4']) {
    const first = await request.head(`${origin}${path}`);
    expect(first.status(), path).toBe(200);
    const { etag, 'last-modified': modified, 'cache-control': cache } = first.headers();
    expect(etag, path).toMatch(/^"[0-9a-f]+-[0-9a-f]+(-br|-gzip)?"$/);
    const byTag = await request.get(`${origin}${path}`, { headers: { 'if-none-match': etag! } });
    expect([byTag.status(), (await byTag.body()).length, byTag.headers()['cache-control']], path).toEqual([304, 0, cache]);
    const byDate = await request.get(`${origin}${path}`, { headers: { 'if-modified-since': modified! } });
    expect(byDate.status(), path).toBe(304);
    const changed = await request.head(`${origin}${path}`, { headers: { 'if-none-match': '"another"', 'if-modified-since': modified! } });
    expect(changed.status(), path).toBe(200); // the tag decides
  }
  // The "not found" page is never "unchanged": it must keep its 404.
  const missing = await request.get(`${origin}/no-such-page`, { headers: { 'if-modified-since': new Date(Date.now() + 86_400_000).toUTCString() } });
  expect(missing.status()).toBe(404);
});

test('a film can be asked for in parts: from a place, from its end, and only while it is the same film', async ({ request, baseURL }) => {
  const film = `${new URL(baseURL!).origin}/video/backyard-720p.mp4`;
  const whole = await request.head(film);
  const size = Number(whole.headers()['content-length']);
  expect(whole.headers()['accept-ranges']).toBe('bytes');
  const part = async (range: string, more: Record<string, string> = {}) => {
    const res = await request.get(film, { headers: { range, ...more } });
    return [res.status(), res.headers()['content-range'] ?? null, (await res.body()).length];
  };
  expect(await part('bytes=0-99')).toEqual([206, `bytes 0-99/${size}`, 100]);
  expect(await part('bytes=-500')).toEqual([206, `bytes ${size - 500}-${size - 1}/${size}`, 500]); // the last 500, not the first 501
  expect(await part(`bytes=${size - 10}-`)).toEqual([206, `bytes ${size - 10}-${size - 1}/${size}`, 10]);
  expect(await part(`bytes=${size}-`)).toEqual([416, `bytes */${size}`, 0]);
  expect(await part('bytes=0-99', { 'if-range': whole.headers().etag! })).toEqual([206, `bytes 0-99/${size}`, 100]);
  // A part of an older film must not be joined to this one: the whole film is sent.
  const other = await request.head(film, { headers: { range: 'bytes=0-99', 'if-range': '"an-older-film"' } });
  expect([other.status(), other.headers()['content-range'] ?? null, other.headers()['content-length']]).toEqual([200, null, String(size)]);
});

test('captions and the app manifest are sent as what they are', async ({ request, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const captions = await request.get(`${origin}/video/backyard-captions.vtt`);
  expect(captions.headers()['content-type']).toBe('text/vtt; charset=utf-8');
  expect(captions.headers()['content-encoding']).toMatch(/^(br|gzip)$/);
  expect(await captions.text()).toMatch(/^WEBVTT/);
  const manifest = await request.get(`${origin}/site.webmanifest`);
  expect(manifest.headers()['cache-control']).toBe('no-cache');
  expect(manifest.headers()['content-type']).toBe('application/manifest+json; charset=utf-8');
});
