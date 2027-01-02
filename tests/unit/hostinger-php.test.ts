import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * The PHP form handler for web hosting (deploy/hostinger-static/api), run by PHP's own small
 * web server: the cases here cannot be seen from the pages. Needs the `php` command; where
 * it is missing these tests are skipped and say so.
 */
const hasPhp = (() => { try { execFileSync('php', ['-v'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const freePort = () => new Promise<number>((done) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address() as { port: number }; s.close(() => done(port)); }); });

type Site = { base: string; data: string; stop: () => void };
async function start(settings: string): Promise<Site> {
  const dir = mkdtempSync(join(tmpdir(), 'wv-php-'));
  cpSync('deploy/hostinger-static/api', join(dir, 'api'), { recursive: true });
  const data = join(dir, 'data');
  writeFileSync(join(dir, 'api/config.local.php'), `<?php\nreturn ['data_dir' => ${JSON.stringify(data)}, 'min_form_seconds' => 0, ${settings}];\n`);
  const port = await freePort();
  const child: ChildProcess = spawn('php', ['-S', `127.0.0.1:${port}`, join(dir, 'api/index.php')], { stdio: 'ignore' });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${base}/api/health`)).ok) break; } catch { await new Promise((r) => setTimeout(r, 50)); }
  }
  return { base, data, stop: () => child.kill() };
}

let n = 0;
const send = (site: Site) => fetch(`${site.base}/api/enquiries`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    idempotencyKey: `key-php-test-${process.pid}-${String(++n).padStart(4, '0')}`, startedAt: Date.now() - 60_000, website: '', source: { route: '/contact' },
    payload: { type: 'general', topic: 'project', subject: 'A question', name: 'Test Person', email: 'test@example.com', organisation: '', capability: '', message: 'Hello, this is a short message.', consent: true },
  }),
});
const files = (dir: string) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')) : []);
const log = (site: Site) => readdirSync(join(site.data, 'log')).map((f) => readFileSync(join(site.data, 'log', f), 'utf8')).join('\n');

describe.skipIf(!hasPhp)('the PHP form handler', () => {
  const sites: Site[] = [];
  const site = async (settings: string) => { const s = await start(settings); sites.push(s); return s; };
  beforeAll(() => { expect(existsSync('deploy/hostinger-static/api/index.php')).toBe(true); });
  afterAll(() => sites.forEach((s) => s.stop()));

  it('saves the enquiry when an email setting is not text, and names the cause in the log', async () => {
    const s = await site(`'operator_email' => ['one@example.com', 'two@example.com'], 'mail_from' => ['website@example.com']`);
    const res = await send(s);
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ ok: true, reference: expect.stringMatching(/^WV-MSG-/) });
    expect(files(join(s.data, 'leads'))).toHaveLength(1);
    expect(log(s)).toContain('email.settings_unreadable');
    expect(log(s)).not.toContain('api.unhandled');
  });

  it('answers the health check and Book a call with such a setting too', async () => {
    const s = await site(`'operator_email' => ['one@example.com'], 'mail_from_name' => ['A', 'B']`);
    expect((await fetch(`${s.base}/api/health`)).status).toBe(200);
    expect(await (await fetch(`${s.base}/api/booking/config`)).json()).toMatchObject({ mode: 'unavailable' });
  });

  it('deletes the fingerprint of a visitor\'s address once its time has passed, and keeps the ones still counting', async () => {
    const s = await site(`'operator_email' => ''`);
    expect((await send(s)).status).toBe(201);
    const dir = join(s.data, 'ratelimit');
    const kept = files(dir);
    expect(kept).toHaveLength(2); // this visitor, and the whole site
    // The time of the first one passes.
    const spent = kept[0]!;
    writeFileSync(join(dir, spent), JSON.stringify({ count: 1, resetAt: Math.floor(Date.now() / 1000) - 1 }));
    expect((await fetch(`${s.base}/api/booking/config`)).status).toBe(200);
    expect(files(dir)).toEqual(kept.filter((f) => f !== spent));
    // And the other's, found by the health check.
    writeFileSync(join(dir, kept[1]!), JSON.stringify({ count: 1, resetAt: Math.floor(Date.now() / 1000) - 1 }));
    expect((await fetch(`${s.base}/api/health`)).status).toBe(200);
    expect(files(dir)).toEqual([]);
  });

  it('still counts: the submission over the limit is refused, and is not saved', async () => {
    const s = await site(`'operator_email' => '', 'rate_limit_max' => 2`);
    expect((await send(s)).status).toBe(201);
    expect((await send(s)).status).toBe(201);
    const third = await send(s);
    expect(third.status).toBe(429);
    expect(Number(third.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(files(join(s.data, 'leads'))).toHaveLength(2);
  });
});
