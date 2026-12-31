import { useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router';
import { RotateCcw } from 'lucide-react';
import { Container, Section } from '@/components/layout/Section';
import { ButtonLink } from '@/components/ui/Button';
import { STATUS_DESCRIPTIONS, STATUS_LABELS } from '@/components/ui/StatusLabel';
import { publishedProjects } from '@/content/projects';
import { serviceIndex as publishedServices } from '@/content/serviceIndex';
import type { ProjectStatus } from '@/content/types';
import { track } from '@/lib/analytics';
import { Icon } from '@/lib/icon';
import { cn } from '@/lib/cn';
import { useHydrated } from '@/lib/hooks';
import { CtaBand } from '../shared/CtaBand';
import { ProjectCard } from '../shared/ProjectCard';
import { PageHeader } from '../shared/PageHeader';
import { FilmFeature } from './FilmFeature';

const STATUSES = Object.keys(STATUS_LABELS) as ProjectStatus[];
/** The first project opens the page, above the filters, and stays there when a filter is on, so the list leaves it out. */
const [lead, second, ...others] = publishedProjects;
/** Then the second project and the short film, each across the full width, and the rest in pairs. */
const shortFilm = others.find((p) => p.release && p.film);
const wide = [second, shortFilm].filter((p) => p !== undefined);
const unfiltered = [...wide, ...others.filter((p) => p !== shortFilm)];

/** Work index with keyboard-accessible filters, URL state, announced counts and an empty state (V11.03). */
export default function WorkPage() {
  const [params, setParams] = useSearchParams();
  // The prerendered page is the full list, so the first render is too; then the address decides.
  const ready = useHydrated();
  const service = ready ? params.get('service') : null;
  const status = ready ? params.get('status') as ProjectStatus | null : null;
  const results = useMemo(
    () => publishedProjects.filter((p) => (!service || p.services.includes(service as never)) && (!status || p.status === status)),
    [service, status],
  );
  const filtered = Boolean(service || status);
  const below = results.filter((p) => p !== lead);
  // The same order with a filter on, so a film that is playing stays where it is and plays on.
  // A filter that only the first project matches still shows it in the list, not an empty space.
  const cards = below.length ? unfiltered.filter((p) => below.includes(p)) : results;
  const servicesWithWork = publishedServices.filter((s) => publishedProjects.some((p) => p.services.includes(s.slug)));
  const set = (key: 'service' | 'status', value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: true, state: { stay: true } });
    const count = publishedProjects.filter((p) => {
      const sv = key === 'service' ? value : service;
      const st = key === 'status' ? value : status;
      return (!sv || p.services.includes(sv as never)) && (!st || p.status === st);
    }).length;
    track({ name: 'work_filter_change', props: { filter_type: key, filter_value: value ?? 'all', result_count: count } });
  };
  const everything = useRef<HTMLButtonElement>(null);
  const reset = () => {
    setParams(new URLSearchParams(), { replace: true, state: { stay: true } });
    everything.current?.focus(); // the button pressed is about to go: focus stays with the filters
  };
  const chip = (active: boolean, disabled = false) =>
    cn('t-small inline-flex min-h-11 flex-wrap items-center gap-x-2 border px-4 py-2 text-left transition-colors', active ? 'border-ivory bg-ivory text-onyx' : 'border-rule-strong hover:border-ivory', disabled && 'cursor-not-allowed opacity-40 hover:border-rule-strong');

  return (
    <>
      <PageHeader
        crumbs={[{ label: 'Home', to: '/' }, { label: 'Work', to: '/work' }]}
        eyebrow="Work"
        title="Selected work"
        intro="Every project is labelled so you know exactly what you are looking at: client work published with permission, a concept created by the studio, or a demonstration of how we would approach a type of work."
      />
      {lead ? (
        <Section spacing="none" className="pb-20 md:pb-28">
          <Container><ProjectCard project={lead} variant="featured" headingLevel={2} priority /></Container>
        </Section>
      ) : null}
      <Section spacing="tight" className="pt-0 md:pt-0">
        <Container>
          <div className="border-y border-rule py-6" role="group" aria-labelledby="filter-title" data-needs-js>
            <h2 id="filter-title" className="sr-only">Filter work</h2>
            <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:gap-12">
              <fieldset className="min-w-0">
                <legend className="t-label text-2 mb-3">Capability</legend>
                <div className="flex flex-wrap gap-2">
                  <button ref={everything} type="button" aria-pressed={!service} className={chip(!service)} onClick={() => set('service', null)}>All</button>
                  {servicesWithWork.map((s) => (
                    <button key={s.slug} type="button" aria-pressed={service === s.slug} className={chip(service === s.slug)} onClick={() => set('service', service === s.slug ? null : s.slug)}>
                      {s.shortName}
                    </button>
                  ))}
                </div>
              </fieldset>
              <fieldset className="min-w-0">
                <legend className="t-label text-2 mb-3">Label</legend>
                <div className="flex flex-wrap gap-2">
                  <button type="button" aria-pressed={!status} className={chip(!status)} onClick={() => set('status', null)}>All</button>
                  {STATUSES.map((st) => {
                    const count = publishedProjects.filter((p) => p.status === st).length;
                    return (
                      <button key={st} type="button" aria-pressed={status === st} disabled={count === 0} className={chip(status === st, count === 0)} onClick={() => set('status', status === st ? null : st)} title={STATUS_DESCRIPTIONS[st]}>
                        {STATUS_LABELS[st]} <span className="t-meta">({count})</span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            </div>
            <div className="mt-6 flex flex-wrap items-center justify-between gap-x-4">
              {/* The words wrap before the button does; at a very large text size the button takes a line of its own. */}
              <p className="t-meta text-2 min-w-0 flex-1 basis-40" aria-live="polite" aria-atomic="true">
                Showing {results.length} of {publishedProjects.length} {publishedProjects.length === 1 ? 'project' : 'projects'}{below.length && below.length < results.length ? ', including the one above' : ''}
              </p>
              {filtered ? (
                <button type="button" onClick={reset} className="t-small inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap underline-offset-4 hover:underline">
                  <Icon as={RotateCcw} size={16} /> Clear filters
                </button>
              ) : null}
            </div>
          </div>

          {results.length ? (
            // Not an anchor for the browser: on a refresh it returns to the visitor's place in the full
            // list, and must not follow a card from there when the filter in the address shortens it.
            <ul role="list" className="mt-16 grid gap-x-6 gap-y-20 [overflow-anchor:none] lg:grid-cols-2">
              {cards.map((p) => {
                // The film keeps its width, and so its player, whatever the filter.
                const full = p === shortFilm || (!filtered && wide.includes(p));
                return (
                  <li key={p.slug} className={cn(full && 'lg:col-span-2')}>
                    {p === shortFilm ? <FilmFeature project={p} /> : <ProjectCard project={p} variant={full ? 'featured' : 'standard'} headingLevel={2} />}
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="mt-16 max-w-xl border border-rule p-8">
              <h2 className="t-h3">No work matches these filters yet.</h2>
              <p className="text-2 mt-3">Clear the filters to see everything, or tell us about your project and we will show you relevant thinking in a conversation.</p>
              <div className="mt-6 flex flex-wrap gap-3">
                <button type="button" onClick={reset} className="inline-flex min-h-12 items-center border border-rule-strong px-6 font-medium">Clear filters</button>
                <ButtonLink to="/start-a-project" variant="secondary">Start a Project</ButtonLink>
              </div>
            </div>
          )}

          <dl className="mt-24 grid gap-6 border-t border-rule pt-10 md:grid-cols-2 lg:grid-cols-4">
            {STATUSES.map((st) => (
              <div key={st}>
                <dt className="t-label">{STATUS_LABELS[st]}</dt>
                <dd className="t-small text-2 mt-2">{STATUS_DESCRIPTIONS[st]}</dd>
              </div>
            ))}
          </dl>
        </Container>
      </Section>
      <CtaBand />
    </>
  );
}
