#!/usr/bin/env node
/**
 * Link check of the built site. `npm run build` runs it after `astro build`; the rules are in scripts/lib/links.mjs.
 * It reads BASE_PATH and SITE_URL, the same variables the build used.
 *
 *   node scripts/check-links.mjs [--root <project folder>]
 *
 * Exit code: 0 every internal link resolves · 1 broken links · 2 there is no built site to check.
 */
import path from 'node:path';
import { parseCli } from './lib/cli.mjs';
import { isFile } from './lib/content-files.mjs';
import { checkLinks } from './lib/links.mjs';
import { normaliseBase } from './prepare-site.mjs';

const { root } = parseCli('check-links');
const dist = path.join(root, 'dist');
if (!isFile(path.join(dist, 'index.html'))) {
  console.error('check-links: there is no built site in dist/, so nothing was checked. Run the build first.');
  process.exit(2);
}
const base = normaliseBase();
const { problems, links, pages } = checkLinks({ dist, base, site: process.env.SITE_URL || undefined });
for (const p of problems.slice(0, 50)) console.error(`  ERROR dist/${p.file}: "${p.url}" ${p.why}`);
if (problems.length > 50) console.error(`  … and ${problems.length - 50} more`);
console.log(
  `check-links: ${pages} pages, ${links} internal links checked (base "${base}"), ${problems.length} problem(s)`,
);
process.exitCode = problems.length ? 1 : 0;
