import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ScrollMemory from '@/lib/scroll-memory';

/** The places Back and Forward return to, at the moments only a slow device or a quick visitor meets. */
type Entry = { pathname: string; hash: string; state: Record<string, unknown> | null };
const win = { scrollY: 0, location: { pathname: '', hash: '' }, history: { state: null as Entry['state'], replaceState: (s: Entry['state']) => { win.history.state = s; } }, onscroll: undefined as (() => void) | undefined, addEventListener: (_: string, f: () => void) => { win.onscroll = f; }, removeEventListener: () => { win.onscroll = undefined; } };
const goTo = (e: Entry) => { win.location = { pathname: e.pathname, hash: e.hash }; win.history.state = e.state; };
const places = () => win.history.state?.wvPlaces as Record<string, number> | undefined;
const page = (pathname: string, hash = '') => ({ pathname, hash });
let memory: typeof ScrollMemory;

beforeEach(async () => {
  win.scrollY = 0; win.onscroll = undefined;
  vi.stubGlobal('window', win);
  vi.resetModules();
  memory = await import('@/lib/scroll-memory');
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('the place a visitor left', () => {
  it('is known when the only scroll came before the site began to listen', () => {
    goTo({ ...page('/work'), state: { idx: 0 } });
    memory.noteOpening(); memory.arrive(page('/work')); memory.settle();
    win.scrollY = 1500; // scrolled, and announced, here
    memory.rememberPlaces();
    goTo({ ...page('/studio'), state: { key: 'b', idx: 1 } });
    memory.arrive(page('/studio')); memory.settle();
    expect(places()).toEqual({ 'entry-0': 1500, b: 1500 }); // the new page has not been scrolled by this test
    goTo({ ...page('/work'), state: { idx: 0 } });
    expect(memory.arrive(page('/work'))).toBe(1500);
  });

  it('is not overwritten by the page after it, when Back is pressed before the site has started', () => {
    // A refresh of the second page; its entry holds the places of both.
    goTo({ ...page('/work/my-backyard'), state: { key: 'b', idx: 1, wvPlaces: { 'entry-0': 1700, b: 40 } } });
    memory.noteOpening();
    goTo({ ...page('/work'), state: { idx: 0 } }); // Back: the address moves at once, the page does not
    expect(memory.arrive(page('/work/my-backyard'))).toBeUndefined();
    memory.settle(); memory.rememberPlaces();
    win.scrollY = 300; win.onscroll!(); // and the visitor scrolls the page that is still on screen
    expect(memory.arrive(page('/work'))).toBe(1700);
  });

  it('is not taken from the first page by a #section entry that was refreshed', () => {
    // The visit began on /insights (entry 0, left at 500). An article was opened, then a section from
    // its contents list: a plain #link, named by this module. On a refresh there the router numbers it 0 too.
    goTo({ ...page('/insights/an-article', '#questions'), state: { wvEntry: 'link-1', idx: 0, wvPlaces: { 'entry-0': 500, b: 0, 'link-1': 2231 } } });
    memory.noteOpening();
    expect(memory.arrive(page('/insights/an-article', '#questions'))).toBe(2231);
    memory.settle(); memory.rememberPlaces();
    win.scrollY = 2531; win.onscroll!();
    goTo({ ...page('/insights'), state: { idx: 0 } });
    expect(memory.arrive(page('/insights'))).toBe(500);
  });

  it('is kept apart for two sections of one page', () => {
    goTo({ ...page('/approach', '#rights'), state: { key: 'c', idx: 2, wvPlaces: { a: 10, c: 900 } } });
    memory.noteOpening();
    goTo({ ...page('/approach'), state: { key: 'a', idx: 0 } });
    memory.arrive(page('/approach', '#rights')); memory.settle(); win.scrollY = 900; memory.rememberPlaces();
    expect(memory.arrive(page('/approach'))).toBe(10);
  });
});
