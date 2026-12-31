import { StatusLabel } from '@/components/ui/StatusLabel';
import { TextLink } from '@/components/ui/TextLink';
import type { Project } from '@/content/types';
import { ProjectFilmPlayer } from './ProjectFilmPlayer';

/**
 * The short film in the Work list, billed like a film across the full width: the picture and
 * one Gold call to watch it there and then, beside its title, its premise and who made it. On
 * a phone the picture comes first, so the invitation is the first thing a thumb reaches.
 */
export function FilmFeature({ project }: { project: Project }) {
  const { film, release } = project;
  if (!film || !release) return null;
  return (
    <article aria-labelledby="film-feature-title" className="grid gap-8 lg:grid-cols-12 lg:items-center lg:gap-10">
      <div className="lg:col-span-8">
        <ProjectFilmPlayer film={film} invitation="Watch the film" textVersions="Captions are in the player. The script and a written description of every shot are on the film’s page." />
      </div>
      <div className="lg:col-span-4" data-parallax-text="group" data-parallax-near="">
        <StatusLabel status={project.status} />
        <h2 id="film-feature-title" className="t-display-2 mt-6">{project.title}</h2>
        <p className="t-body-lg mt-5 max-w-[44ch]">{release.logline}</p>
        <dl className="mt-8 border-t border-rule">
          {[
            { label: 'A film by', value: project.credits[0]!.name },
            { label: 'From the story by', value: release.author },
            { label: 'Short film', value: release.facts },
          ].map((r) => (
            <div key={r.label} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-b border-rule py-3">
              <dt className="t-small text-2">{r.label}</dt>
              <dd>{r.value}</dd>
            </div>
          ))}
        </dl>
        <TextLink to={`/work/${project.slug}`} className="mt-6">Story, script and full credits</TextLink>
      </div>
    </article>
  );
}
