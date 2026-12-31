import { describe, expect, it } from 'vitest';
import { tidyPath } from '@/app/address';
import { isMissingCode } from '@/app/recover';

describe('page addresses', () => {
  it.each([
    ['/', '/'], ['/work', '/work'], ['/work/', '/work'], ['//', '/'], ['///', '/'], ['//work', '/work'], ['/work//my-backyard', '/work/my-backyard'],
    ['/index.html', '/'], ['/work/index.html', '/work'], ['//work//index.html', '/work'], ['/work/index.html/', '/work/index.html'],
    ['/work/my-index.html', '/work/my-index.html'], ['/404.html', '/404.html'],
  ])('%s is %s', (from, to) => {
    expect(tidyPath(from)).toBe(to);
  });
});

describe('a page whose code is gone after an update', () => {
  it.each([
    ['Chrome and Edge', 'Failed to fetch dynamically imported module: https://weamazevisionary.com/assets/WorkPage-x.js'],
    ['Firefox', 'error loading dynamically imported module: https://weamazevisionary.com/assets/WorkPage-x.js'],
    ['Safari', 'Importing a module script failed.'],
    ['Vite, for a stylesheet', 'Unable to preload CSS for /assets/WorkPage-x.css'],
  ])('is recognised in %s', (_, message) => {
    expect(isMissingCode(new Error(message))).toBe(true);
  });
  it('is not confused with a fault in the page itself', () => {
    expect(isMissingCode(new TypeError("Cannot read properties of undefined (reading 'title')"))).toBe(false);
  });
});
