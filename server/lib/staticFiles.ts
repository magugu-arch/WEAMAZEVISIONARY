/**
 * The rules for serving the built site's files, kept apart from the server so they can be
 * tested: which file an address means, how long it may be kept, whether the visitor's copy is
 * still good, and which part of a film was asked for.
 */
import { existsSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';

export const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.vtt': 'text/vtt; charset=utf-8', '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8',
};
export const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.xml', '.txt', '.webmanifest', '.vtt']);

/** As the web hosting package does: named files for a year, pages and records asked for anew, media for a week. */
export function cacheControl(path: string): string {
  if (path.startsWith('/assets/')) return 'public, max-age=31536000, immutable';
  if (['', '.html', '.xml', '.txt', '.json', '.webmanifest'].includes(extname(path))) return 'no-cache';
  return 'public, max-age=604800, stale-while-revalidate=86400';
}

/**
 * Files the build leaves beside the pages for the server and the build tools, not for visitors.
 * The "not found" page is one: it is the answer to an address that does not exist, with status
 * 404, and has no address of its own.
 */
const INTERNAL = new Set(['redirects.json', '404.html']);

/**
 * The file an address means, or null when there is none (the caller answers with the "not
 * found" page). A page is its folder's index.html; anything with an extension is that file or
 * nothing. Names that begin with a dot are never served, except /.well-known.
 */
export function resolveFile(root: string, urlPath: string): string | null {
  const decoded = decodeURIComponent(urlPath); // a broken %-escape throws URIError: the caller answers 400
  if (/%2f|%5c/i.test(urlPath)) return null; // "/work%2f" is no second address for /work
  const safe = normalize(decoded).replace(/^(\.\.(\/|\\|$))+/, '');
  const parts = safe.split(/[\\/]+/).filter(Boolean);
  if (decoded.includes('\0') || parts.some((p, i) => p.startsWith('.') && !(i === 0 && p === '.well-known'))) return null;
  if (parts.length === 1 && INTERNAL.has(parts[0]!)) return null;
  const abs = resolve(root, `.${sep}${extname(safe) ? safe : join(safe, 'index.html')}`);
  if (abs !== root && !abs.startsWith(root + sep)) return null;
  return existsSync(abs) && statSync(abs).isFile() ? abs : null;
}

/** One address for one page: "/work/index.html" is "/work", and "/index.html" is "/". */
export function withoutIndexFile(pathname: string): string {
  return pathname.endsWith('/index.html') ? pathname.slice(0, -'/index.html'.length) || '/' : pathname;
}

/**
 * Where a moved address is sent. A visitor on "www." goes to the site's own domain in the same
 * hop. An entry of the redirect register that names another website is left as it is.
 */
export function movedTo(target: string, search: string, siteOrigin: string | null): string {
  return `${siteOrigin && target.startsWith('/') ? siteOrigin : ''}${target}${search}`;
}

/** Changes when the file does. Each encoding of a file has its own, as each is a different run of bytes. */
export function etagOf(stat: { size: number; mtimeMs: number }, encoding?: string | null): string {
  return `"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}${encoding ? `-${encoding}` : ''}"`;
}

/** Last-Modified counts whole seconds. */
const seconds = (mtimeMs: number) => Math.floor(mtimeMs / 1000) * 1000;
const header = (v: string | string[] | undefined) => (Array.isArray(v) ? v.join(', ') : v ?? '').trim();

/** True when the visitor's own copy is still the current one, so it need not be sent again. */
export function notModified(headers: Record<string, string | string[] | undefined>, etag: string, mtimeMs: number): boolean {
  const none = header(headers['if-none-match']);
  if (none) return none === '*' || none.split(',').some((t) => t.trim().replace(/^W\//, '') === etag);
  const since = Date.parse(header(headers['if-modified-since']));
  return Number.isFinite(since) && seconds(mtimeMs) <= since;
}

/**
 * A part of a file may be added to what the visitor already has only if the file is still the
 * same one. Without If-Range nothing is claimed; with it, the tag or the date must match exactly.
 */
export function rangeStillValid(headers: Record<string, string | string[] | undefined>, etag: string, mtimeMs: number): boolean {
  const given = header(headers['if-range']);
  if (!given) return true;
  if (given.startsWith('"') || given.startsWith('W/')) return given === etag;
  return Date.parse(given) === seconds(mtimeMs);
}

/**
 * The part of a file a Range header asks for: "bytes=0-99", "bytes=100-" or "bytes=-100" (the
 * last hundred). Returns null when the header is to be ignored and the whole file sent (another
 * unit, several parts at once, not a range at all), and 'unsatisfiable' when it lies beyond the end.
 */
export function parseRange(value: string | undefined, size: number): { start: number; end: number } | 'unsatisfiable' | null {
  const m = /^bytes=(\d*)-(\d*)$/.exec((value ?? '').trim());
  if (!m || (m[1] === '' && m[2] === '')) return null;
  if (m[1] === '') {
    const last = Number(m[2]);
    return last === 0 || size === 0 ? 'unsatisfiable' : { start: Math.max(0, size - last), end: size - 1 };
  }
  const start = Number(m[1]);
  const end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  if (m[2] !== '' && Number(m[2]) < start) return null;
  return start >= size ? 'unsatisfiable' : { start, end };
}
