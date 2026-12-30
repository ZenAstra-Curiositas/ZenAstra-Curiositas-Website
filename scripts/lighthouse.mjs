#!/usr/bin/env node
/**
 * Lighthouse budgets for the BUILT site (mobile and desktop presets). Exits 1 when a score is below its minimum.
 *   node scripts/lighthouse.mjs [--dir dist] [--base /repo/] [--paths ,about/,contact/] [--presets mobile,desktop]
 * Minimums (0–1) via LH_MIN_PERFORMANCE / LH_MIN_ACCESSIBILITY / LH_MIN_BEST_PRACTICES / LH_MIN_SEO.
 * Chrome comes from CHROME_PATH when set (otherwise chrome-launcher looks for an installed Chrome).
 *
 * NOTE: Lighthouse must run as an ASYNC child process. The page server lives in this process, so a blocking
 * spawnSync would starve it and Lighthouse would wait for a page that can never load.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { normaliseBase, startServer } from './lib/serve.mjs';

const argv = process.argv.slice(2);
const opt = (name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback);
const dir = opt('--dir', 'dist');
const base = normaliseBase(opt('--base', process.env.E2E_BASE_PATH ?? '/'));
const presets = opt('--presets', 'mobile,desktop').split(',').filter(Boolean);
const defaults = ['', 'about/', 'initiatives/', 'publications/', 'media/', 'documents/', 'contact/'].filter((p) =>
  existsSync(`${dir}/${p}index.html`),
);
const paths = argv.includes('--paths') ? opt('--paths', '').split(',') : defaults;
const min = {
  performance: Number(process.env.LH_MIN_PERFORMANCE ?? 0.9),
  accessibility: Number(process.env.LH_MIN_ACCESSIBILITY ?? 0.95),
  'best-practices': Number(process.env.LH_MIN_BEST_PRACTICES ?? 0.95),
  seo: Number(process.env.LH_MIN_SEO ?? 0.95),
};
const cli = 'node_modules/lighthouse/cli/index.js';
const RUN_TIMEOUT_MS = 150_000;

if (!existsSync(cli) || !existsSync(`${dir}/index.html`)) {
  console.error(
    `✖ ${!existsSync(cli) ? 'lighthouse is not installed (npm install)' : `${dir}/ is missing: run npm run build first`}`,
  );
  process.exit(1);
}

/** Run Lighthouse without blocking the event loop; terminate it (SIGTERM, then SIGKILL) if it overruns. */
const run = (args) =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, [cli, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    const term = setTimeout(() => {
      stderr += '\n(timed out)';
      child.kill('SIGTERM');
      setTimeout(() => child.kill('SIGKILL'), 5000).unref();
    }, RUN_TIMEOUT_MS);
    child.on('close', (status) => {
      clearTimeout(term);
      resolve({ status, stdout, stderr });
    });
  });

mkdirSync('reports/lighthouse', { recursive: true });
const server = await startServer({ dir, port: 0, base });
const origin = `http://127.0.0.1:${server.address().port}${base}`;
let failed = 0;
console.log(`${'page'.padEnd(24)} ${'preset'.padEnd(8)} perf  a11y  best  seo   result`);
for (const p of paths) {
  for (const preset of presets) {
    const file = `reports/lighthouse/${p.replace(/\/+$/g, '').replace(/[^\w]+/g, '-') || 'home'}-${preset}.json`;
    const r = await run([
      origin + p,
      '--quiet',
      '--output=json',
      `--output-path=${file}`,
      '--only-categories=performance,accessibility,best-practices,seo',
      '--chrome-flags=--headless=new --no-sandbox --disable-gpu --disable-dev-shm-usage',
      ...(preset === 'desktop' ? ['--preset=desktop'] : []),
    ]);
    if (r.status !== 0 || !existsSync(file)) {
      failed++;
      const why = (r.stderr || r.stdout || 'no output').trim().split('\n').slice(-2).join(' | ');
      console.log(`${('/' + p).padEnd(24)} ${preset.padEnd(8)} ✖ lighthouse failed: ${why}`);
      continue;
    }
    const cats = JSON.parse(readFileSync(file, 'utf8')).categories;
    const score = (k) => cats[k].score ?? 0;
    const below = Object.keys(min).filter((k) => score(k) < min[k]);
    if (below.length) failed++;
    const cell = (k) => String(Math.round(score(k) * 100)).padEnd(5);
    const verdict = below.length ? `✖ below minimum: ${below.join(', ')}` : '✔';
    console.log(
      `${('/' + p).padEnd(24)} ${preset.padEnd(8)} ${cell('performance')} ${cell('accessibility')} ${cell('best-practices')} ${cell('seo')} ${verdict}`,
    );
  }
}
server.close();
console.log(
  `\nMinimums: ${Object.entries(min)
    .map(([k, v]) => `${k} ${Math.round(v * 100)}`)
    .join(', ')}. JSON reports: reports/lighthouse/`,
);
process.exit(failed ? 1 : 0);
