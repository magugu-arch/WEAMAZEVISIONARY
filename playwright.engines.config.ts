import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config';

/**
 * The moving text and pictures in Firefox and in WebKit, Safari's engine. They work differently
 * there: Firefox runs the script version (src/lib/parallax.ts). Needs those two browsers, which
 * Playwright's own image has. After `npm run build`:
 *
 *   docker run --rm --network host --ipc host -v "$PWD":/repo -w /repo \
 *     mcr.microsoft.com/playwright:v1.63.0-noble npx playwright test -c playwright.engines.config.ts
 */
export default defineConfig({
  ...base,
  testMatch: /parallax\.spec\.ts$/,
  timeout: 120_000,
  retries: 2, // Playwright now and then misses Firefox's report that a page has loaded
  use: { ...base.use, navigationTimeout: 15_000 },
  projects: [
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'], deviceScaleFactor: 1 } },
  ],
});
