import type { ReactNode } from 'react';
import { Breadcrumbs } from '@/components/navigation/Breadcrumbs';
import { Container, Section } from '@/components/layout/Section';
import { Gallery } from '@/components/media/Gallery';
import { ShareBar } from '@/components/ui/ShareBar';
import { StatusLabel, statusDescription } from '@/components/ui/StatusLabel';
import { TextLink } from '@/components/ui/TextLink';
import { publishedProjects } from '@/content/projects';
import type { Project, ProjectFilm, ShortFilmRelease } from '@/content/types';
import { withStop } from '@/lib/format';
import { CtaBand } from '../shared/CtaBand';
import { ProjectCard } from '../shared/ProjectCard';
import { ProjectFilmPlayer } from './ProjectFilmPlayer';

const tc = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Label and value rows, the way a film's credits and technical record are set. */
function Record({ rows }: { rows: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="border-t border-rule">
      {rows.map((r) => (
        <div key={r.label} className="grid gap-1 border-b border-rule py-3 sm:grid-cols-[10.5rem_1fr] sm:gap-6">
          <dt className="t-small text-2 sm:pt-0.5">{r.label}</dt>
          <dd>{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** One scene of the script: who speaks, what they say, and the shots it plays over. */
function Scene({ film, scene, index }: { film: ProjectFilm; scene: ShortFilmRelease['scenes'][number]; index: number }) {
  const within = (x: { start: number }) => x.start >= scene.start && x.start < scene.end;
  const lines = film.script.filter(within);
  return (
    <li className="border-b border-rule">
      {/* Native disclosure: works before and without script, and opens to in-page search. */}
      <details className="group" open={index === 0}>
        <summary className="flex min-h-14 cursor-pointer list-none items-center gap-4 py-4 [&::-webkit-details-marker]:hidden">
          <span className="t-meta text-2 w-24 shrink-0">{tc(scene.start)} to {tc(scene.end)}</span>
          <h3 className="t-h3 min-w-0 flex-1">{index + 1}. {scene.title}</h3>
          <span aria-hidden="true" className="inline-block text-2xl leading-none transition-transform duration-200 group-open:rotate-45 motion-reduce:transition-none">+</span>
        </summary>
        <div className="grid gap-10 pb-10 pt-2 lg:grid-cols-12 lg:gap-6">
          <div className="lg:col-span-6">
            <h4 className="t-label text-2">Script</h4>
            {lines.length ? (
              <ol role="list" className="mt-5 space-y-4">
                {lines.map((l, i) => {
                  const [, who, said] = /^([A-Z]+): (.+)$/.exec(l.line) ?? [];
                  // A speech is split where the actor pauses; the name is given once, as in a printed script.
                  const same = Boolean(who) && lines[i - 1]?.line.startsWith(`${who}: `);
                  return (
                    <li key={l.start} className="grid grid-cols-[3.25rem_1fr] gap-3">
                      <span className="t-meta text-2 pt-1">{tc(l.start)}</span>
                      {who ? <span className="t-body-lg">{same ? null : <span className="t-label block pb-1">{who}</span>}{said}</span> : <span className="text-2 pt-0.5">{l.line}</span>}
                    </li>
                  );
                })}
              </ol>
            ) : <p className="text-2 mt-5">No dialogue.</p>}
          </div>
          <div className="lg:col-span-5 lg:col-start-8">
            <h4 className="t-label text-2">Shot by shot</h4>
            <ol role="list" className="mt-5 border-t border-rule">
              {film.shots.filter(within).map((s) => (
                <li key={s.start} className="grid grid-cols-[3.25rem_1fr] gap-3 border-b border-rule py-3">
                  <span className="t-meta text-2 pt-0.5">{tc(s.start)}</span>
                  <span className="t-small"><span className="font-medium">{withStop(s.title)}</span> <span className="text-2">{s.description}</span></span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </details>
    </li>
  );
}

/**
 * A short film's own page, in the order a viewer wants it: the film, who made it and whose
 * story it is, what happens, the stills, the author and the book, then the storyboard and
 * the script for anyone who wants to look closer.
 */
export function ShortFilmPage({ project, film, release }: { project: Project; film: ProjectFilm; release: ShortFilmRelease }) {
  const { origin, storyboard } = release;
  const related = publishedProjects.filter((p) => p.slug !== project.slug).slice(0, 2);
  return (
    <>
      <header className="surface-dark" data-surface="dark" data-parallax-lead="">
        <div className="wv-container pb-12 pt-12 md:pt-20" data-parallax-text="lead">
          <Breadcrumbs items={[{ label: 'Home', to: '/' }, { label: 'Work', to: '/work' }, { label: project.title, to: `/work/${project.slug}` }]} />
          <div className="mt-10 flex flex-wrap items-center gap-4">
            <StatusLabel status={project.status} />
            <p className="t-small text-2">{statusDescription(project)}</p>
          </div>
          <h1 className="t-display-1 mt-8 max-w-[18ch]">{project.title}</h1>
          <p className="t-body-lg mt-8 max-w-[58ch]">{release.logline}</p>
          <p className="text-2 mt-3 max-w-[58ch]">{release.byline}</p>
        </div>
      </header>

      <div className="surface-dark">
        <div className="wv-container"><ProjectFilmPlayer film={film} invitation="Watch the film" textVersions="Captions are in the player. The script and a written description of every shot are below." /></div>
      </div>

      <Section labelledBy="credits-title">
        <Container>
          <h2 id="credits-title" className="t-display-2" data-parallax-text="self">Credits</h2>
          <div className="mt-12 grid gap-12 lg:grid-cols-2 lg:gap-16">
            <Record rows={[
              { label: 'Film', value: project.title },
              ...project.credits.map((c) => ({ label: c.role, value: c.name })),
              { label: 'Characters', value: <ul role="list" className="space-y-1">{release.characters.map((c) => <li key={c.name}>{c.name}, <span className="text-2">{c.part}</span></li>)}</ul> },
            ]} />
            <Record rows={release.record} />
          </div>
          <p className="t-small text-2 mt-10 max-w-[80ch]">{release.rights}</p>
        </Container>
      </Section>

      <Section surface="raised" labelledBy="story-title">
        <Container>
          <h2 id="story-title" className="t-display-2" data-parallax-text="self">The story</h2>
          <div className="mt-10 gap-16 space-y-5 lg:columns-2 lg:space-y-0">
            {release.synopsis.map((p) => <p key={p} className="t-body-lg break-inside-avoid lg:pb-5">{p}</p>)}
          </div>
          <p className="t-small text-2 mt-6 max-w-[70ch]">{release.synopsisNote}</p>
          <div className="mt-20 border-t border-rule pt-10"><h2 id="stills-title" className="t-h2 mb-10" data-parallax-text="self" data-parallax-near="">Stills from the film</h2></div>
          <Gallery items={project.gallery} label={`${project.title} stills`} aspect="16 / 9" />
        </Container>
      </Section>

      <Section surface="light" labelledBy="author-title">
        <Container>
          <h2 id="author-title" className="t-display-2 max-w-[24ch]" data-parallax-text="self">{origin.title}</h2>
          <div className="mt-12 grid gap-12 lg:grid-cols-12 lg:gap-6">
            <div className="space-y-5 lg:col-span-6">
              {origin.text.map((p) => <p key={p}>{p}</p>)}
            </div>
            <div className="lg:col-span-5 lg:col-start-8">
              <h3 className="t-h3 mb-5">The book</h3>
              <Record rows={origin.book} />
            </div>
          </div>
          <p className="t-small text-2 mt-12 max-w-[90ch]">
            Sources: {origin.sources.map((s, i) => (
              <span key={s.label}>{i ? '; ' : ''}{s.url ? <a href={s.url} rel="noopener" className="underline underline-offset-4">{s.label}</a> : s.label}</span>
            ))}.
          </p>
        </Container>
      </Section>

      <Section labelledBy="storyboard-title">
        <Container>
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between" data-parallax-text="group">
            <h2 id="storyboard-title" className="t-display-2">{storyboard.title}</h2>
            <p className="text-2 max-w-[52ch]">{storyboard.caption}</p>
          </div>
          <div className="mt-10"><Gallery items={storyboard.sheets} label={`${project.title} storyboard`} aspect="16 / 9" parallax={false} /></div>
        </Container>
      </Section>

      <Section surface="light" labelledBy="script-title">
        <Container>
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between" data-parallax-text="group">
            <h2 id="script-title" className="t-display-2">Script and shots</h2>
            <p className="t-small text-2 max-w-[60ch]">{film.scriptNote}</p>
          </div>
          <ol role="list" className="mt-10 border-t border-rule">
            {release.scenes.map((s, i) => <Scene key={s.title} film={film} scene={s} index={i} />)}
          </ol>
        </Container>
      </Section>

      <Section spacing="tight">
        <Container>
          <ShareBar title={`${project.title} — WeAmaze Visionary`} path={`/work/${project.slug}`} />
          {related.length ? (
            <div className="mt-24">
              <div className="flex items-end justify-between gap-6">
                <h2 className="t-h2" data-parallax-text="self">More work</h2>
                <TextLink to="/work" data-parallax-text="self">All work</TextLink>
              </div>
              <div className="mt-10 grid gap-16 lg:grid-cols-2 lg:gap-6">{related.map((p) => <ProjectCard key={p.slug} project={p} />)}</div>
            </div>
          ) : null}
        </Container>
      </Section>
      <CtaBand />
    </>
  );
}
