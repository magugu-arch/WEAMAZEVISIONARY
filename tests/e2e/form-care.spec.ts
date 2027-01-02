import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/** The forms in less tidy circumstances: a wrong clock, a lost reply, a refresh, a change of mind, no JavaScript. */
const watch = (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
};

async function fillContact(page: Page, message: string) {
  await page.goto('/contact');
  await page.getByLabel('Your name').fill('Careful Visitor');
  await page.getByLabel(/^Email/).fill('careful@example.com');
  await page.getByLabel('Your request').fill(message);
  await page.getByRole('checkbox', { name: /I agree/ }).check({ force: true });
}

async function fillBrief(page: Page, channels = '') {
  await page.goto('/start-a-project?service=websites-digital-experiences');
  await expect(page.getByRole('checkbox', { name: /Websites & Digital Experiences/ })).toBeChecked();
  const next = () => page.getByRole('button', { name: 'Continue' }).click();
  await next();
  await page.getByRole('textbox', { name: /^Organisation/ }).fill('Example Studio Ltd');
  await page.getByLabel('Background and challenge').fill('We are relaunching our services and need a clearer website.');
  await next();
  await page.getByRole('checkbox', { name: 'Landing pages' }).check({ force: true });
  await page.getByLabel('Systems to integrate').fill('CRM');
  if (channels) await page.getByLabel('Channels or platforms').fill(channels);
  await next();
  await page.getByRole('radio', { name: 'Not sure yet' }).first().check({ force: true });
  await next();
  await page.getByLabel('Your name').fill('Careful Visitor');
  await page.getByLabel('Work email').fill('careful@example.com');
  await next();
  await expect(page.getByRole('heading', { name: 'Review your brief' })).toBeVisible();
}

for (const [name, viewport] of [['phone', { width: 390, height: 844 }], ['tablet', { width: 768, height: 1024 }], ['desktop', { width: 1440, height: 900 }]] as const) {
  test(`after a call request the confirmation is on screen, below the header (${name})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.route('**/api/booking/config', (r) => r.fulfill({ json: { mode: 'unavailable', provider: 'none', meetingTypes: [] } }));
    await page.goto('/book-a-call');
    const form = page.getByRole('form', { name: 'Call request' });
    await form.getByLabel('Your name').fill('n'.repeat(130));
    await expect(form.getByLabel('Your name')).toHaveValue('n'.repeat(120)); // stops at the limit, as on the other forms
    await form.getByLabel(/^Email/).fill('call@example.com');
    await form.getByRole('checkbox', { name: 'Weekday mornings' }).check({ force: true });
    await form.getByRole('checkbox', { name: /I agree/ }).check({ force: true });
    await form.getByRole('button', { name: 'Send call request' }).click();
    await expect(page.getByTestId('call-reference')).toBeVisible();
    await expect(page.locator('#call-done')).toBeFocused();
    await page.waitForTimeout(300);
    const box = (await page.locator('#call-done').boundingBox())!;
    const header = (await page.locator('header').first().boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(header.y + header.height);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
  });
}

for (const [name, shift] of [['ten minutes fast', 600_000], ['eight days slow', -8 * 24 * 3600_000]] as const) {
  test(`a visitor whose clock is ${name} can still send`, async ({ page }) => {
    await page.addInitScript((ms) => { const now = Date.now.bind(Date); Date.now = () => now() + ms; }, shift);
    await fillContact(page, 'Please call me about a launch film.');
    await page.getByRole('button', { name: 'Send request' }).click();
    await expect(page.getByTestId('contact-reference')).toHaveText(/^WV-MSG-/);
  });
}

test('a lost reply, then a changed answer: the page says the first arrived and sends the new version when asked', async ({ page }) => {
  await fillContact(page, 'The first version of my message.');
  let calls = 0;
  await page.route('**/api/enquiries', async (route) => {
    calls += 1;
    if (calls > 1) return route.continue();
    await route.fetch(); // the server stores it, but the visitor never hears
    await route.abort('connectionreset');
  });
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByText('Your request has not been sent')).toBeVisible();
  await page.getByLabel('Your request').fill('The second, better version of my message.');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('An earlier version was already sent')).toBeVisible();
  await expect(page.getByLabel('Your request')).toHaveValue('The second, better version of my message.');
  await page.getByRole('button', { name: 'Send this version' }).click();
  await expect(page.getByTestId('contact-reference')).toHaveText(/^WV-MSG-/);
});

test('project brief: the same, with every answer kept', async ({ page }) => {
  await fillBrief(page);
  await page.getByRole('checkbox', { name: /I agree/ }).check({ force: true });
  let calls = 0;
  await page.route('**/api/enquiries', async (route) => {
    calls += 1;
    if (calls > 1) return route.continue();
    await route.fetch();
    await route.abort('connectionreset');
  });
  await page.getByRole('button', { name: 'Send brief' }).click();
  await expect(page.getByText('Your brief has not been sent')).toBeVisible();
  await page.getByRole('button', { name: 'Edit contact' }).click();
  await page.getByLabel('Role').fill('Director');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: /Send brief|Try sending again/ }).click();
  await expect(page.getByText('An earlier version was already sent')).toBeVisible();
  await expect(page.getByText('Example Studio Ltd')).toBeVisible();
  await page.getByRole('button', { name: 'Send this version' }).click();
  await expect(page.getByTestId('enquiry-reference')).toHaveText(/^WV-ENQ-/);
});

test('answers to questions no longer asked are neither reviewed nor sent', async ({ page }) => {
  await fillBrief(page);
  await page.getByRole('button', { name: 'Edit intent' }).click();
  await page.getByRole('checkbox', { name: /Websites & Digital Experiences/ }).uncheck({ force: true });
  await page.getByRole('checkbox', { name: /Brand Strategy & Creative Direction/ }).check({ force: true });
  for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Review your brief' })).toBeVisible();
  await expect(page.getByText('Landing pages')).toHaveCount(0);
  await expect(page.getByText('Integrations', { exact: true })).toHaveCount(0);
  await page.getByRole('checkbox', { name: /I agree/ }).check({ force: true });
  const request = page.waitForRequest('**/api/enquiries');
  await page.getByRole('button', { name: 'Send brief' }).click();
  const { payload } = (await request).postDataJSON() as { payload: { intent: { services: string[] }; scope: { deliverables: string[]; integrations: string } } };
  expect(payload.intent.services).toEqual(['brand-strategy-creative-direction']);
  expect(payload.scope).toMatchObject({ deliverables: [], integrations: '' });
});

test('refreshing the brief at any step keeps the step and the answers, without errors', async ({ page }) => {
  const errors = watch(page);
  await fillBrief(page);
  for (const [step, title] of [['review', 'Review your brief'], ['contact', 'How can we reach you?'], ['timing', 'Timing and investment'], ['scope', 'What might the work include?'], ['context', 'Tell us about the context']] as const) {
    await page.goto(`/start-a-project?step=${step}`);
    await expect(page.getByRole('heading', { level: 2, name: title })).toBeVisible();
  }
  await expect(page.getByLabel('Background and challenge')).toHaveValue(/relaunching/);
  expect(errors).toEqual([]);
});

test('a link to the review with nothing answered opens the first step', async ({ page }) => {
  const errors = watch(page);
  await page.goto('/start-a-project?step=review');
  await expect(page.getByText('Step 1 of 6')).toBeVisible();
  await expect(page.getByRole('heading', { level: 2 }).first()).toHaveText('What would you like to make?');
  expect(errors).toEqual([]);
});

test('the brief’s confirmation survives a refresh, and another brief starts complete', async ({ page }) => {
  const errors = watch(page);
  await fillBrief(page);
  await page.getByRole('checkbox', { name: /I agree/ }).check({ force: true });
  await page.getByRole('button', { name: 'Send brief' }).click();
  const reference = (await page.getByTestId('enquiry-reference').textContent())!;
  await expect(page).toHaveURL(/\/start-a-project$/);
  await page.reload();
  await expect(page.getByTestId('enquiry-reference')).toHaveText(reference);
  expect(errors).toEqual([]);
  await page.getByRole('button', { name: 'Start another brief' }).click();
  await expect(page.getByText('Step 1 of 6')).toBeVisible();
  const zone = await page.evaluate(() => (JSON.parse(sessionStorage.getItem('wv:brief-draft')!) as { draft: { contact: { timeZone: string } } }).draft.contact.timeZone);
  expect(zone).toBe(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone));
  // Coming back later from a link is a fresh start, not the old confirmation.
  await page.goto('/start-a-project');
  await expect(page.getByText('Step 1 of 6')).toBeVisible();
});

test('with JavaScript off the forms say so, give the email address and never put answers in the page address', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false, baseURL });
  const page = await ctx.newPage();
  for (const path of ['/contact', '/start-a-project', '/book-a-call']) {
    await page.goto(path);
    await expect(page.locator('main noscript p').first(), path).toHaveText('This form needs JavaScript');
    await expect(page.locator('main noscript p').first(), path).toBeVisible();
    await expect(page.locator('main noscript a[href="mailto:weamazevisionary@gmail.com"], main a[href="mailto:weamazevisionary@gmail.com"]').first(), path).toBeVisible();
    await expect(page.getByText('Checking scheduling…'), path).toBeHidden();
  }
  // The page for changing a booking is not a form, and must not say "Loading" for ever.
  await page.goto('/book-a-call/manage');
  await expect(page.locator('main noscript p').first()).toHaveText('This page needs JavaScript');
  await expect(page.locator('main a[href="mailto:weamazevisionary@gmail.com"]').first()).toBeVisible();
  await expect(page.getByText('Loading your booking…')).toBeHidden();
  await page.goto('/book-a-call');
  // The menus need JavaScript too, so plain links take their place.
  await expect(page.locator('header button:visible')).toHaveCount(0);
  await expect(page.locator('header noscript a[href="/services"]')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('header noscript a[href="#site-links"]').click();
  await expect(page.locator('footer a[href="/services"], footer a[href="/work"]').first()).toBeInViewport();
  // Answers that open with a button are open already.
  await page.goto('/services/ai-creative-studio');
  expect((await page.locator('[data-disclosure]').first().boundingBox())!.height).toBeGreaterThan(40);
  await expect(page.locator('[data-disclosure][inert]')).toHaveCount(0); // and can be read aloud and selected
  await page.goto('/contact');
  await page.locator('input[name="name"]').fill('Private Person');
  await page.locator('input[name="name"]').press('Enter');
  await expect(page.getByRole('button', { name: 'Send request' })).toBeDisabled();
  expect(new URL(page.url()).search).toBe('');
  await ctx.close();
});

test('what is typed before the page is ready is kept, and the button waits', async ({ page }) => {
  await page.route(/\/assets\/.*\.js$/, async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.continue(); });
  await page.goto('/contact', { waitUntil: 'commit' });
  await page.getByLabel('Your name').fill('Early Bird');
  await page.getByLabel('Your request').fill('Typed before the scripts arrived.');
  await expect(page.getByRole('button', { name: 'Send request' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Send request' })).toBeEnabled({ timeout: 15_000 });
  await expect(page.getByLabel('Your name')).toHaveValue('Early Bird');
  await expect(page.getByLabel('Your request')).toHaveValue('Typed before the scripts arrived.');
  expect(new URL(page.url()).search).toBe('');
  await page.goto('/start-a-project', { waitUntil: 'commit' });
  await page.locator('textarea[name="outcome"]').fill('A launch people remember.');
  await expect(page.getByRole('button', { name: 'Continue' })).toBeEnabled({ timeout: 15_000 });
  await expect(page.locator('textarea[name="outcome"]')).toHaveValue('A launch people remember.');
});

test('the browser’s Back button leaves the next step’s errors behind', async ({ page }) => {
  await page.goto('/start-a-project?service=ai-creative-studio');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { level: 2 }).first()).toHaveText('Tell us about the context');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('answers need attention')).toBeVisible();
  await page.goBack();
  await expect(page.getByText('Step 1 of 6')).toBeVisible();
  await expect(page.getByText('answers need attention')).toHaveCount(0);
});

const storedBrief = (page: Page) => page.evaluate(() => (JSON.parse(sessionStorage.getItem('wv:brief-draft')!) as { draft: { intent: { services: string[] }; context: { background: string }; contact: { email: string } } }).draft);

test('a step never moves on by itself while someone is answering it', async ({ page }) => {
  const step = (n: number) => expect(page.getByText(`Step ${n} of 6`)).toBeVisible();
  const settle = () => page.waitForTimeout(150);
  const next = () => page.getByRole('button', { name: 'Continue' }).click();
  await page.goto('/start-a-project?step=review'); // a shared or bookmarked address, with nothing answered yet
  await step(1);
  await expect(page).toHaveURL(/step=intent$/); // the address says what is on screen
  await page.getByRole('checkbox', { name: /AI Creative Studio/ }).check({ force: true });
  await settle();
  await page.getByRole('checkbox', { name: /Apps & Digital Products/ }).check({ force: true });
  await step(1);
  await next();
  await step(2);
  await page.getByRole('textbox', { name: /^Organisation/ }).fill('Example Studio Ltd');
  const background = 'We need a new website for our shop before the summer.';
  await page.getByLabel('Background and challenge').pressSequentially(background, { delay: 5 });
  await settle();
  await step(2);
  await expect(page.getByLabel('Background and challenge')).toBeFocused();
  await next(); await step(3); await next(); await step(4);
  await page.getByRole('radio', { name: 'Not sure yet' }).first().check({ force: true });
  await settle();
  await step(4);
  await next();
  await page.getByLabel('Your name').fill('Careful Visitor');
  await page.getByLabel('Work email').pressSequentially('careful@example.co.za', { delay: 5 });
  await settle();
  await step(5);
  await next(); await step(6);
  // The same when an answer is cleared and written again from the review.
  await page.getByRole('button', { name: 'Edit contact' }).click();
  await page.getByLabel('Work email').fill('');
  await page.getByLabel('Work email').pressSequentially('visitor@example.co.za', { delay: 5 });
  await settle();
  await step(5);
  const draft = await storedBrief(page);
  expect(draft.intent.services).toEqual(['ai-creative-studio', 'apps-digital-products']);
  expect(draft.context.background).toBe(background);
  expect(draft.contact.email).toBe('visitor@example.co.za');
});

test('an unchanged brief sent again after a lost reply and a refresh is recognised as the same one', async ({ page }) => {
  await fillBrief(page);
  await page.getByRole('button', { name: 'Edit intent' }).click();
  await page.getByRole('checkbox', { name: /AI Creative Studio/ }).check({ force: true }); // chosen second, listed first
  for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('checkbox', { name: /I agree/ }).check({ force: true });
  let first = '';
  await page.route('**/api/enquiries', async (route) => {
    if (first) return route.continue();
    first = ((await (await route.fetch()).json()) as { reference: string }).reference;
    await route.abort('connectionreset');
  });
  await page.getByRole('button', { name: 'Send brief' }).click();
  await expect(page.getByText('Your brief has not been sent')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Review your brief' })).toBeVisible();
  await page.getByRole('button', { name: 'Send brief' }).click();
  await expect(page.getByTestId('enquiry-reference')).toHaveText(first);
});

test('after sending: focus, Back and every link to the brief behave', async ({ page }) => {
  await fillBrief(page);
  await page.getByRole('checkbox', { name: /I agree/ }).check({ force: true });
  await page.getByRole('button', { name: 'Send brief' }).click();
  const thanks = page.getByRole('heading', { level: 1, name: /Your brief is with us/ });
  await expect(thanks).toBeFocused();
  await page.getByRole('link', { name: 'View our work' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Selected work' })).toBeFocused();
  await page.goBack();
  await expect(thanks).toBeFocused();
  await page.getByRole('button', { name: 'Start another brief' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'What would you like to make?' })).toBeFocused();
  await page.goBack();
  await expect(thanks).toBeFocused();
  await page.locator('footer a[href="/start-a-project"], header a[href="/start-a-project"]').locator('visible=true').first().click();
  await expect(page.getByText('Step 1 of 6')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /Websites & Digital Experiences/ })).not.toBeChecked(); // a new brief, not the sent one
});

test('Back from the confirmation opens the first step at its top, not where the form was left', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await fillBrief(page);
  await page.getByRole('checkbox', { name: /I agree/ }).check({ force: true });
  const send = page.getByRole('button', { name: 'Send brief' });
  await send.scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(100); // the form is left well down the page
  await send.click();
  await expect(page.getByRole('heading', { level: 1, name: /Your brief is with us/ })).toBeFocused();
  await page.goBack();
  const heading = page.getByRole('heading', { level: 2, name: 'What would you like to make?' });
  await expect(heading).toBeFocused();
  await page.waitForTimeout(400); // the browser's own restoring has had its turn
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  const header = (await page.locator('header').first().boundingBox())!;
  expect((await heading.boundingBox())!.y).toBeGreaterThan(header.y + header.height); // in view, not under the header
  // Each further Back is the address of an earlier step, left further down: the same holds there.
  for (const step of ['contact', 'timing']) {
    await page.goBack();
    await expect(page).toHaveURL(/step=intent/);
    await expect(heading).toBeFocused();
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => window.scrollY), step).toBe(0);
    expect((await heading.boundingBox())!.y, step).toBeGreaterThan(header.y + header.height);
  }
});

test('a long link in an answer wraps on a small phone: the review and its Send button stay on the screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await fillBrief(page, 'https://www.instagram.com/examplelogisticssouthafrica/');
  await expect(page.getByText('https://www.instagram.com/examplelogisticssouthafrica/')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  const send = (await page.getByRole('button', { name: 'Send brief' }).boundingBox())!;
  expect(send.x).toBeGreaterThanOrEqual(0);
  expect(send.x + send.width).toBeLessThanOrEqual(320);
});

test('someone who moves on while a brief is being sent is not brought back', async ({ page }) => {
  await fillBrief(page);
  await page.getByRole('checkbox', { name: /I agree/ }).check({ force: true });
  await page.route('**/api/enquiries', async (route) => { await new Promise((r) => setTimeout(r, 1200)); await route.continue(); });
  const reply = page.waitForResponse('**/api/enquiries');
  await page.getByRole('button', { name: 'Send brief' }).click();
  await page.locator('footer a[href="/studio"]').first().click();
  await expect(page).toHaveURL(/\/studio$/);
  expect((await reply).status()).toBe(201);
  await page.waitForTimeout(400);
  await expect(page).toHaveURL(/\/studio$/);
  expect(await page.evaluate(() => sessionStorage.getItem('wv:brief-draft'))).toBeNull();
});

test('a capability taken off again stays off after a refresh', async ({ page }) => {
  await page.goto('/start-a-project?service=ai-creative-studio');
  const studio = page.getByRole('checkbox', { name: /AI Creative Studio/ });
  await expect(studio).toBeChecked();
  await expect(page).toHaveURL(/\/start-a-project$/);
  await studio.uncheck({ force: true });
  await page.getByRole('checkbox', { name: /Websites & Digital Experiences/ }).check({ force: true });
  await page.reload();
  await expect(page.getByRole('checkbox', { name: /Websites & Digital Experiences/ })).toBeChecked();
  await expect(studio).not.toBeChecked();
});

test('Book a call: trying again keeps what is in the call request', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/booking/config', async (r) => {
    calls += 1;
    if (calls === 1) return r.abort();
    await new Promise((done) => setTimeout(done, 300));
    return r.fulfill({ json: { mode: 'unavailable', provider: 'none', meetingTypes: [] } });
  });
  await page.goto('/book-a-call');
  await page.getByLabel('Your name').fill('Patient Visitor');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Online scheduling is not connected yet')).toBeVisible();
  await expect(page.getByLabel('Your name')).toHaveValue('Patient Visitor');
});

test('time spent before the scripts arrived, or on a saved draft, counts as time spent', async ({ page }) => {
  await page.route(/\/assets\/.*\.js$/, async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.continue(); });
  await page.goto('/contact', { waitUntil: 'commit' });
  await page.getByLabel('Your name').fill('Early Bird');
  await page.getByLabel(/^Email/).fill('early@example.com');
  await page.getByLabel('Your request').fill('Typed before the scripts arrived.');
  const send = page.getByRole('button', { name: 'Send request' });
  await expect(send).toBeEnabled({ timeout: 15_000 });
  await page.getByRole('checkbox', { name: /I agree/ }).check({ force: true });
  const request = page.waitForRequest('**/api/enquiries');
  await send.click();
  expect(((await request).postDataJSON() as { elapsed: number }).elapsed).toBeGreaterThan(1500);
});

// ---- Links and buttons lead somewhere: the focus and the message stay with the visitor. ----

const focused = (page: Page) => page.evaluate(() => { const e = document.activeElement as HTMLInputElement | null; return e ? `${e.tagName} ${e.getAttribute('name') ?? (e.textContent ?? '').trim()}` : ''; });

test('the error box’s links reach the control itself, on screen', async ({ page }) => {
  await page.goto('/contact', { waitUntil: 'load' });
  const send = page.getByRole('button', { name: 'Send request' });
  await expect(send).toBeEnabled();
  await send.click();
  const consent = page.locator('input[name="consent"]');
  await expect(page.locator('#error-summary')).toBeFocused(); // it takes the focus a frame after Send; a link pressed before that would lose it again
  await page.locator('#error-summary').getByRole('link', { name: /^Consent/ }).press('Enter');
  await expect(consent).toBeFocused();
  await expect(page.locator('label:has(input[name="consent"])')).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Space');
  await expect(consent).toBeChecked();
  // A small window, or a large one at 200% zoom: the option in focus is the one on screen.
  await page.setViewportSize({ width: 640, height: 400 });
  await page.goto('/start-a-project', { waitUntil: 'load' });
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.locator('#error-summary')).toBeFocused();
  await page.locator('#error-summary').getByRole('link', { name: /^Services/ }).press('Enter');
  const first = page.locator('label:has(input[name="services"])').first();
  await expect(first.locator('input')).toBeFocused();
  await expect(first).toBeInViewport({ ratio: 1 });
});

test('after a failed send the focus is still on the button, and pressing it again sends again', async ({ page }) => {
  let sends = 0;
  await page.route('**/api/enquiries', async (route) => { sends++; await new Promise((r) => setTimeout(r, 300)); await route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":{"code":"unavailable","message":"Please try again."}}' }); });
  await fillContact(page, 'We would like a short film for a launch next spring.');
  const send = page.locator('form button[type="submit"]');
  await expect(send).toBeEnabled();
  await send.focus();
  await page.keyboard.press('Enter');
  await expect(send).toHaveAttribute('aria-busy', 'true');
  await page.keyboard.press('Enter'); // while it is sending, nothing more is sent
  await expect(page.getByText('Your request has not been sent')).toBeVisible();
  await expect(send).toBeFocused();
  expect(sends).toBe(1);
  await page.keyboard.press('Enter');
  await expect.poll(() => sends).toBe(2);
});

test('project brief: an error answered by the tick box beside it goes away', async ({ page }) => {
  await page.goto('/start-a-project', { waitUntil: 'load' });
  await page.locator('label:has(input[name="services"])').first().click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel(/^Background/).fill('We are opening a small shop and need a website for it.');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.locator('#error-summary').getByRole('link', { name: /^Organisation/ })).toBeVisible();
  await page.locator('label:has(input[name="isIndividual"])').click();
  await expect(page.locator('#error-summary')).toHaveCount(0);
});

test('a refused clipboard is said on the button', async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('refused')) } }); });
  await page.goto('/insights/before-you-brief-a-creative-technology-studio', { waitUntil: 'load' });
  await page.getByRole('button', { name: 'Copy link' }).first().click();
  await expect(page.getByRole('button', { name: 'Could not copy' }).first()).toBeVisible();
  await page.goto('/contact', { waitUntil: 'load' });
  await page.getByRole('button', { name: 'Copy email address' }).click();
  await expect(page.getByRole('button', { name: 'Could not copy email address' })).toBeVisible();
});

for (const [name, width, height] of [['phone', 390, 844], ['desktop', 1366, 768]] as const) {
  test(`booking (${name}): a failure is said beside the button; a change of time is confirmed on screen`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/book-a-call', { waitUntil: 'load' });
    const times = page.getByRole('group', { name: /^Times on/ }).getByRole('button');
    const days = page.getByRole('group', { name: 'Choose a day' }).getByRole('button');
    await days.nth(1).click();
    await times.first().click();
    await page.getByRole('button', { name: 'Continue' }).click();
    // Back at the times, the chosen one is still marked, on its own day.
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(days.nth(1)).toHaveAttribute('aria-pressed', 'true');
    await expect(times.first()).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByLabel('Your name').fill('Test Visitor');
    await page.getByLabel(/^Email/).fill('visitor@example.com');
    await page.locator('label:has(input[name="consent"])').click();
    await page.getByRole('button', { name: 'Review' }).click();

    await page.route('**/api/booking/bookings', (route) => route.fulfill({ status: 502, contentType: 'application/json', body: '{"error":{"code":"upstream","message":"The calendar did not answer."}}' }));
    const confirm = page.getByRole('button', { name: /^Confirm/ });
    await confirm.click();
    await expect(page.getByText('Nothing has been booked')).toBeInViewport();
    await expect(confirm).toBeInViewport();
    await page.unroute('**/api/booking/bookings');
    await confirm.click();
    await expect(page.getByTestId('booking-when')).toBeVisible();

    await page.getByRole('link', { name: 'Reschedule or cancel' }).click();
    await page.getByRole('button', { name: 'Reschedule' }).click();
    await expect.poll(() => focused(page)).toBe('H2 Choose a new time');
    const keep = page.getByRole('button', { name: 'Confirm new time' });
    await days.nth(2).click();
    await times.nth(1).click();
    await expect(keep).toBeEnabled();
    // Keeping the current time drops the choice.
    await page.getByRole('button', { name: 'Keep current time' }).click();
    await page.getByRole('button', { name: 'Reschedule' }).click();
    await expect(keep).toBeDisabled();
    await days.nth(2).click();
    await times.nth(1).click();
    await keep.click();
    await expect(page.getByText('Rescheduled. The calendar confirmed the new time.')).toBeInViewport();
    await page.getByRole('button', { name: 'Cancel call' }).click();
    await expect(page.getByRole('group', { name: 'Cancel this call?' })).toBeFocused();
    await page.getByRole('button', { name: 'Yes, cancel the call' }).click();
    await expect(page.getByText('Cancelled. The calendar confirmed the cancellation.')).toBeInViewport();
  });
}

const noScheduler = (page: Page) => page.route('**/api/booking/config', (r) => r.fulfill({ json: { mode: 'unavailable', provider: 'none', meetingTypes: [] } }));

test('call request: what was entered survives reading the privacy notice and a reload, and is gone once sent', async ({ page }) => {
  await noScheduler(page);
  await page.goto('/book-a-call', { waitUntil: 'load' });
  const form = page.getByRole('form', { name: 'Call request' });
  await form.getByLabel('Your name').fill('Careful Visitor');
  await form.getByLabel(/^Email/).fill('careful@example.com');
  await form.getByLabel('Organisation').fill('Example Studio');
  await form.getByLabel('Your time zone').selectOption('Asia/Tokyo');
  await form.locator('label', { hasText: 'Weekday mornings' }).click();
  await form.getByLabel('Anything we should know?').fill('A film for a spring launch.');
  await form.locator('label:has(input[name="consent"])').click({ position: { x: 10, y: 10 } });
  const kept = async () => {
    await expect(form.getByLabel('Your name')).toHaveValue('Careful Visitor');
    await expect(form.getByLabel(/^Email/)).toHaveValue('careful@example.com');
    await expect(form.getByLabel('Organisation')).toHaveValue('Example Studio');
    await expect(form.getByLabel('Your time zone')).toHaveValue('Asia/Tokyo');
    await expect(form.getByRole('checkbox', { name: 'Weekday mornings' })).toBeChecked();
    await expect(form.getByLabel('Anything we should know?')).toHaveValue('A film for a spring launch.');
    await expect(form.getByRole('checkbox', { name: /I agree/ })).not.toBeChecked(); // agreed anew each time
  };
  await form.getByRole('link', { name: 'privacy notice' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Privacy notice' })).toBeVisible();
  await page.goBack();
  await kept();
  await page.reload();
  await kept();
  await form.locator('label:has(input[name="consent"])').click({ position: { x: 10, y: 10 } });
  await form.getByRole('button', { name: 'Send call request' }).click();
  await expect(page.getByTestId('call-reference')).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem('wv:call-request'))).toBeNull();
});

test('a text that reaches its limit says so, on every form', async ({ page }) => {
  const long = 'A line of the brief. '.repeat(400);
  await noScheduler(page);
  await page.goto('/book-a-call', { waitUntil: 'load' });
  const notes = page.getByLabel('Anything we should know?');
  await notes.fill('Short.');
  await expect(page.getByText(/\/ 2,000$/)).toHaveCount(0);
  await notes.fill(long.slice(0, 2000)); // a paste stops here
  await expect(page.getByText('2,000 / 2,000')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: '0 characters left' })).toHaveCount(1);

  await page.goto('/start-a-project?service=websites-digital-experiences', { waitUntil: 'load' });
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Background and challenge').fill(long.slice(0, 4000));
  await expect(page.getByText('4,000 / 4,000')).toBeVisible();

  await page.goto('/contact', { waitUntil: 'load' });
  await expect(page.getByText('0 / 4,000')).toHaveCount(1); // there the count shows from the start, once
});

test('project brief: a consent error is gone once the box is ticked, whatever happens to the sending', async ({ page }) => {
  await fillBrief(page);
  const consent = page.locator('input[name="consent"]');
  await page.getByRole('button', { name: /^Send/ }).click();
  await expect(page.locator('#error-summary')).toBeVisible();
  await expect(consent).toHaveAttribute('aria-invalid', 'true');
  await page.route('**/api/enquiries', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{"ok":false,"error":"server","message":"Please try again."}' }));
  const box = page.locator('label:has(input[name="consent"])');
  await box.scrollIntoViewIfNeeded();
  const at = (await box.boundingBox())!.y;
  await box.click({ position: { x: 10, y: 10 } });
  await expect(consent).toBeChecked();
  await expect(consent).not.toHaveAttribute('aria-invalid', 'true');
  expect((await box.boundingBox())!.y).toBeCloseTo(at, 0); // nothing moves under the pointer: Back is just below
  await page.getByRole('button', { name: /^Send/ }).click();
  await expect(page.getByText('Your brief has not been sent')).toBeVisible();
  await expect(page.locator('#error-summary')).toHaveCount(0);
  await expect(consent).not.toHaveAttribute('aria-invalid', 'true');
});

test('manage a booking: a failed connection is not "Booking not found", and can be tried again', async ({ page }) => {
  let answer: 'drop' | 'error' | 'missing' = 'drop';
  await page.route('**/api/booking/manage?**', (r) => (answer === 'drop' ? r.abort() : r.fulfill({ status: answer === 'error' ? 503 : 404, contentType: 'application/json', body: '{"ok":false,"error":"x"}' })));
  await page.goto('/book-a-call/manage?token=abc', { waitUntil: 'load' });
  await expect(page.getByText('Your booking could not be loaded')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Book a new call' })).toHaveCount(0);
  answer = 'error';
  await page.getByRole('button', { name: 'Try again' }).press('Enter');
  await expect(page.getByText('Your booking could not be loaded')).toBeVisible();
  expect(await page.evaluate(() => document.activeElement!.contains(document.querySelector('main [role="alert"], main a[href="/contact"]')) && document.activeElement !== document.body)).toBe(true); // the keyboard stays here
  await expect(page.locator('main').getByRole('link', { name: 'Contact us' })).toBeVisible(); // a way on where trying again cannot help
  answer = 'missing';
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Booking not found')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Book a new call' })).toBeVisible();
});

test('the Contact and Book a call pages promise only what the call request offers', async ({ page }) => {
  await page.goto('/contact', { waitUntil: 'load' });
  await expect(page.locator('main')).not.toContainText('Choose a time');
  await expect(page.locator('main a[href="/book-a-call"]').first()).toContainText('Tell us when suits you, in your own time zone.');
  await noScheduler(page);
  await page.goto('/book-a-call', { waitUntil: 'load' });
  await expect(page.locator('main')).not.toContainText('Times are always shown');
});

test('an answer that has been put right no longer says it is wrong; the list at the top waits for the next Send', async ({ page }) => {
  const posts: string[] = [];
  page.on('request', (r) => { if (r.method() === 'POST') posts.push(r.url()); });
  const invalid = (name: string) => page.locator(`main [name="${name}"]`).first().getAttribute('aria-invalid');

  // The contact form.
  await page.goto('/contact', { waitUntil: 'load' });
  const send = page.getByRole('button', { name: /^Send/ });
  await expect(async () => { await send.click(); await expect(page.locator('#error-summary')).toBeVisible({ timeout: 500 }); }).toPass();
  const box = page.locator('#error-summary');
  await expect(box).toContainText('4 answers need attention');
  expect([await invalid('name'), await invalid('email'), await invalid('message'), await invalid('consent')]).toEqual(['true', 'true', 'true', 'true']);
  const height = (await box.boundingBox())!.height;
  await page.getByLabel('Your name').fill('Ada Keyboard');
  expect(await invalid('name')).toBeNull();
  await expect(page.getByLabel('Your name')).not.toHaveAttribute('aria-describedby', /error/);
  expect([await invalid('email'), await invalid('message'), await invalid('consent')]).toEqual(['true', 'true', 'true']); // the others still stand
  await page.getByLabel(/^Email/).fill('ada.keyboard@example.com');
  await page.getByRole('checkbox', { name: /I agree/ }).check({ force: true });
  expect([await invalid('email'), await invalid('consent'), await invalid('message')]).toEqual([null, null, 'true']);
  await expect(page.locator('main p[id$="-error"]')).toHaveCount(1);
  // The box has not moved the fields: it keeps its list until Send is pressed again.
  expect((await box.boundingBox())!.height).toBe(height);
  await expect(box.getByRole('link')).toHaveCount(4);
  await send.click();
  await expect(box).toContainText('One answer needs attention');
  await expect(box).toBeFocused();
  expect([await invalid('name'), await invalid('email'), await invalid('consent'), await invalid('message')]).toEqual([null, null, null, 'true']);

  // The call request on Book a call.
  await noScheduler(page);
  await page.goto('/book-a-call', { waitUntil: 'load' });
  const ask = page.getByRole('button', { name: /^(Send|Request)/ });
  await expect(async () => { await ask.click(); await expect(page.locator('#error-summary')).toBeVisible({ timeout: 500 }); }).toPass();
  expect(await invalid('name')).toBe('true');
  await page.getByLabel('Your name').fill('Ada Keyboard');
  expect(await invalid('name')).toBeNull();
  expect(await invalid('email')).toBe('true');

  // The project brief, second step.
  await page.goto('/start-a-project?service=websites-digital-experiences', { waitUntil: 'load' });
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Tell us about the context' })).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.locator('#error-summary')).toBeVisible();
  const background = page.getByLabel('Background and challenge');
  await expect(background).toHaveAttribute('aria-invalid', 'true');
  await background.fill('We are relaunching our services and need a clearer website.');
  await expect(background).not.toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('textbox', { name: /^Organisation/ })).toHaveAttribute('aria-invalid', 'true');
  expect(posts.filter((u) => u.includes('/api/enquiries'))).toEqual([]); // nothing was sent
});
