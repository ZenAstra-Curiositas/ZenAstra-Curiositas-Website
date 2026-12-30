// Menus, search, keyboard use and the states that have nothing to show yet.
import { expect, test } from '@playwright/test';
import { isNarrow } from './site.ts';

test('the main menu leads to each section', async ({ page }) => {
  await page.goto('./');
  const toggle = page.locator('[data-nav-toggle]');
  const small = await toggle.isVisible();
  const menu = page.getByRole('navigation', { name: small ? 'Mobile' : 'Primary' });
  if (small) await toggle.click();
  const links = await menu.getByRole('link').evaluateAll((all) => all.map((a) => a.getAttribute('href')!));
  expect(links.length).toBeGreaterThanOrEqual(8);
  for (const href of links) {
    await page.goto('./');
    if (small) await toggle.click();
    await menu.locator(`a[href="${href}"]`).first().click();
    await expect(page).toHaveURL((url) => url.pathname === href);
    await expect(page.locator('h1')).toBeVisible();
  }
});

test('the small-screen menu opens, closes with Escape and returns focus', async ({ page }) => {
  test.skip(!isNarrow(page), 'wide screens show the menu all the time');
  await page.goto('./');
  const toggle = page.locator('[data-nav-toggle]');
  await expect(toggle).toBeVisible();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('[data-mobile-nav]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-mobile-nav]')).toBeHidden();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toBeFocused();
});

test('search finds a page and opens it', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Search the website' }).click();
  const dialog = page.locator('[data-search-dialog]');
  await expect(dialog).toBeVisible();
  await page.locator('[data-search-input]').fill('charter');
  const first = page.locator('[data-search-results] a').first();
  await expect(first).toBeVisible();
  const href = await first.getAttribute('href');
  await page.locator('[data-search-input]').press('Enter');
  await expect(page).toHaveURL((url) => url.pathname + url.hash === href || url.pathname === href);
});

test('search says when nothing matches, opens with "/" and closes with Escape', async ({ page }) => {
  await page.goto('about/');
  await page.keyboard.press('/');
  const dialog = page.locator('[data-search-dialog]');
  await expect(dialog).toBeVisible();
  await page.locator('[data-search-input]').fill('zzqxv');
  await expect(page.locator('[data-search-message]')).toBeVisible();
  await expect(page.locator('[data-search-results] a')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('the first Tab reaches a link that skips to the content', async ({ page }) => {
  await page.goto('about/');
  await page.keyboard.press('Tab');
  const skip = page.locator(':focus');
  await expect(skip).toHaveAttribute('href', /#main/);
  await expect(skip).toBeInViewport();
});

test('contact offers email only: the official address as mail links, and no form', async ({ page }) => {
  await page.goto('contact/');
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Write to ZAC by email.' })).toBeVisible();
  const links = main.locator('a[href^="mailto:"]');
  await expect(links).toHaveCount(4); // the notice, and one for each of the three kinds of enquiry
  for (const link of await links.all()) {
    await expect(link).toHaveAttribute('href', 'mailto:zenastracuriositas@gmail.com');
    await expect(link).toHaveText('zenastracuriositas@gmail.com');
    await expect(link).toBeVisible();
  }
  await expect(page.locator('main form, main input, main textarea, [data-contact-form]')).toHaveCount(0);
});

test('the library offers web editions, not the original files', async ({ page }) => {
  await page.goto('documents/');
  await expect(page.getByRole('main')).toContainText('Web edition only');
  await expect(page.getByRole('link', { name: /PDF/ })).toHaveCount(0);
});

test('content is visible without JavaScript', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
  const page = await context.newPage();
  for (const path of ['./', 'about/', 'charter/', 'initiatives/']) {
    await page.goto(path);
    const hidden = await page
      .locator('main *')
      .evaluateAll((all) => all.filter((e) => e.textContent?.trim() && getComputedStyle(e).opacity === '0').length);
    expect(hidden, path).toBe(0);
  }
  await context.close();
});
