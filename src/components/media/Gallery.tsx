import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { ArrowLeft, ArrowRight, Expand, X } from 'lucide-react';
import type { ImageId } from '@/content/media.generated';
import { images } from '@/content/media.generated';
import { useScrollLock } from '@/lib/hooks';
import { cn } from '@/lib/cn';
import { withStop } from '@/lib/format';
import { Icon } from '@/lib/icon';
import { project, rubberband, Spring, VelocityTracker } from '@/lib/spring';
import { ResponsiveImage } from './ResponsiveImage';

export type GalleryItem = { image: ImageId; caption: string };

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/**
 * Case-study gallery with a fluid, accessible viewer on the native <dialog>.
 *  - Swipe sideways to move between images: 1:1 tracking from the grab point,
 *    momentum projection on release, rubber-banding at the first/last image.
 *  - Swipe down to dismiss, with the backdrop fading as the image follows the finger.
 *  - Every animation is a critically damped spring that starts from the current
 *    on-screen value and inherits release velocity, so it can be interrupted.
 *  - Two fingers enlarge the image as on any page; one finger then moves around it.
 *  - A board on its own is never drawn narrower than it stands in the page: where the screen
 *    is too low for all of it, it scrolls up and down instead of being swiped.
 *  - In a set, the picture keeps at least half of the room (all of it in a very low window, as
 *    when the page is enlarged four times): a caption that no longer fits is then scrolled to.
 *  - Keyboard: ←/→ move, Escape closes; focus returns to the opening thumbnail;
 *    position is announced. Reduced motion: no springs, instant changes.
 */
export function Gallery({ items, label, single = false, aspect = '16 / 10', parallax = !single }: { items: GalleryItem[]; label: string; /** One full-width image at its own proportions (e.g. a storyboard), never cropped. */ single?: boolean; /** Thumbnail frame; “16 / 9” shows film frames and storyboard sheets whole. */ aspect?: string; /** Thumbnails arrive with depth (motion.css). Off for boards, which are there to be read. */ parallax?: boolean }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const scrimRef = useRef<HTMLDivElement>(null);
  const triggerRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const openerIndex = useRef<number | null>(null);
  const [index, setIndex] = useState<number | null>(null);
  const indexRef = useRef(0);
  const width = useRef(0);
  const height = useRef(0);
  const [zoomed, setZoomed] = useState(false);
  const [scrolls, setScrolls] = useState(false);
  const isOpen = index !== null;
  useScrollLock(isOpen);

  // Two independent springs: horizontal position of the track, vertical dismiss offset.
  const xSpring = useRef<Spring | null>(null);
  const ySpring = useRef<Spring | null>(null);
  const apply = useCallback(() => {
    const x = xSpring.current?.value ?? 0;
    const y = ySpring.current?.value ?? 0;
    if (trackRef.current) trackRef.current.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    if (scrimRef.current) scrimRef.current.style.opacity = String(Math.max(0.15, 1 - Math.abs(y) / (height.current * 0.9 || 1)));
  }, []);
  useIsoLayoutEffect(() => {
    xSpring.current = new Spring(0, apply);
    ySpring.current = new Spring(0, apply);
    return () => { xSpring.current?.stop(); ySpring.current?.stop(); };
  }, [apply]);

  const measure = useCallback(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    width.current = vp.clientWidth;
    height.current = vp.clientHeight;
    const board = trackRef.current?.children[single ? 0 : indexRef.current];
    setScrolls(Boolean(board && board.scrollHeight > board.clientHeight + 1));
  }, [single]);

  const goTo = useCallback((i: number, velocity?: number) => {
    const clamped = Math.max(0, Math.min(items.length - 1, i));
    indexRef.current = clamped;
    setIndex(clamped);
    xSpring.current!.to(-clamped * width.current, { velocity, damping: 1, response: 0.38 });
  }, [items.length]);

  const open = (i: number) => {
    openerIndex.current = i;
    indexRef.current = i;
    setIndex(i);
    dialogRef.current?.showModal();
  };
  const close = useCallback(() => dialogRef.current?.close(), []);

  // Position the track instantly when the viewer opens or the viewport resizes.
  useIsoLayoutEffect(() => {
    if (index === null) return;
    measure();
    xSpring.current!.set(-indexRef.current * width.current);
    ySpring.current!.set(0);
    const onResize = () => { measure(); xSpring.current!.set(-indexRef.current * width.current); };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [index === null, measure]);

  // Captions differ in length: whether this picture's one fits is looked at again for each.
  useIsoLayoutEffect(() => { if (index !== null) measure(); }, [index, measure]);

  // A picture that scrolls takes the keyboard focus, to be scrolled with the keys. When ← or →
  // is pressed on it, it leaves the view and can hold no focus there (inert): the focus would
  // fall out of the viewer, and the keys with it. It goes along instead: to the next picture
  // if that one scrolls too, else to the viewer itself.
  const followFocus = useRef(false);
  useEffect(() => {
    if (index === null) { followFocus.current = false; return; }
    if (!followFocus.current) return;
    const figure = trackRef.current?.children[single ? 0 : index];
    (figure instanceof HTMLElement && figure.hasAttribute('tabindex') ? figure : dialogRef.current)?.focus({ preventScroll: true });
  }, [index, scrolls, single]);

  // While the visitor has zoomed in, the browser moves around the image and the swipes rest.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!isOpen || !vv) return;
    const onZoom = () => setZoomed(vv.scale > 1.01);
    onZoom();
    vv.addEventListener('resize', onZoom);
    return () => vv.removeEventListener('resize', onZoom);
  }, [isOpen]);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    const onClose = () => {
      setIndex(null);
      const i = openerIndex.current;
      requestAnimationFrame(() => { if (i !== null) triggerRefs.current[i]?.focus(); });
    };
    dlg.addEventListener('close', onClose);
    return () => dlg.removeEventListener('close', onClose);
  }, []);

  // ---- Gesture: detect axis after 10 px of travel, then track 1:1 ----
  const gesture = useRef<{ id: number; startX: number; startY: number; baseX: number; axis: 'x' | 'y' | null; tracker: VelocityTracker } | null>(null);
  /** Back to rest from wherever the image is: a touch that went nowhere, or that became a zoom. */
  const settle = () => {
    gesture.current = null;
    xSpring.current!.to(-indexRef.current * width.current);
    ySpring.current!.to(0);
  };
  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (zoomed || scrolls) return; // the browser moves the image
    if (!e.isPrimary) { settle(); return; } // a second finger starts a zoom, not a swipe
    if ((e.target as HTMLElement).closest('button, a')) return;
    // Grab mid-flight: continue from the presentation value, never the target.
    xSpring.current!.stop();
    ySpring.current!.stop();
    const tracker = new VelocityTracker();
    tracker.add(e.clientX, e.clientY, e.timeStamp);
    gesture.current = { id: e.pointerId, startX: e.clientX, startY: e.clientY, baseX: xSpring.current!.value, axis: null, tracker };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;
    g.tracker.add(e.clientX, e.clientY, e.timeStamp);
    if (!g.axis) {
      if (Math.hypot(dx, dy) < 10) return; // hysteresis before committing to a direction
      g.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    }
    if (g.axis === 'x') {
      const min = -(items.length - 1) * width.current;
      let x = g.baseX + dx;
      if (x > 0) x = rubberband(x, width.current);
      else if (x < min) x = min - rubberband(min - x, width.current);
      xSpring.current!.set(x);
    } else {
      ySpring.current!.set(dy > 0 ? dy : -rubberband(-dy, height.current));
    }
  };
  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    gesture.current = null;
    const v = g.tracker.velocity(e.timeStamp);
    if (g.axis === 'x') {
      // Project where the flick is going, then snap to the nearest image from there (±1 per gesture).
      const projected = xSpring.current!.value + project(v.x);
      const nearest = Math.round(-projected / (width.current || 1));
      const from = indexRef.current;
      goTo(Math.max(from - 1, Math.min(from + 1, nearest)), v.x);
    } else if (g.axis === 'y') {
      const projected = ySpring.current!.value + project(v.y);
      if (projected > height.current * 0.35) {
        ySpring.current!.to(height.current, { velocity: v.y, response: 0.3, onRest: close });
      } else {
        ySpring.current!.to(0, { velocity: v.y });
      }
    } else {
      settle();
    }
  };
  const onPointerCancel = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (gesture.current?.id === e.pointerId) settle();
  };

  const current = index === null ? null : items[index];

  return (
    <div>
      <ul role="list" className={single ? 'grid grid-cols-1' : 'grid grid-cols-1 gap-6 md:grid-cols-2'} aria-label={label}>
        {items.map((item, i) => (
          <li key={item.image}>
            <figure>
              <button
                ref={(el) => { triggerRefs.current[i] = el; }}
                type="button"
                onClick={() => open(i)}
                className="group relative block w-full text-left"
                aria-label={`Open image ${i + 1} of ${items.length}: ${item.caption}`}
              >
                <ResponsiveImage id={item.image} sizes={single ? '(min-width: 1440px) 1440px, 100vw' : '(min-width: 768px) 50vw, 100vw'} aspect={single ? undefined : aspect} decorative parallax={parallax} />
                <span data-needs-js className="absolute right-3 top-3 inline-flex h-9 w-9 items-center justify-center bg-onyx/85 text-ivory opacity-100 transition-opacity md:opacity-0 md:group-hover:opacity-100 md:group-focus-visible:opacity-100 print:hidden">
                  <Icon as={Expand} size={16} />
                </span>
              </button>
              <figcaption className="t-caption text-2 mt-3">{single ? <>{withStop(item.caption)}<span data-needs-js> Select to open it full screen.</span></> : item.caption}</figcaption>
            </figure>
          </li>
        ))}
      </ul>

      <dialog
        ref={dialogRef}
        aria-label={`${label} — image viewer`}
        className="m-0 h-dvh max-h-none w-full max-w-none overflow-hidden bg-transparent p-0 text-ivory backdrop:bg-transparent"
        style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
          e.preventDefault();
          if (trackRef.current?.contains(document.activeElement)) followFocus.current = true;
          goTo(indexRef.current + (e.key === 'ArrowRight' ? 1 : -1));
        }}
        onFocus={(e) => { if ((e.target as HTMLElement).closest('button')) followFocus.current = false; }}
      >
        <div ref={scrimRef} aria-hidden="true" className="absolute inset-0 bg-onyx" />
        {current && index !== null ? (
          <div className="relative flex h-full flex-col">
            <div className="wv-container flex items-center justify-between gap-4 py-4 [@media(max-height:17.5rem)]:py-1">
              {/* A board on its own has nothing beside it: its name stands here, and the room goes to the board. */}
              <p className="t-meta min-w-0 text-platinum" aria-live="polite">{single ? current.caption : `Image ${index + 1} of ${items.length}`}</p>
              <button type="button" onClick={close} className="inline-flex min-h-11 items-center gap-2 px-2">
                <Icon as={X} size={20} />
                <span className="t-small">Close</span>
              </button>
            </div>
            <div
              ref={viewportRef}
              className={cn('relative min-h-0 flex-1 select-none overflow-hidden [container-type:size]', !scrolls && 'cursor-grab active:cursor-grabbing', zoomed ? 'touch-auto' : scrolls ? '[touch-action:pan-y_pinch-zoom]' : '[touch-action:pinch-zoom]')}
              onDragStart={(e) => e.preventDefault()} // else the browser drags a copy of the picture, and the swipe ends
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerCancel}
              data-testid="gallery-viewport"
            >
              <div ref={trackRef} className="flex h-full will-change-transform">
                {single ? items.map((item) => (
                  <figure key={item.image} className={cn('flex h-full w-full shrink-0 flex-col', scrolls ? 'overflow-y-auto overscroll-contain' : 'overflow-hidden')} tabIndex={scrolls ? 0 : undefined} role={scrolls ? 'group' : undefined} aria-label={scrolls ? item.caption : undefined}>
                    {/* As large as fits, and never narrower than in the page, where its column is at most --wv-max wide. */}
                    <div className="m-auto w-full shrink-0" style={{ width: `min(100cqw, max(var(--wv-max), 100cqh * ${images[item.image].width} / ${images[item.image].height}))` }}>
                      <ResponsiveImage id={item.image} sizes="100vw" className="!bg-transparent" />
                    </div>
                  </figure>
                )) : items.map((item, i) => (
                  <figure
                    key={item.image}
                    className={cn('flex h-full w-full shrink-0 flex-col items-center gap-4 px-[var(--wv-margin)]', scrolls && i === index ? 'overflow-y-auto overscroll-contain' : 'overflow-hidden')}
                    aria-hidden={i !== index}
                    inert={i !== index}
                    tabIndex={scrolls && i === index ? 0 : undefined}
                    role={scrolls && i === index ? 'group' : undefined}
                    aria-label={scrolls && i === index ? item.caption : undefined}
                  >
                    {/* The picture takes what the caption leaves, and never less than half the room. */}
                    <div className="relative min-h-[50cqh] w-full max-w-6xl flex-1 [@media(max-height:17.5rem)]:min-h-[100cqh]">
                      <ResponsiveImage id={item.image} sizes="100vw" fit="contain" className="h-full !bg-transparent" aspect="auto" />
                    </div>
                    <figcaption className="t-small text-platinum max-w-[70ch] text-center">{item.caption}</figcaption>
                  </figure>
                ))}
              </div>
            </div>
            {single ? null : <div className="wv-container flex items-center justify-between gap-4 py-5 [@media(max-height:17.5rem)]:py-1">
              {/* aria-disabled, not disabled: a disabled button drops the focus, and the arrow keys with it. */}
              <button type="button" onClick={() => goTo(index - 1)} aria-disabled={index === 0} className="inline-flex min-h-11 items-center gap-2 px-2 aria-disabled:cursor-not-allowed aria-disabled:opacity-40">
                <Icon as={ArrowLeft} size={20} /> <span className="t-small">Previous</span>
              </button>
              {/* Where the picture scrolls, a touch moves the picture and swipes rest: the line would promise what is off. */}
              {scrolls ? null : <p className="t-caption text-platinum hidden sm:block">Swipe or use the arrow keys · swipe down to close</p>}
              <button type="button" onClick={() => goTo(index + 1)} aria-disabled={index === items.length - 1} className="inline-flex min-h-11 items-center gap-2 px-2 aria-disabled:cursor-not-allowed aria-disabled:opacity-40">
                <span className="t-small">Next</span> <Icon as={ArrowRight} size={20} />
              </button>
            </div>}
          </div>
        ) : null}
      </dialog>
    </div>
  );
}
export const galleryImageAlt = (id: ImageId) => images[id].alt;
