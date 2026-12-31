/**
 * The articles invite readers to the project builder and the booking page, which the one-page
 * editions do not have. There, those invitations lead to the page's own contact form, and the
 * few words that describe the missing pages are reworded. tests/unit/one-page.test.ts holds
 * each rewording to the article text, so an edited article fails a test instead of misleading.
 */
const WORDING: readonly (readonly [string, string])[] = [
  ['to brief us; our project builder asks these questions step by step, and “not sure yet”', 'to brief us, and “not sure yet”'],
  ['Ready? [Start a project brief](/start-a-project). It takes a few minutes, and you can go back and edit any answer before sending.', 'Ready? [Write to the studio](/start-a-project).'],
  ['[book a conversation](/book-a-call)', '[ask for a conversation](/book-a-call)'],
  ['[book a discovery call](/book-a-call) in your own time zone', '[ask for a discovery call](/book-a-call)'],
];

/** Pages of the site whose job is done by a section of the one-page editions. */
export const ON_THIS_PAGE: Readonly<Record<string, string>> = { '/start-a-project': '#next-steps', '/book-a-call': '#next-steps', '/contact': '#next-steps' };

export const onePageText = (text: string) => WORDING.reduce((t, [from, to]) => t.replace(from, to), text);
export const onePageWordingSources = WORDING.map(([from]) => from);

/** The scripts of five films still carry this reminder for the studio; it is not for readers here. */
export const withoutReminder = (note: string) => note.replace(' To be checked against the final mix.', '');
