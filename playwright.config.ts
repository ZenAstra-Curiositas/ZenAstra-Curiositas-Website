import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end and accessibility tests run against the BUILT site (dist/), served by
 * scripts/serve-dist.mjs, which emulates GitHub Pages (base path, trailing-slash redirects, 404.html).
 *
 *   E2E_BASE_PATH  sub-path the site was built for; must equal BASE_PATH used for `astro build` (default "/")
 *   E2E_PORT       default 4173
 *   E2E_BASE_URL   test a published site at this address instead (no local server is started). The list of pages
 *                  still comes from dist/sitemap-0.xml, so fetch the published sitemap there first.
 *
 * Tests navigate with RELATIVE paths ("about/", never "/about/") so they work under any base path.
 */
const port = Number(process.env.E2E_PORT ?? 4173);
const rawBase = process.env.E2E_BASE_PATH ?? '/';
const base = rawBase === '/' ? '/' : `/${rawBase.replace(/^\/+|\/+$/g, '')}/`;
const origin = `http://127.0.0.1:${port}`;
const published = process.env.E2E_BASE_URL?.replace(/\/*$/, '/');

export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'reports/playwright/results',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI
    ? [['github'], ['html', { open: 'never', outputFolder: 'reports/playwright/html' }]]
    : [['list']],
  use: {
    baseURL: published ?? `${origin}${base}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    {
      name: 'tablet',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 820, height: 1180 },
        hasTouch: true,
        deviceScaleFactor: 2,
      },
    },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  ...(published
    ? {}
    : {
        webServer: {
          command: `node scripts/serve-dist.mjs --port ${port} --base ${base}`,
          url: `${origin}${base}`,
          reuseExistingServer: !process.env.CI,
          timeout: 20_000,
        },
      }),
});
