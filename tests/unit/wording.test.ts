import { describe, expect, it } from 'vitest';
import { projectSteps } from '@shared/enquiry';
import { legalPages } from '@/content/legal';
import { projects, publishableProjects } from '@/content/projects';
import { services } from '@/content/services';
import { collaboration } from '@/content/pages';
import { copyrightYears, publicEmail, settings } from '@/content/settings';
import { midSentence } from '@/lib/format';
import { resolveMeta } from '@/lib/seo';

/** What the site says and accepts, held to what is true. */
describe('wording that must stay true', () => {
  it('keeps abbreviations as they are inside a sentence', () => {
    const said = services.map((s) => midSentence(s.shortName));
    expect(said).toContain('AI solutions');
    expect(said).toContain('3D & motion');
    expect(said).toContain('creative studio');
    for (const [i, s] of services.entries()) for (const word of s.shortName.split(' ')) if (!/^[A-Z][a-z]+$/.test(word)) expect(said[i]).toContain(word);
  });

  it('the Work page’s description names every label its pieces carry', () => {
    const text = resolveMeta('/work').description.toLowerCase();
    for (const p of publishableProjects(projects, 'production')) expect(text, p.slug).toContain(p.status.replace(/-/g, ' '));
  });

  it('no page promises a choice of times while online scheduling is not connected', () => {
    // The studio proposes a time by email. "Times are shown" would promise a calendar to pick from.
    const shown = /times? (is |are )?(always )?shown/i;
    expect(resolveMeta('/book-a-call').description).not.toMatch(shown);
    expect(collaboration.intro).not.toMatch(shown); // Home, Studio, Approach and the one-page edition
    expect(collaboration.localTimeNote).not.toMatch(shown); // under "Your time zone" on the home page
    expect(settings.workingModel).not.toMatch(shown);
  });

  it('the footer gives the year of first publication, then the year of the build once that is later', () => {
    expect(copyrightYears(2026)).toBe('2026');
    expect(copyrightYears(2027)).toBe('2026–2027');
    expect(copyrightYears(2031)).toBe('2026–2031');
    expect(copyrightYears(2025)).toBe('2026'); // a wrong clock on the build machine never puts an earlier year first
    expect(copyrightYears()).toBe('2026'); // unit tests have no build: the first year alone
  });

  const said = (slug: string) => legalPages.find((p) => p.slug === slug)!.body;
  it('the privacy notice says which requests reach the studio’s inbox: all of them', () => {
    const body = said('privacy');
    const where = body[body.findIndex((b) => 'id' in b && b.id === 'where') + 1] as { text: string };
    for (const kind of [/project briefs/i, /call requests/i, /contact page/i]) expect(where.text).toMatch(kind);
    expect(where.text).toContain(publicEmail()!);
  });
  it('the cookie notice names every draft the forms keep', () => {
    const list = said('cookies').flatMap((b) => ('items' in b ? b.items : []));
    expect(list.filter((x) => x.includes('session storage')).map((x) => x.split(' (')[0])).toEqual(['Project brief draft', 'Contact request draft', 'Call request draft']);
  });
});

describe('phone numbers as people write them', () => {
  const ok = (phone: string) => projectSteps.contact.shape.phone.safeParse(phone).success;
  it.each(['(082) 555 1234', '(555) 123-4567', '+(27) 82 555 1234', '(+27) 82 555 1234', '+ 27 82 555 1234', '+27 (0)82 555 1234', '082 555 1234', '+1 (555) 123-4567', '+27825551234', ''])('accepts %j', (n) => expect(ok(n)).toBe(true));
  it.each(['abc', '+', '()', '12345', '(((123456', '+27 82 call me', 'call me'])('refuses %j', (n) => expect(ok(n)).toBe(false));
});
