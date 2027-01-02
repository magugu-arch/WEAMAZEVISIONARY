import { useEffect, useId, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { Play } from 'lucide-react';
import { images } from '@/content/media.generated';
import type { ProjectFilm } from '@/content/types';
import { RETRY_AFTER } from '@/components/media/usePictureRetry';
import { buttonClass } from '@/components/ui/Button';
import { track } from '@/lib/analytics';
import { cn } from '@/lib/cn';
import { spokenDuration } from '@/lib/format';
import { Icon } from '@/lib/icon';

/** Largest JPEG derivative up to 1536 px wide, for the video poster. */
function posterUrl(film: ProjectFilm) {
  const img = images[film.poster];
  const widths = img.widths as readonly number[];
  const w = [...widths].reverse().find((x) => x <= 1536) ?? widths[0];
  return `/images/${img.id}-${w}.jpg`;
}

/**
 * A film says nothing when its cover fails to arrive, so the cover is also asked for here, and again when that
 * fails. Once there it is given to the film anew, and laid behind it: Safari takes the cover away on play, before
 * there is anything of the film to show.
 */
function useCover(film: RefObject<HTMLVideoElement | null>, url: string) {
  useEffect(() => {
    const v = film.current;
    if (!v) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let tries = 0;
    let marks = 0;
    let shown = v.readyState >= 2; // the film itself is showing
    const img = new Image();
    const ask = (address: string) => { img.removeAttribute('src'); img.src = address; };
    const askAgain = () => ask(`${url}?again=${++marks}`); // an address of its own, as in usePictureRetry
    const uncover = () => { shown = true; v.style.background = ''; };
    img.onload = () => {
      if (shown) return;
      const address = img.getAttribute('src') ?? url;
      v.style.background = `url("${address}") center/contain no-repeat`;
      v.removeAttribute('poster');
      v.setAttribute('poster', address);
    };
    img.onerror = () => {
      const wait = RETRY_AFTER[tries++];
      if (wait !== undefined) timer = setTimeout(askAgain, wait);
    };
    const again = () => { if (!img.naturalWidth) { clearTimeout(timer); tries = 0; askAgain(); } };
    ask(url);
    v.addEventListener('loadeddata', uncover);
    window.addEventListener('online', again);
    return () => {
      clearTimeout(timer);
      img.onload = img.onerror = null;
      v.removeEventListener('loadeddata', uncover);
      window.removeEventListener('online', again);
    };
  }, [film, url]);
}

/**
 * A case-study film, inline, with sound on play (the visitor starts it; it never autoplays).
 * Native controls are present from the first paint, so it works before and without script;
 * a large Play control sits centred over the poster until the film first starts, clear of
 * the native control bar. Nothing of the film loads before play (preload="none").
 * Captions (the voice-over) and a descriptions track are attached; the same words appear
 * as text in the script and scene list beside the storyboard.
 *
 * With an `invitation` (the short film, on the Work page and its own) the picture stays clear: once script runs, the
 * native bar waits until the film starts, the whole picture starts it, and one Gold control
 * sits in the lower left, off the character's face at every size. Before script, and without
 * it, only the native bar is there, so nothing covers a control that works. Safari gets the
 * same for every film: its native controls include a round start button of their own, in the
 * middle of the picture, which would lie behind Play film.
 */
type Props = {
  film: ProjectFilm;
  /** A Gold call to watch, in these words, in place of the quiet Play control (the short film). */
  invitation?: string;
  /** Where captions and other text versions of the film are, shown under it. */
  textVersions?: string;
};

export function ProjectFilmPlayer({ film, invitation, textVersions = 'Captions and a visual description are available in the player.' }: Props) {
  const ref = useRef<HTMLVideoElement>(null);
  const [started, setStarted] = useState(false);
  const [scripted, setScripted] = useState(false);
  const [safari, setSafari] = useState(false);
  const holdsBar = Boolean(invitation) || safari;
  useEffect(() => {
    const v = ref.current;
    /* eslint-disable react-hooks/set-state-in-effect -- browser-only state, read once after hydration */
    if (v && (!v.paused || v.currentTime > 0)) setStarted(true); // started from the native bar before script ran
    setScripted(true);
    setSafari(navigator.vendor.startsWith('Apple')); // every browser on an iPhone, and Safari on a Mac
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);
  useCover(ref, posterUrl(film));
  // The button leaves when the film starts, so the player takes its place in the keyboard order.
  const fromButton = useRef(false);
  useEffect(() => {
    if (started && fromButton.current) ref.current?.focus({ preventScroll: true });
  }, [started]);
  const descId = useId();
  const play = () => {
    const v = ref.current;
    if (!v) return;
    fromButton.current = true;
    void v.play().catch(() => setStarted(true)); // hand over to the native controls
  };
  return (
    <figure>
      <div className="relative aspect-video w-full max-w-full bg-black">
        <video
          ref={ref}
          className={cn('absolute inset-0 h-full w-full', holdsBar && !started && 'cursor-pointer')}
          controls={!holdsBar || !scripted || started}
          tabIndex={started ? 0 : holdsBar && scripted ? -1 : undefined} // without its bar it can do nothing yet: the button is the stop
          onClick={holdsBar && !started ? play : undefined}
          playsInline
          preload="none"
          poster={posterUrl(film)}
          aria-label={`${film.title}, ${film.durationLabel}`}
          aria-describedby={descId}
          onPlay={() => {
            if (!started) track({ name: 'film_open', props: { source_route: window.location.pathname } });
            setStarted(true);
          }}
          onEnded={() => track({ name: 'film_complete', props: { source_route: window.location.pathname } })}
        >
          <source src={`/video/${film.key}-720p.webm`} type='video/webm; codecs="vp9, opus"' />
          <source src={`/video/${film.key}-720p.mp4`} type="video/mp4" />
          <track kind="captions" src={`/video/${film.key}-captions.vtt`} srcLang="en" label="English" />
          <track kind="descriptions" src={`/video/${film.key}-description.vtt`} srcLang="en" label="Visual description" />
        </video>
        {!started && (!invitation || scripted) ? (
          <button
            type="button"
            data-needs-js
            onClick={play}
            className={cn(
              'print:hidden', // on paper it would lie over the picture and start nothing
              invitation
                ? cn('absolute! bottom-4 left-4 max-w-[calc(100%-2rem)]! md:bottom-6 md:left-6 md:max-w-[calc(100%-3rem)]!', buttonClass('primary'))
                : 't-small absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 inline-flex min-h-12 items-center gap-3 border border-[color-mix(in_srgb,var(--color-ivory)_35%,transparent)] bg-[color-mix(in_srgb,var(--color-onyx)_82%,transparent)] px-5 font-medium text-ivory backdrop-blur-sm transition-[border-color,scale] duration-150 hover:border-ivory active:scale-[0.97] active:duration-0',
            )}
          >
            <Icon as={Play} size={18} />
            <span>{invitation ?? 'Play film'}</span>
            <span aria-hidden="true" className={cn('t-meta', !invitation && 'text-[color-mix(in_srgb,var(--color-ivory)_78%,transparent)]')}>{film.durationLabel}</span>
            <span className="sr-only">, {spokenDuration(film.durationLabel)}, with sound</span>
          </button>
        ) : null}
      </div>
      <figcaption id={descId} className="t-caption text-2 mt-3">
        {film.format}. {film.sound} {textVersions}
      </figcaption>
    </figure>
  );
}
