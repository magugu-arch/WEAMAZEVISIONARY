/**
 * Parallax fallback for browsers without CSS scroll timelines.
 *
 * The primary implementation is pure CSS (src/styles/motion.css): compositor-driven
 * `animation-timeline` on [data-parallax-layer] and [data-parallax-text], which needs no script.
 * This fallback (Firefox 155 uses it) reproduces it with one passive scroll listener and one rAF per
 * frame, and only where it cannot hurt: precise-pointer devices, motion allowed.
 * Touch devices without scroll timelines stay static rather than risk jitter
 * during momentum scrolling (V10 §12).
 */
const REDUCED = '(prefers-reduced-motion: reduce)';
const FINE = '(hover: hover) and (pointer: fine)';

export function supportsScrollTimeline(): boolean {
  return typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('animation-timeline: view()');
}

/**
 * Progress of a frame through the viewport, by the CSS range names: 'cover' (first pixel in →
 * last pixel out), 'entry' (first pixel in → as much on screen as fits) and 'exit' (the reverse).
 */
export function frameProgress(top: number, height: number, viewport: number, range: 'cover' | 'entry' | 'exit'): number {
  const fits = Math.min(height, viewport);
  const p = range === 'cover' ? (viewport - top) / (viewport + height) : range === 'entry' ? (viewport - top) / fits : 1 - (top + height) / fits;
  return Math.min(1, Math.max(0, p));
}

/**
 * How far a picture stands from its place, in px. It slides in from −depth while its frame
 * arrives, rests while the frame is whole on screen, and slides on to +depth as it leaves.
 * Never more than the part of the frame that is off screen, so no edge of it shows.
 */
export function pictureOffset(top: number, height: number, viewport: number, depth: number): number {
  const short = 1 - frameProgress(top, height, viewport, 'entry');
  const gone = frameProgress(top, height, viewport, 'exit');
  return (gone * gone - short * short) * depth;
}

/** The parts of the screen, from its lower edge and from the header, over which text moves (motion.css). */
export const TEXT_ARRIVES = 0.4;
export const TEXT_LEAVES = 0.22;
/** How much faster than the page a page's opening lines leave: --wv-text-lead. */
export const TEXT_LEAD = 0.14;

/**
 * How far a piece of text stands from its place, in px, by where the top of it is on the
 * screen: from +arrive at the lower edge, through 0, to −leave at the header. It never
 * decreases from the top of the screen to the bottom, so no line can move over another.
 */
export function textOffset(top: number, viewport: number, header: number, arrive: number, leave: number): number {
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  const short = 1 - clamp((viewport - top) / (TEXT_ARRIVES * viewport));
  const gone = clamp(1 - (top - header) / (TEXT_LEAVES * viewport));
  return short * short * arrive - gone * gone * leave;
}

/** Everything the text rules in motion.css move, and whether it moves as part of a page's opening block. */
function movingText(root: ParentNode): { el: HTMLElement; opens: boolean; hero: boolean }[] {
  const children = (kind: string) => Array.from(root.querySelectorAll<HTMLElement>(`[data-parallax-text="${kind}"] > :not([data-still])`));
  return [
    ...Array.from(root.querySelectorAll<HTMLElement>('[data-parallax-text="self"]'), (el) => ({ el, opens: false, hero: false })),
    ...['group', 'first'].flatMap(children).map((el) => ({ el, opens: false, hero: false })),
    ...children('lead').map((el) => ({ el, opens: true, hero: false })),
    ...children('hero').map((el) => ({ el, opens: false, hero: true })),
  ];
}

export function initParallaxFallback(root: Document | HTMLElement = document): () => void {
  if (typeof window === 'undefined' || supportsScrollTimeline()) return () => {};
  if (window.matchMedia(REDUCED).matches || !window.matchMedia(FINE).matches) return () => {};
  if (!('IntersectionObserver' in window) || !('ResizeObserver' in window)) return () => {};

  const frames = new WeakSet<HTMLElement>(); // those being watched
  const visible = new Set<HTMLElement>(); // picture and motif layers on the screen
  const shift = new WeakMap<HTMLElement, number>(); // where the script has put each piece of text
  /**
   * The page was painted, at rest, before this script started, so nothing may hop when it does.
   * The motion comes in over the first fifth of a screen that is scrolled, by the same share for
   * everything: what is level stays level, and no line can close up on another.
   */
  let from: number | null = null;
  let share = 0;
  const wide = window.matchMedia('(min-width: 64rem)');
  let raf = 0;

  const readPx = (el: Element, name: string, basis: number) => {
    const v = getComputedStyle(el).getPropertyValue(name).trim();
    if (v.endsWith('%')) return (parseFloat(v) / 100) * basis;
    return parseFloat(v) || 0;
  };

  const movePictures = (vh: number) => {
    for (const layer of visible) {
      const frame = layer.closest<HTMLElement>('[data-parallax-frame]');
      if (!frame) continue;
      const kind = layer.dataset.parallaxLayer ?? 'media';
      // A picture's own window, which in a rail is not the frame.
      const r = (kind === 'media' ? layer.parentElement ?? frame : frame).getBoundingClientRect();
      const y = kind === 'media' ? pictureOffset(r.top, r.height, vh, readPx(layer, '--wv-depth', r.height))
        : kind === 'hero' ? frameProgress(r.top, r.height, vh, 'exit') * readPx(layer, '--wv-hero-shift', layer.offsetHeight)
        : (frameProgress(r.top, r.height, vh, 'cover') * 2 - 1) * readPx(layer, '--wv-parallax', r.height);
      layer.style.translate = `0 ${(y * share).toFixed(2)}px`;
    }
  };

  /** Text is looked up each time, because some of it is added or replaced after the page opens (the time zone line, filtered projects). */
  const moveText = (vh: number) => {
    const header = readPx(document.documentElement, '--wv-header-h', 0);
    // Every position is read before any is written: one layout. `top` is its place in that layout.
    const near = movingText(root)
      .map((t) => ({ ...t, box: t.el.getBoundingClientRect() }))
      .map((t) => ({ ...t, top: t.box.top - (shift.get(t.el) ?? 0) }))
      .filter((t) => t.top + t.box.height > -vh && t.top < 2 * vh);
    const next = near.map(({ el, opens, hero, top }) => {
      if (opens || (hero && wide.matches)) {
        const start = el.closest('[data-parallax-lead]')?.getBoundingClientRect().top ?? 0;
        return [el, -Math.min(1, Math.max(0, -start / vh)) * TEXT_LEAD * vh * readPx(el, '--wv-share', 0)] as const;
      }
      return [el, textOffset(top, vh, header, readPx(el, '--wv-text-in', 0), readPx(el, '--wv-text-out', 0))] as const;
    });
    for (const [el, whole] of next) {
      const y = whole * share;
      shift.set(el, Number(y.toFixed(2)));
      el.style.translate = Math.abs(y) < 0.005 ? '' : `0 ${y.toFixed(2)}px`;
    }
  };

  const update = () => {
    raf = 0;
    from ??= window.scrollY;
    share = Math.max(share, Math.min(1, Math.abs(window.scrollY - from) / (window.innerHeight / 5)));
    movePictures(window.innerHeight);
    moveText(window.innerHeight);
  };
  const schedule = () => { if (!raf) raf = requestAnimationFrame(update); };

  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      for (const layer of (e.target as HTMLElement).querySelectorAll<HTMLElement>('[data-parallax-layer]')) {
        if (e.isIntersecting) visible.add(layer); else visible.delete(layer);
      }
    }
    schedule();
  }, { rootMargin: '10% 0px' });
  const watchFrames = () => {
    for (const layer of root.querySelectorAll<HTMLElement>('[data-parallax-layer]')) {
      const frame = layer.closest<HTMLElement>('[data-parallax-frame]');
      if (!frame || frames.has(frame)) continue;
      frames.add(frame);
      io.observe(frame);
    }
  };
  watchFrames();

  // A filter, an opened answer or a late font moves things without any scrolling. The script itself
  // only writes `translate`, which neither of these reports, so it cannot set itself off.
  const added = new MutationObserver(() => { watchFrames(); schedule(); });
  added.observe(root, { childList: true, subtree: true });
  const resized = new ResizeObserver(schedule);
  resized.observe(document.body);

  update();

  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule, { passive: true });
  return () => {
    io.disconnect();
    added.disconnect();
    resized.disconnect();
    window.removeEventListener('scroll', schedule);
    window.removeEventListener('resize', schedule);
    if (raf) cancelAnimationFrame(raf);
    for (const l of root.querySelectorAll<HTMLElement>('[data-parallax-layer]')) l.style.translate = '';
    for (const { el } of movingText(root)) el.style.translate = '';
  };
}
