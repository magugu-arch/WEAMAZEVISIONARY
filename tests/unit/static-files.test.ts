import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { cacheControl, etagOf, movedTo, notModified, parseRange, rangeStillValid, resolveFile, withoutIndexFile } from '@server/lib/staticFiles';

/** A small built site: two pages, a named script, a record for the server, and a tool's own folder. */
const root = mkdtempSync(join(tmpdir(), 'wv-static-'));
for (const [path, text] of Object.entries({
  'index.html': 'home', '404.html': 'not found', 'work/index.html': 'work', 'assets/app-abc.js': 'js', 'redirects.json': '{}',
  '.vite/manifest.json': '{}', '.well-known/security.txt': 'Contact:', 'downloads/site.html': 'offline', 'video/film.mp4': 'film',
})) {
  mkdirSync(join(root, path, '..'), { recursive: true });
  writeFileSync(join(root, path), text);
}
const served = (path: string) => resolveFile(root, path)?.slice(root.length + 1) ?? 'not found';
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('which file an address means', () => {
  it('serves a page from its folder and a file by its name', () => {
    expect(served('/')).toBe('index.html');
    expect(served('/work')).toBe('work/index.html');
    expect(served('/assets/app-abc.js')).toBe('assets/app-abc.js');
    expect(served('/downloads/site.html')).toBe('downloads/site.html');
    expect(served('/.well-known/security.txt')).toBe('.well-known/security.txt');
  });

  it('has no second address for a page', () => {
    for (const path of ['/index', '/work/index', '/404', '/404.html', '/downloads/site', '/assets', '/work%2f', '/work%2Findex.html']) expect(served(path), path).toBe('not found');
    expect(withoutIndexFile('/index.html')).toBe('/');
    expect(withoutIndexFile('/work/index.html')).toBe('/work');
    expect(withoutIndexFile('/work/index.htmlx')).toBe('/work/index.htmlx');
  });

  it('sends "www." to the site\'s own domain in the same hop, and leaves another website\'s address whole', () => {
    expect(movedTo('/work', '?a=1', null)).toBe('/work?a=1');
    expect(movedTo('/work', '?a=1', 'https://weamazevisionary.com')).toBe('https://weamazevisionary.com/work?a=1');
    expect(movedTo('https://example.org/x', '', null)).toBe('https://example.org/x');
    expect(movedTo('https://example.org/x', '', 'https://weamazevisionary.com')).toBe('https://example.org/x');
  });

  it('keeps the build\'s own records and anything that begins with a dot to itself', () => {
    for (const path of ['/.vite/manifest.json', '/redirects.json', '/.env', '/work/.git/config', '/%2e%2e/%2e%2e/etc/passwd', '/..%2f..%2fetc/passwd', '/assets/..%5c..%5cpackage.json', '/assets/app-abc.js%00.png']) {
      expect(served(path), path).toBe('not found');
    }
    for (const path of ['/favicon.ico', '/assets/gone-123.js', '/nope', '/nope.html']) expect(served(path), path).toBe('not found');
  });

  it('refuses an address that cannot be read', () => {
    expect(() => resolveFile(root, '/%E0%A4%A')).toThrow(URIError);
  });
});

describe('how long a file may be kept', () => {
  it('follows the web hosting package', () => {
    expect(cacheControl('/assets/app-abc.js')).toContain('immutable');
    for (const path of ['/', '/work', '/sitemap.xml', '/robots.txt', '/site.webmanifest', '/downloads/site.html']) expect(cacheControl(path), path).toBe('no-cache');
    for (const path of ['/video/film.mp4', '/video/film.vtt', '/images/a.webp']) expect(cacheControl(path), path).toContain('max-age=604800');
  });
});

describe('a copy the visitor already has', () => {
  const stat = { size: 1234, mtimeMs: Date.UTC(2027, 0, 1, 8, 7, 57, 412) };
  const tag = etagOf(stat);

  it('is not sent again while the file is unchanged', () => {
    expect(notModified({ 'if-none-match': tag }, tag, stat.mtimeMs)).toBe(true);
    expect(notModified({ 'if-none-match': `"other", W/${tag}` }, tag, stat.mtimeMs)).toBe(true);
    expect(notModified({ 'if-none-match': '"other"' }, tag, stat.mtimeMs)).toBe(false);
    expect(notModified({ 'if-modified-since': 'Fri, 01 Jan 2027 08:07:57 GMT' }, tag, stat.mtimeMs)).toBe(true);
    expect(notModified({ 'if-modified-since': 'Fri, 01 Jan 2027 08:07:56 GMT' }, tag, stat.mtimeMs)).toBe(false);
    expect(notModified({ 'if-modified-since': 'yesterday' }, tag, stat.mtimeMs)).toBe(false);
    expect(notModified({}, tag, stat.mtimeMs)).toBe(false);
    // The tag decides when both are sent.
    expect(notModified({ 'if-none-match': '"other"', 'if-modified-since': 'Fri, 01 Jan 2027 08:07:57 GMT' }, tag, stat.mtimeMs)).toBe(false);
  });

  it('has a tag of its own for each file, each change and each encoding', () => {
    expect(etagOf({ ...stat, size: 1235 })).not.toBe(tag);
    expect(etagOf({ ...stat, mtimeMs: stat.mtimeMs + 1 })).not.toBe(tag);
    expect(etagOf(stat, 'br')).not.toBe(tag);
    expect(tag).toMatch(/^"[0-9a-f]+-[0-9a-f]+"$/);
  });

  it('is only added to when it is part of the same file', () => {
    expect(rangeStillValid({}, tag, stat.mtimeMs)).toBe(true);
    expect(rangeStillValid({ 'if-range': tag }, tag, stat.mtimeMs)).toBe(true);
    expect(rangeStillValid({ 'if-range': '"older"' }, tag, stat.mtimeMs)).toBe(false);
    expect(rangeStillValid({ 'if-range': `W/${tag}` }, tag, stat.mtimeMs)).toBe(false);
    expect(rangeStillValid({ 'if-range': 'Fri, 01 Jan 2027 08:07:57 GMT' }, tag, stat.mtimeMs)).toBe(true);
    expect(rangeStillValid({ 'if-range': 'Thu, 31 Dec 2026 08:07:57 GMT' }, tag, stat.mtimeMs)).toBe(false);
  });
});

describe('the part of a film that is asked for', () => {
  it('reads the three ways of asking', () => {
    expect(parseRange('bytes=0-99', 1000)).toEqual({ start: 0, end: 99 });
    expect(parseRange('bytes=100-', 1000)).toEqual({ start: 100, end: 999 });
    expect(parseRange('bytes=-100', 1000)).toEqual({ start: 900, end: 999 }); // the last hundred, not the first
    expect(parseRange('bytes=-5000', 1000)).toEqual({ start: 0, end: 999 });
    expect(parseRange('bytes=990-5000', 1000)).toEqual({ start: 990, end: 999 });
  });

  it('says so when the part lies beyond the end', () => {
    expect(parseRange('bytes=1000-', 1000)).toBe('unsatisfiable');
    expect(parseRange('bytes=-0', 1000)).toBe('unsatisfiable');
  });

  it('sends the whole file when the header is not one plain range', () => {
    for (const value of [undefined, '', 'bytes=-', 'bytes=0-1,5-6', 'items=0-5', 'bytes=5-2', 'bytes=a-b', 'bytes 0-5']) expect(parseRange(value, 1000), String(value)).toBeNull();
  });
});

describe('what is copied into the site as it is', () => {
  it('holds no note for the studio: everything in public/ can be opened by any visitor', () => {
    const notes = (readdirSync(join(__dirname, '../../public'), { recursive: true }) as string[]).filter((f) => /\.(md|markdown|log|bak|orig|map)$|(^|\/)\./i.test(f));
    expect(notes).toEqual([]);
  });
});
