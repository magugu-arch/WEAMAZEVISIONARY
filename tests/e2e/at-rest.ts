import type { Page } from '@playwright/test';

/**
 * Waits until everything parallax moves has stood still over three drawn frames, however slow the
 * machine is. The frames matter: headless WebKit can go without drawing for seconds after a jump,
 * and until it does, what it reports is still the place from before the jump.
 * `scripts: false` is for a page with JavaScript off, which has no frames or timers to wait for:
 * there a screenshot makes the browser draw.
 */
export async function atRest(page: Page, { scripts = true } = {}): Promise<void> {
  const drawn = async () => {
    if (scripts) await page.evaluate(() => new Promise<void>((done) => { requestAnimationFrame(() => setTimeout(done, 50)); }));
    else await page.screenshot({ clip: { x: 0, y: 0, width: 8, height: 8 } });
  };
  const places = () => page.evaluate(() => [window.scrollY, ...Array.from(document.querySelectorAll('[data-parallax-layer], [data-parallax-text], [data-parallax-text] > *'), (e) => getComputedStyle(e).translate)].join());
  await drawn();
  for (let last = '', same = 0, i = 0; same < 2 && i < 60; i++) {
    await drawn();
    const now = await places();
    same = now === last ? same + 1 : 0;
    last = now;
  }
}
