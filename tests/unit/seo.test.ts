import { existsSync, readdirSync, readFileSync } from 'node:fs';
// @ts-expect-error -- plain ES module used by the build (scripts/prerender.mjs)
import { internalParts } from '../../scripts/internal-notes.mjs';
import { describe, expect, it } from 'vitest';
import { llmsTxt, organizationLd, publicRoutes, renderHead, resolveMeta, sitemapRoutes } from '@/lib/seo';
import { services } from '@/content/services';
import { serviceIndex } from '@/content/serviceIndex';
import { projects, publishableProjects, publishedProjects } from '@/content/projects';
import { legalPages } from '@/content/legal';
import { settings } from '@/content/settings';
import { images } from '@/content/media.generated';
import permissionRecord from '../../scripts/permission-notes.json';

/** The studio's internal record of why each piece may be shown. Never part of the website. */
const permissionNotes: Record<string, string> = permissionRecord.notes;

describe('route metadata', () => {
  it('gives every public route a unique title and description', () => {
    const metas = publicRoutes().map((r) => resolveMeta(r));
    expect(metas.every((m) => m.status === 200)).toBe(true);
    expect(new Set(metas.map((m) => m.title)).size).toBe(metas.length);
    expect(new Set(metas.map((m) => m.description)).size).toBe(metas.length);
    for (const m of metas) {
      // Short enough to show in full in search results: about 60 characters for a title
      // and 160 for a description before Google and Bing cut them off with "…".
      expect(m.title.length, m.title).toBeLessThanOrEqual(60);
      expect(m.description.length).toBeGreaterThan(50);
      expect(m.description.length, m.path).toBeLessThanOrEqual(160);
    }
  });

  it('returns 404 metadata for unknown and unpublished slugs', () => {
    expect(resolveMeta('/services/not-a-service').status).toBe(404);
    expect(resolveMeta('/work/nope').status).toBe(404);
    expect(resolveMeta('/insights/nope').status).toBe(404);
    expect(resolveMeta('/random').noindex).toBe(true);
  });

  it('a page that is not there gives no address as its own', () => {
    const head = renderHead(resolveMeta('/__not-found__'));
    expect(head).not.toContain('__not-found__');
    expect(head).not.toMatch(/rel="canonical"|og:url/);
    expect(head).toContain('noindex, nofollow');
    // A real page keeps both.
    const real = renderHead(resolveMeta('/work'));
    expect(real).toContain('<link rel="canonical" href="https://weamazevisionary.com/work" />');
    expect(real).toContain('<meta property="og:url" content="https://weamazevisionary.com/work" />');
  });

  it('keeps staging builds noindex', () => {
    expect(resolveMeta('/').noindex).toBe(true);
    expect(renderHead(resolveMeta('/'))).toContain('noindex, nofollow');
  });

  it('excludes unapproved legal drafts, private and system routes from the sitemap', () => {
    const map = sitemapRoutes();
    for (const l of legalPages.filter((p) => !p.approved)) expect(map).not.toContain(`/${l.slug}`);
    expect(map).not.toContain('/system');
    expect(map).not.toContain('/book-a-call/manage');
    expect(map).toContain('/services/ai-creative-studio');
  });

  it('emits factual Organization schema only (no address, rating or unverified profiles)', () => {
    const ld = organizationLd();
    expect(ld).not.toHaveProperty('address');
    expect(ld).not.toHaveProperty('aggregateRating');
    expect(ld).not.toHaveProperty('telephone');
    if (!settings.contactEmail.verified) expect(ld).not.toHaveProperty('email');
    if (!settings.social.length) expect(ld).not.toHaveProperty('sameAs');
  });

  it('escapes JSON-LD so content cannot break out of the script tag', () => {
    expect(renderHead({ ...resolveMeta('/'), jsonLd: [{ x: '</script><script>alert(1)</script>' }] })).not.toContain('</script><script>');
  });
});

describe('content integrity', () => {
  const CI_NAMES = ['AI Creative Studio', 'AI Presentations & Pitch Decks', 'Websites & Digital Experiences', 'Apps & Digital Products', 'AI Solutions & Automation', '3D, Animation & Motion Design', 'Brand Strategy & Creative Direction', 'Digital Innovation & Technology'];
  it('uses the exact eight CI service names, in order, in both indexes', () => {
    expect(services.sort((a, b) => a.order - b.order).map((s) => s.name)).toEqual(CI_NAMES);
    expect(serviceIndex.map((s) => s.name)).toEqual(CI_NAMES);
    expect(serviceIndex.map((s) => s.descriptor)).toEqual(services.map((s) => s.descriptor));
  });
  it('labels every project and never publishes client work without permission in production', () => {
    for (const p of projects) {
      expect(['client-work', 'studio-concept', 'capability-demonstration', 'confidential']).toContain(p.status);
      if (p.outcome) expect(p.outcome.source.length).toBeGreaterThan(0);
    }
    const production = publishableProjects(projects, 'production');
    expect(production.every((p) => !(p.status === 'client-work' || p.permission.thirdParty) || p.permission.publicationApproved)).toBe(true);
    // Unapproved client work, and work featuring another company's brand, is visible only in staging previews.
    const pending = projects.filter((p) => (p.status === 'client-work' || p.permission.thirdParty) && !p.permission.publicationApproved);
    for (const p of pending) {
      expect(production).not.toContain(p);
      expect(publishableProjects(projects, 'staging')).toContain(p);
    }
  });
  it('film case studies carry captions, a shot list and a script source note, and add no claims', () => {
    for (const p of projects.filter((x) => x.film)) {
      const f = p.film!;
      // Search engines are told each film's own date, never one date for all of them.
      // A real calendar day, in any year, and not one that has yet to come.
      expect(f.uploadDate).toMatch(/^\d{4}-\d\d-\d\d$/);
      expect(new Date(`${f.uploadDate}T00:00:00Z`).toISOString().slice(0, 10)).toBe(f.uploadDate);
      expect(f.uploadDate <= new Date(Date.now() + 86_400_000).toISOString().slice(0, 10), f.uploadDate).toBe(true); // a day's grace for time zones ahead of UTC
      if (publishableProjects(projects, 'production').includes(p)) {
        const video = resolveMeta(`/work/${p.slug}`).jsonLd.find((x) => (x as { '@type'?: string })['@type'] === 'VideoObject') as { uploadDate?: string } | undefined;
        expect(video?.uploadDate, p.slug).toBe(f.uploadDate);
      }
      expect(f.script.length).toBeGreaterThan(0);
      expect(f.shots[0]!.start).toBe(0);
      for (let i = 1; i < f.shots.length; i++) expect(f.shots[i]!.start).toBe(f.shots[i - 1]!.end);
      expect(f.shots[f.shots.length - 1]!.end).toBeCloseTo(f.durationSec, 1);
      // Where the script comes from is for readers; the check against the final mix is the studio's own to-do.
      expect(f.scriptNote.length).toBeGreaterThan(20);
      expect(f.scriptNote).not.toMatch(/to be checked/i);
      expect(p.outcome).toBeNull();
      if (!p.release) expect(p.year).toBeUndefined(); // not stated by the owner, so not shown
      expect(JSON.stringify(p).toLowerCase()).not.toMatch(/\baward|\broi\b|increase[ds]? (sales|revenue)|\d+ ?%/);
    }
  });
  it('keeps one internal permission note for each project, outside everything a browser is sent', () => {
    expect(Object.keys(permissionNotes).sort()).toEqual(projects.map((p) => p.slug).sort());
    for (const note of Object.values(permissionNotes)) expect(note.length).toBeGreaterThan(40);
    // The content the pages are built from carries the yes or no only, and none of the notes' words.
    const sent = JSON.stringify(projects);
    for (const p of projects) expect(Object.keys(p.permission).filter((k) => k !== 'publicationApproved' && k !== 'thirdParty'), p.slug).toEqual([]);
    for (const note of Object.values(permissionNotes)) for (const part of internalParts(note) as string[]) expect(sent, part).not.toContain(part);
    expect(sent).not.toMatch(/\bB-\d\d\b|still to confirm/i);
    // Nothing the site is built from reads the record.
    const reads = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? reads(`${dir}/${e.name}`) : /\.(ts|tsx)$/.test(e.name) && readFileSync(`${dir}/${e.name}`, 'utf8').includes('permission-notes') ? [`${dir}/${e.name}`] : []));
    expect([...reads('src'), ...reads('shared'), ...reads('server')].filter((f) => f !== 'src/content/types.ts')).toEqual([]);
  });
  it('a speculative film featuring a named fragrance says what it is, and is published only with the brand owner’s permission', () => {
    const f = projects.find((p) => p.slug === 'a-world-of-her-own')!;
    expect(f.status).toBe('capability-demonstration'); // not a commission
    expect(f.permission).toMatchObject({ publicationApproved: true, thirdParty: true });
    expect(permissionNotes['a-world-of-her-own']).toMatch(/16 November 2026.*permission/);
    expect(publishableProjects(projects, 'production')).toContain(f);
    expect(f.note?.text).toMatch(/published with the permission of the brand’s owner\. It was not commissioned by them\./);
    expect(f.feature?.image).toBe('herown-character-board'); // the character board, shown with the storyboard
    expect(f.credits.map((c) => c.role)).not.toContain('Client');
    expect(f.film?.script.at(-1)?.line).toBe('A World of Her Own.');
    // Only what the film and storyboard show: no fragrance notes, no 4K claim for a 1080p film.
    expect(JSON.stringify(f).toLowerCase()).not.toMatch(/\b4k\b|top notes?|heart notes?|base notes?|peach|freesia|vanilla|commissioned by boss/);
  });
  it('a client’s website is shown with permission, an honest note and no claims', () => {
    const p = projects.find((x) => x.slug === 'paul-mnisi-the-culture-connector')!;
    expect(p.status).toBe('client-work');
    expect(p.permission).toMatchObject({ publicationApproved: true });
    expect(permissionNotes[p.slug]).toMatch(/31 December 2026.*agreed/);
    // The owner's order: DigitFMS opens the list and the home page, then this website.
    expect(publishableProjects(projects, 'production').slice(0, 3).map((x) => x.slug)).toEqual(['digitfms-nothing-moves-unseen', p.slug, 'miss-rhee-beauty-the-space-of-restoration']);
    expect(p.link?.url).toBe('https://paulmnisi.com/');
    expect(p.credits).toEqual([{ role: 'Website strategy, design and build', name: 'WeAmaze Visionary' }, { role: 'Client', name: 'Paul Mnisi' }]);
    expect(p.outcome).toBeNull();
    expect(p.note?.text).toMatch(/staged, not real events/); // as Paul’s own site says
    expect(JSON.stringify(p).toLowerCase()).not.toMatch(/\baward|\broi\b|increase[ds]?|\d+ ?%|listeners reached/);
    const pictures = [p.heroImage, p.feature!.image, ...p.gallery.map((g) => g.image)];
    expect(pictures).toHaveLength(8);
    for (const id of pictures) for (const w of images[id].widths) for (const ext of ['avif', 'webp', 'jpg']) expect(existsSync(`public/images/${id}-${w}.${ext}`), `${id}-${w}.${ext}`).toBe(true);
  });
  it('the short film’s captions and descriptions say exactly what its page says, scene by scene', () => {
    const p = projects.find((x) => x.slug === 'if-bugs-were-men')!;
    const { film, release } = p;
    // Scenes cover the whole film in order, and no line or shot straddles a scene.
    expect(release!.scenes[0]!.start).toBe(0);
    expect(release!.scenes.at(-1)!.end).toBeCloseTo(film!.durationSec, 1);
    release!.scenes.slice(1).forEach((s, i) => expect(s.start).toBe(release!.scenes[i]!.end));
    for (const x of [...film!.script, ...film!.shots]) {
      expect(x.end).toBeGreaterThan(x.start);
      expect(release!.scenes.some((s) => x.start >= s.start && x.end <= s.end + 0.01), JSON.stringify(x)).toBe(true);
    }
    const cues = (kind: string) => readFileSync(`public/video/bugs-${kind}.vtt`, 'utf8').split('\n\n').slice(1).filter((c) => c.trim()).map((c) => {
      const [time, ...text] = c.trim().split('\n');
      const [a, b] = time!.split(' --> ').map((t) => Math.round(t.split(':').reduce((s, n) => s * 60 + Number(n), 0) * 1000) / 1000);
      return { start: a, end: b, text: text.join(' ') };
    });
    expect(cues('captions')).toEqual(film!.script.map((l) => ({ start: l.start, end: l.end, text: l.line })));
    expect(cues('description')).toEqual(film!.shots.map((s) => ({ start: s.start, end: s.end, text: `${s.title.replace(/([^.!?…])$/, '$1.')} ${s.description}` })));
  });
  it('the short film credits its source and claims no audience or client', () => {
    const v = resolveMeta('/work/if-bugs-were-men').jsonLd.find((x) => x['@type'] === 'VideoObject')!;
    expect(v.isBasedOn).toMatchObject({ '@type': 'ShortStory', author: { name: 'Casey ‘Kid’ Motsisi' } });
    expect(v).not.toHaveProperty('isFamilyFriendly');
    for (const url of v.thumbnailUrl as string[]) expect(existsSync(`public${new URL(url).pathname}`), url).toBe(true);
  });
  it('the studio’s own brand film is a Studio Concept with no words, and keeps gold for the brand', () => {
    const f = projects.find((p) => p.slug === 'the-form-of-whats-next')!;
    expect(f.status).toBe('studio-concept');
    expect(f.permission.thirdParty).toBeUndefined();
    expect(publishableProjects(projects, 'production')).toContain(f);
    expect(f.film?.durationSec).toBeCloseTo(60.32, 1);
    // No dialogue: every caption is a bracketed sound cue.
    for (const l of f.film!.script) expect(l.line).toMatch(/^\[.+\]$/);
    expect(f.film!.shots.at(-1)?.description).toMatch(/turns gold/);
    // Only what the film and storyboard show: no results, clients or claims (the internal permission note aside).
    expect(JSON.stringify({ ...f, permission: undefined }).toLowerCase()).not.toMatch(/\baward|\bclient\b|\broi\b|\b4k\b|\d+ ?%/);
  });
  it('contains no banned claims in service copy', () => {
    // One question names such a claim in order to answer "no": it is taken out first, and then each phrase is looked for by itself.
    const asked = 'can you guarantee first place on google';
    const all = JSON.stringify(services).toLowerCase();
    expect(all).toContain(asked);
    const text = all.replaceAll(asked, '');
    for (const banned of ['best in the world', 'award-winning', 'guaranteed results', 'first place on google', 'cutting-edge', 'revolutionary', 'game-changing']) {
      expect(text, banned).not.toContain(banned);
    }
  });
});

describe('discoverability for search engines and AI assistants', () => {
  it('the Organization names what the studio does, its service catalogue and how to reach it', () => {
    const ld = organizationLd() as unknown as { knowsAbout: string[]; hasOfferCatalog: { itemListElement: { itemOffered: { name: string } }[] }; contactPoint: { email: string } };
    expect(ld.knowsAbout).toHaveLength(8);
    expect(ld.hasOfferCatalog.itemListElement).toHaveLength(8);
    expect(ld.hasOfferCatalog.itemListElement[0]!.itemOffered.name).toBe('AI Creative Studio');
    expect(ld.contactPoint.email).toBe(settings.contactEmail.value);
    expect(ld).not.toHaveProperty('address'); // no unconfirmed facts
    expect(ld).not.toHaveProperty('aggregateRating');
  });
  it('service pages link the Service to the Organization and carry their visible questions as FAQPage', () => {
    type Node = { '@type': string; provider?: { '@id': string }; mainEntity?: { name: string }[] };
    for (const s of services) {
      const ld = resolveMeta(`/services/${s.slug}`).jsonLd as unknown as Node[];
      const svc = ld.find((x) => x['@type'] === 'Service')!;
      expect(svc.provider!['@id']).toMatch(/\/#organization$/);
      const faq = ld.find((x) => x['@type'] === 'FAQPage');
      expect(faq?.mainEntity!.map((q) => q.name)).toEqual(s.faqs.map((f) => f.question));
    }
  });
  it('llms.txt lists every service and only the work this build publishes, from the same words as the pages', () => {
    const txt = llmsTxt();
    expect(txt.startsWith('# WeAmaze Visionary\n\n> ')).toBe(true);
    for (const s of services) expect(txt).toContain(`[${s.name}](`);
    const work = txt.split('## Work\n')[1]!.split('\n\n')[0]!.split('\n');
    expect(work).toHaveLength(publishedProjects.length);
    for (const p of projects.filter((x) => !publishedProjects.includes(x))) expect(txt).not.toContain(p.title);
    expect(txt).not.toMatch(/\bR ?\d{3}|\d+ ?%|guarantee|best in/i);
  });
});
