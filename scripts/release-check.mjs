#!/usr/bin/env node
/**
 * Release gate. Runs every check and reports PASS / FAIL / NOT RUN honestly; writes reports/release-check.md.
 * It NEVER deploys, pushes or merges: a human does that after reading the report.
 *   node scripts/release-check.mjs [--skip=e2e,lighthouse] [--fast]    (--fast skips build, e2e, a11y, lighthouse)
 * The site is built twice: at the root path, and as GitHub Pages serves it (SITE_URL and BASE_PATH override the
 * defaults below). The browser checks and Lighthouse use the second build.
 * Exit code: 0 every check ran and passed · 1 a check failed · 2 wrong arguments · 3 passed but incomplete.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { isProtectedBranch } from './lib/patterns.mjs';
import { skippedIds, verdict } from './lib/release.mjs';

const args = process.argv.slice(2);
const git = (a) => spawnSync('git', a, { encoding: 'utf8' }).stdout.trim();

const SITE_URL = process.env.SITE_URL || 'https://zenastra-curiositas.github.io';
const BASE_PATH = process.env.BASE_PATH || '/ZenAstra-Curiositas-Website-';
const root = { SITE_URL, BASE_PATH: '/' };
const pages = { SITE_URL, BASE_PATH, E2E_BASE_PATH: BASE_PATH };
const audit = ['node', 'scripts/privacy-audit.mjs', '--dist', '--release'];

const steps = [
  {
    id: 'branch',
    label: 'Not on the production branch',
    fn: () =>
      isProtectedBranch(git(['rev-parse', '--abbrev-ref', 'HEAD']))
        ? 'on a protected branch: release candidates are built from development'
        : null,
  },
  {
    id: 'tree',
    label: 'Working tree clean (everything committed)',
    fn: () => (git(['status', '--porcelain']) ? 'uncommitted changes present' : null),
  },
  { id: 'deps', label: 'npm audit: no known vulnerabilities', cmd: ['npm', 'audit', '--audit-level=low'] },
  {
    id: 'secrets',
    label: 'No secrets or private data in tracked files',
    cmd: ['node', 'scripts/git-guard.mjs', 'scan-all'],
  },
  {
    id: 'history',
    label: 'No secrets or private data anywhere in the history',
    cmd: ['node', 'scripts/git-guard.mjs', 'scan-history'],
  },
  { id: 'lint', label: 'ESLint', cmd: ['npm', 'run', 'lint', '--silent'] },
  { id: 'format', label: 'Prettier', cmd: ['npm', 'run', 'format:check', '--silent'] },
  { id: 'astro', label: 'Astro diagnostics', cmd: ['npm', 'run', 'check', '--silent'] },
  { id: 'types', label: 'TypeScript', cmd: ['npx', 'tsc', '--noEmit'] },
  { id: 'unit', label: 'Unit and integration tests (Vitest)', cmd: ['npm', 'test', '--silent'] },
  { id: 'design', label: 'Design-token lint', cmd: ['npm', 'run', 'design:lint', '--silent'] },
  { id: 'validate', label: 'Content validation', cmd: ['node', 'scripts/validate-content.mjs'] },
  { id: 'build', label: 'Production build and link check, root path', cmd: ['npm', 'run', 'build'], env: root },
  { id: 'privacy-dist', label: 'Privacy release gate, root build', cmd: audit, env: root },
  { id: 'pages-build', label: 'Production build and link check, Pages path', cmd: ['npm', 'run', 'build'], env: pages },
  { id: 'pages-privacy', label: 'Privacy release gate, Pages build', cmd: audit, env: pages },
  {
    id: 'e2e',
    label: 'End-to-end tests (3 viewports)',
    cmd: ['npx', 'playwright', 'test', '--grep-invert', '@a11y'],
    env: pages,
  },
  {
    id: 'a11y',
    label: 'Accessibility (axe, 3 viewports)',
    cmd: ['npx', 'playwright', 'test', '--grep', '@a11y'],
    env: pages,
  },
  { id: 'lighthouse', label: 'Lighthouse budgets', cmd: ['npm', 'run', 'lighthouse'], env: pages },
];

let skip;
try {
  skip = skippedIds(
    args,
    steps.map((s) => s.id),
  );
} catch (e) {
  console.error(e.message);
  process.exit(2);
}

const results = [];
for (const s of steps) {
  const t0 = Date.now();
  let status,
    detail = '';
  if (skip.has(s.id)) [status, detail] = ['NOT RUN', 'skipped by flag'];
  else if (s.fn) {
    const problem = s.fn();
    [status, detail] = problem ? ['FAIL', problem] : ['PASS', ''];
  } else {
    const r = spawnSync(s.cmd[0], s.cmd.slice(1), {
      encoding: 'utf8',
      maxBuffer: 128 * 1024 * 1024,
      env: { ...process.env, ...s.env },
    });
    status = r.status === 0 ? 'PASS' : 'FAIL';
    const out = `${r.stdout}\n${r.stderr}`.trim().split('\n');
    if (status === 'FAIL') detail = out.slice(-14).join('\n');
    if (s.id === 'lighthouse') console.log(r.stdout.trim()); // the scores are part of the evidence
  }
  results.push({ ...s, status, detail, secs: ((Date.now() - t0) / 1000).toFixed(1) });
  console.log(
    `${status === 'PASS' ? '✔' : status === 'FAIL' ? '✖' : '○'} ${status.padEnd(7)} ${s.label} (${results.at(-1).secs}s)${status === 'NOT RUN' ? ` - ${detail}` : ''}`,
  );
}

const fails = results.filter((r) => r.status === 'FAIL');
const outcome = verdict(results);
const report = [
  '# Release check',
  '',
  `- Commit: \`${git(['rev-parse', '--short', 'HEAD'])}\` on \`${git(['rev-parse', '--abbrev-ref', 'HEAD'])}\``,
  `- Run at: ${new Date().toISOString()}`,
  `- **${outcome.text}**`,
  '',
  '| Result | Check | Time |',
  '|---|---|---|',
  ...results.map((r) => `| ${r.status} | ${r.label}${r.status === 'NOT RUN' ? ` (${r.detail})` : ''} | ${r.secs}s |`),
  ...fails.flatMap((r) => ['', `### ${r.label}`, '```', r.detail, '```']),
].join('\n');
mkdirSync('reports', { recursive: true });
writeFileSync('reports/release-check.md', report + '\n');
console.log(`\n${outcome.text}\nReport: reports/release-check.md`);
process.exit(outcome.code);
