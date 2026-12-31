/**
 * Parallax fallback for browsers without CSS scroll timelines.
 *
 * The primary implementation is pure CSS (src/styles/motion.css): compositor-driven
 * `animation-timeline` on [data-parallax-layer] elements, which needs no script.
 * This fallback reproduces it with one passive scroll listener and one rAF per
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

export function initParallaxFallback(root: ParentNode = document): () => void {
  if (typeof window === 'undefined' || supportsScrollTimeline()) return () => {};
  if (window.matchMedia(REDUCED).matches || !window.matchMedia(FINE).matches) return () => {};
  if (!('IntersectionObserver' in window)) return () => {};

  const layers = Array.from(root.querySelectorAll<HTMLElement>('[data-parallax-layer]'));
  if (!layers.length) return () => {};
  const visible = new Set<HTMLElement>();
  let raf = 0;

  const readPx = (el: Element, name: string, basis: number) => {
    const v = getComputedStyle(el).getPropertyValue(name).trim();
    if (v.endsWith('%')) return (parseFloat(v) / 100) * basis;
    return parseFloat(v) || 0;
  };

  const update = () => {
    raf = 0;
    const vh = window.innerHeight;
    for (const layer of visible) {
      const frame = layer.closest<HTMLElement>('[data-parallax-frame]');
      if (!frame) continue;
      const kind = layer.dataset.parallaxLayer ?? 'media';
      // A picture's own window, which in a rail is not the frame.
      const r = (kind === 'media' ? layer.parentElement ?? frame : frame).getBoundingClientRect();
      const y = kind === 'media' ? pictureOffset(r.top, r.height, vh, readPx(layer, '--wv-depth', r.height))
        : kind === 'hero' ? frameProgress(r.top, r.height, vh, 'exit') * readPx(layer, '--wv-hero-shift', layer.offsetHeight)
        : (frameProgress(r.top, r.height, vh, 'cover') * 2 - 1) * readPx(layer, '--wv-parallax', r.height);
      layer.style.translate = `0 ${y.toFixed(2)}px`;
    }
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
  const frames = new Set(layers.map((l) => l.closest<HTMLElement>('[data-parallax-frame]')).filter((f): f is HTMLElement => Boolean(f)));
  for (const f of frames) io.observe(f);

  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule, { passive: true });
  return () => {
    io.disconnect();
    window.removeEventListener('scroll', schedule);
    window.removeEventListener('resize', schedule);
    if (raf) cancelAnimationFrame(raf);
    for (const l of layers) l.style.translate = '';
  };
}
