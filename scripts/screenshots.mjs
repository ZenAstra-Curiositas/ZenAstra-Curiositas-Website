#!/usr/bin/env node
/**
 * Full-page screenshots of the BUILT site at three widths, for visual review. A green build is not a finished
 * design: look at the images.
 *   node scripts/screenshots.mjs [--base /repo/] [--out reports/screenshots] [--scale 1] [path ...]
 * Paths are relative to the site root ("about/"); the default is the home page.
 */
// `document` below runs inside the browser page (page.evaluate), not in Node.
/* global document */
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { normaliseBase, startServer } from './lib/serve.mjs';

const argv = process.argv.slice(2);
const valued = new Set(['--base', '--out', '--scale', '--dir']);
const opt = (name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback);
const paths = argv.filter((a, i) => !a.startsWith('--') && !valued.has(argv[i - 1]));
const base = normaliseBase(opt('--base', process.env.E2E_BASE_PATH ?? '/'));
const dir = opt('--dir', 'dist');
const out = opt('--out', 'reports/screenshots');
const scale = Number(opt('--scale', 1));
const slug = (p) => p.replace(/^\/+|\/+$/g, '').replace(/[^\w]+/g, '-') || 'home';

mkdirSync(out, { recursive: true });
const server = await startServer({ dir, port: 0, base });
const origin = `http://127.0.0.1:${server.address().port}${base}`;
const browser = await chromium.launch();
try {
  for (const [name, width, height] of [
    ['mobile', 390, 844],
    ['tablet', 820, 1180],
    ['desktop', 1440, 900],
  ]) {
    const ctx = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: scale,
      reducedMotion: 'reduce', // reveal animations must not leave content hidden in a screenshot
      isMobile: name === 'mobile',
      hasTouch: name !== 'desktop',
    });
    const page = await ctx.newPage();
    for (const p of paths.length ? paths : ['']) {
      await page.goto(origin + p, { waitUntil: 'networkidle' });
      await page.evaluate(() => document.fonts.ready);
      // Scroll through once so lazy images below the fold load, as they would for a real visitor.
      await page.evaluate(async () => {
        for (let y = 0; y < document.documentElement.scrollHeight; y += globalThis.innerHeight) {
          globalThis.scrollTo(0, y);
          await new Promise((r) => setTimeout(r, 40));
        }
        globalThis.scrollTo(0, 0);
      });
      await page.waitForFunction(() => Array.from(document.images).every((i) => i.complete), null, { timeout: 5000 });
      const file = `${out}/${slug(p)}-${name}.png`;
      await page.screenshot({ path: file, fullPage: true });
      console.log(file);
    }
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}
