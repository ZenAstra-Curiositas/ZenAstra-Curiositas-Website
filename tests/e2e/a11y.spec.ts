// Automated accessibility checks (axe). They find many problems but cannot show that a page conforms to WCAG.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { isNarrow, PAGES } from './site.ts';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

async function violations(page: Page) {
  const { violations: found } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  return found.map(
    (v) =>
      `${v.id}: ${v.nodes
        .slice(0, 3)
        .map((n) => n.target.join(' '))
        .join(' | ')}`,
  );
}

// Content that fades in on scroll is checked as it looks once shown.
test.use({ contextOptions: { reducedMotion: 'reduce' } });

for (const path of [...PAGES, 'no-such-page/']) {
  test(`@a11y ${path}`, async ({ page }) => {
    await page.goto(path);
    expect(await violations(page)).toEqual([]);
  });
}

test('@a11y search open with results', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Search the website' }).click();
  await page.locator('[data-search-input]').fill('science');
  await expect(page.locator('[data-search-results] a').first()).toBeVisible();
  expect(await violations(page)).toEqual([]);
});

test('@a11y small-screen menu open', async ({ page }) => {
  test.skip(!isNarrow(page), 'wide screens have no menu button');
  await page.goto('./');
  const toggle = page.locator('[data-nav-toggle]');
  await expect(toggle).toBeVisible();
  await toggle.click();
  expect(await violations(page)).toEqual([]);
});

test('@a11y reduced motion stops animation and keeps everything visible', async ({ page }) => {
  await page.goto('./');
  const moving = await page.locator('body *').evaluateAll(
    (all) =>
      all.filter((e) => {
        const s = getComputedStyle(e);
        const long = (v: string) => v.split(',').some((d) => parseFloat(d) > 0.05);
        return (s.animationName !== 'none' && long(s.animationDuration)) || long(s.transitionDuration);
      }).length,
  );
  expect(moving).toBe(0);
  const hidden = await page
    .locator('main *')
    .evaluateAll((all) => all.filter((e) => e.textContent?.trim() && getComputedStyle(e).opacity === '0').length);
  expect(hidden).toBe(0);
});
