import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * The address rules for Hostinger web hosting (deploy/hostinger-static/htaccess.template).
 * Their order matters: LiteSpeed adds a slash to a folder's address by itself, so a folder
 * must be answered before the rule that removes trailing slashes, or the two redirect to each
 * other for ever (found on the live site, 20 November 2026). The behaviour itself is tested
 * in a browser by tests/e2e-hostinger.
 */
const template = readFileSync(new URL('../../deploy/hostinger-static/htaccess.template', import.meta.url), 'utf8');
const rules = template.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('Rewrite'));
const at = (needle: string) => rules.findIndex((l) => l.includes(needle));

describe('Hostinger web hosting address rules', () => {
  it('answers a folder with no page before the trailing-slash redirect, and never redirects it', () => {
    const folder = at('/__not-found');
    const slash = at('R=301,L,NE]');
    expect(folder).toBeGreaterThan(-1);
    expect(rules[folder]).toBe('RewriteRule ^ /__not-found [L]');
    expect(rules[folder - 2]).toBe('RewriteCond %{REQUEST_FILENAME} -d');
    expect(rules[folder - 1]).toBe('RewriteCond %{REQUEST_FILENAME}/index.html !-f');
    const stripSlash = rules.findIndex((l) => l === 'RewriteRule ^ /%1 [R=301,L,NE]');
    expect(stripSlash).toBeGreaterThan(folder);
    expect(slash).toBeLessThan(folder); // before it: www to the bare domain, and index.html to its page
    expect(rules[slash]).toContain('https://%1%{REQUEST_URI}');
    expect(rules.slice(0, folder).filter((l) => l.includes('R=301'))).toHaveLength(2);
  });

  it('gives /work/index.html one redirect to /work, and only when a visitor asks for that spelling', () => {
    const rule = at('index\\.html$ /$1');
    const [, pattern, to] = rules[rule]!.split(' ');
    const target = (path: string) => { const m = new RegExp(pattern!).exec(path); return m && to!.replace('$1', m[1] ?? ''); };
    expect(target('index.html')).toBe('/');
    expect(target('work/index.html')).toBe('/work');
    expect(target('services/ai-creative-studio/index.html')).toBe('/services/ai-creative-studio');
    expect(target('work/my-index.html')).toBeNull();
    const asked = new RegExp(rules[rule - 1]!.split(' ').slice(2).join(' '));
    expect(asked.test('GET /work/index.html HTTP/1.1')).toBe(true);
    expect(asked.test('GET /index.html?utm=1 HTTP/1.1')).toBe(true);
    expect(asked.test('GET /work HTTP/1.1')).toBe(false); // served from index.html, never redirected
    expect(asked.test('GET /work?from=/index.html HTTP/1.1')).toBe(false);
  });

  it('names UTF-8 for text files where Hostinger applies it', () => {
    expect(template).toMatch(/<FilesMatch "\\\.txt\$">\n\s+Header set Content-Type "text\/plain; charset=utf-8"/);
  });

  it('sends the forms to the PHP program before any page rule', () => {
    expect(at('api/index.php [L]')).toBeLessThan(at('/__not-found'));
  });

  it('caches by file type in this one file: a week for images and films, a year for what lives in /assets', () => {
    const rule = (maxAge: string) => (template.match(new RegExp(`<FilesMatch "\\\\\\.\\(([a-z0-9|]+)\\)\\$">\\n\\s+Header set Cache-Control "public, max-age=${maxAge}`)) ?? [])[1]?.split('|') ?? [];
    const week = rule('604800');
    const year = rule('31536000, immutable');
    expect(week).toEqual(expect.arrayContaining(['avif', 'webp', 'mp4', 'webm']));
    expect(year).toEqual(expect.arrayContaining(['js', 'css', 'woff', 'woff2']));
    // On LiteSpeed the rules go by file type whatever the folder, so no type may be in both.
    for (const type of year) expect(week).not.toContain(type);
  });

  it('sends the offline edition with its own policy in place of the site policy', () => {
    expect(template).toMatch(/<FilesMatch "weamaze-visionary\\\.html\$">\n\s+Header always set Content-Security-Policy "\{\{OFFLINE_CSP\}\}"/);
  });

  it('leaves no placeholder behind except the four the build fills in', () => {
    expect(template.match(/\{\{[A-Z_]+\}\}/g)).toEqual(['{{CSP}}', '{{REFERRER_POLICY}}', '{{PERMISSIONS_POLICY}}', '{{OFFLINE_CSP}}']);
  });
});
