// The pages of the built site, read from its sitemap, as paths relative to the base path.
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';

const sitemap = readFileSync(new URL('../../dist/sitemap-0.xml', import.meta.url), 'utf8');
const paths = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
const home = paths.reduce((a, b) => (a.length <= b.length ? a : b));
export const PAGES = paths.map((p) => p.slice(home.length) || './');

/** The menu button replaces the menu below 1081px (src/styles/layout.css). Deciding from the width, not from
    what is visible, means a missing button fails the test instead of skipping it. */
export const isNarrow = (page: Page): boolean => (page.viewportSize()?.width ?? 0) < 1081;
