#!/usr/bin/env node
/**
 * SessionStart hook: prints a short, factual orientation (stdout becomes session context). Never blocks.
 * It reports what is true on disk right now, including whether the Git safeguards are actually active.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isProtectedBranch } from '../../scripts/lib/patterns.mjs';

const root = resolve(process.env.CLAUDE_PROJECT_DIR || process.cwd());
const git = (...args) => {
  const r = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', timeout: 4000 });
  return r.status === 0 ? r.stdout.trim() : '';
};

if (git('rev-parse', '--is-inside-work-tree') !== 'true') process.exit(0);

const branch = git('branch', '--show-current') || '(detached HEAD)';
const dirty = git('status', '--porcelain').split('\n').filter(Boolean).length;
const last = git('log', '-1', '--format=%h %s') || 'no commits';
const hooksActive = git('config', 'core.hooksPath') === '.githooks';

const lines = [
  'ZAC project orientation (generated at session start; verify before relying on it):',
  `- Branch: ${branch} | uncommitted entries: ${dirty} | last commit: ${last}`,
  `- Git safeguards: ${hooksActive ? 'ACTIVE (core.hooksPath=.githooks)' : 'NOT ACTIVE: run `npm install` (prepare script) before committing'}`,
  `- Handover: ${existsSync(join(root, 'PROJECT_STATUS.md')) ? 'read PROJECT_STATUS.md first' : 'PROJECT_STATUS.md is MISSING: create it'}`,
  '- Standing rules are in CLAUDE.md. Never report a check as passed unless it was run and its output read. Never push without the owner’s approval.',
];
if (isProtectedBranch(branch))
  lines.push(`- WARNING: "${branch}" is a protected branch. Switch to development before changing anything.`);
console.log(lines.join('\n'));
