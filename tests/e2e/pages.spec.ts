// Every page of the built site, as a visitor gets it.
import { expect, test, type Page } from '@playwright/test';
import { PAGES } from './site.ts';

/** Collects what should never happen: script errors, failed requests and requests to another site. */
function watch(page: Page, origin: string) {
  const faults: string[] = [];
  page.on('console', (m) => m.type() === 'error' && faults.push(`console: ${m.text()}`));
  page.on('pageerror', (e) => faults.push(`script: ${e.message}`));
  page.on('requestfailed', (r) => faults.push(`failed: ${r.url()}`));
  page.on('request', (r) => {
    if (!r.url().startsWith(origin) && !r.url().startsWith('data:')) faults.push(`other site: ${r.url()}`);
  });
  page.on('response', (r) => {
    if (r.status() >= 400) faults.push(`${r.status()}: ${r.url()}`);
    if (r.headers()['content-type']?.includes('pdf')) faults.push(`a PDF was served: ${r.url()}`);
  });
  return faults;
}

for (const path of PAGES) {
  test(`page ${path}`, async ({ page, baseURL }) => {
    const faults = watch(page, new URL(baseURL!).origin);
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('html')).toHaveAttribute('lang', /^en/);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /\S{3}/);
    const canonical = await page.locator('link[rel="canonical"]').getAttribute('href');
    expect(new URL(canonical!).pathname).toBe(new URL(page.url()).pathname);
    const broken = await page.locator('img').evaluateAll(async (images) => {
      const results = await Promise.all(
        (images as HTMLImageElement[]).map(async (img) => {
          img.loading = 'eager';
          await img.decode().catch(() => {});
          return img.naturalWidth ? null : img.src;
        }),
      );
      return results.filter(Boolean);
    });
    expect(broken).toEqual([]);
    expect(await page.locator('a[href$=".pdf"]').count()).toBe(0);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    expect(faults).toEqual([]);
  });
}

test('titles are present and different on every page', async ({ page }) => {
  const titles: string[] = [];
  for (const path of PAGES) {
    await page.goto(path);
    titles.push(await page.title());
  }
  expect(titles.filter((t) => !t.trim())).toEqual([]);
  expect(titles.filter((t, i) => titles.indexOf(t) !== i)).toEqual([]);
});

test('an unknown address shows the 404 page, whose links work', async ({ page }) => {
  const response = await page.goto('no/such/page/');
  expect(response?.status()).toBe(404);
  await expect(page.locator('h1')).toHaveCount(1);
  await page.getByRole('main').getByRole('link', { name: /home/i }).first().click();
  await expect(page).toHaveURL((url) => url.pathname.endsWith('/') && !url.pathname.includes('no/such'));
});

test('the Charter web edition states the membership condition word for word', async ({ page }) => {
  await page.goto('charter/');
  await expect(page.getByRole('main')).toContainText(
    'Membership is open to students born on or before the date of 31st December, 2013 and who share a passion for science, media, education, or leadership.',
  );
});

test('the contact page gives the official address as a mail link', async ({ page }) => {
  await page.goto('contact/');
  const link = page.getByRole('main').locator('a[href="mailto:zenastracuriositas@gmail.com"]').first();
  await expect(link).toBeVisible();
});

test('the sitemap and robots.txt are served and point at this site', async ({ request, baseURL }) => {
  const robots = await request.get('robots.txt');
  expect(robots.status()).toBe(200);
  expect(await robots.text()).toMatch(/^Sitemap: \S+sitemap-index\.xml$/m);
  expect((await request.get('sitemap-index.xml')).status()).toBe(200);
  // Only meaningful for a published site: every listed address must belong to it.
  if (process.env.E2E_BASE_URL) {
    const listed = await (await request.get('sitemap-0.xml')).text();
    const urls = [...listed.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(urls.length).toBeGreaterThan(10);
    expect(urls.filter((u) => !u.toLowerCase().startsWith(baseURL!.toLowerCase()))).toEqual([]);
  }
});

test('no document file is served beside a document page', async ({ request }) => {
  const records = PAGES.filter((p) => /^documents\/[^/]+\/$/.test(p));
  expect(records.length).toBeGreaterThan(0);
  for (const record of records) {
    const id = record.split('/')[1];
    for (const file of [`documents/${id}.pdf`, `${record}${id}.pdf`])
      expect((await request.get(file)).status(), file).toBe(404);
  }
});

test('fits a 320 pixel screen without sideways scrolling', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'one browser is enough for a fixed width');
  await page.setViewportSize({ width: 320, height: 640 });
  for (const path of PAGES) {
    await page.goto(path);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
});
