#!/usr/bin/env node
/**
 * Local git guard (wired in by .githooks/* and scripts/setup-git-hooks.mjs).
 *   pre-commit            block protected-branch commits, secrets, private member data
 *   commit-msg <file>     Conventional Commits subject line
 *   pre-push <remote> <url>   (refs on stdin) block protected-branch pushes/deletes; rescan outgoing commits
 *   scan-all              every tracked and untracked-but-not-ignored file
 *   scan-history          every line ever added on any ref
 * Deliberate, per-command overrides:  ZAC_ALLOW_PROTECTED_COMMIT=1   ZAC_ALLOW_PROTECTED_PUSH=1
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { checkPath, checkRepository, isProtectedBranch, isTextFile, scanText } from './lib/patterns.mjs';

const git = (args, input) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, input, stdio: ['pipe', 'pipe', 'pipe'] });
const safe = (fn) => {
  try {
    return fn();
  } catch {
    return null;
  }
};

const TYPES = [
  'feat',
  'fix',
  'docs',
  'style',
  'refactor',
  'test',
  'chore',
  'build',
  'ci',
  'perf',
  'content',
  'security',
  'revert',
  'wip',
];
const SUBJECT = new RegExp(`^(?:${TYPES.join('|')})(?:\\([a-z0-9][a-z0-9-]*\\))?!?: \\S.{0,95}$`, 'i');

function scanFile(path, read) {
  const out = [...checkPath(path), ...checkRepository(path)].map((f) => ({ path, ...f }));
  if (isTextFile(path)) {
    const text = read();
    if (text != null)
      out.push(...[...checkRepository(path, text), ...scanText(text, { path })].map((f) => ({ path, ...f })));
  }
  return out;
}

function finish(findings, context) {
  if (!findings.length) return;
  console.error(`\n✖ git-guard: ${findings.length} finding(s) ${context}`);
  for (const f of findings.slice(0, 40)) {
    const where = f.commit ? `${f.commit.slice(0, 8)} ` : '';
    console.error(`  ${where}${f.path}${f.line ? `:${f.line}` : ''}  [${f.id}] ${f.message}`);
  }
  if (findings.length > 40) console.error(`  … and ${findings.length - 40} more`);
  console.error(
    'Remove or relocate the item. A public contact email approved by the owner goes in ALLOWED_PUBLIC_EMAILS (scripts/lib/patterns.mjs).',
  );
  process.exit(1);
}

const [mode, ...rest] = process.argv.slice(2);

if (mode === 'pre-commit') {
  const branch = safe(() => git(['rev-parse', '--abbrev-ref', 'HEAD']).trim());
  if (branch && isProtectedBranch(branch) && process.env.ZAC_ALLOW_PROTECTED_COMMIT !== '1') {
    console.error(
      `✖ git-guard: "${branch}" is the production branch. Commit on "development" or a feature branch and open a pull request.`,
    );
    process.exit(1);
  }
  const files = git(['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z']).split('\0').filter(Boolean);
  finish(
    files.flatMap((p) => scanFile(p, () => safe(() => git(['show', `:${p}`])))),
    'in staged changes',
  );
} else if (mode === 'commit-msg') {
  const subject = (
    readFileSync(rest[0], 'utf8')
      .split('\n')
      .find((l) => l.trim() && !l.startsWith('#')) ?? ''
  ).trim();
  if (!/^(Merge |Revert "|fixup! |squash! )/.test(subject) && !SUBJECT.test(subject)) {
    console.error(
      `✖ git-guard: commit subject must look like "type(scope): summary" (≤100 chars). Types: ${TYPES.join(', ')}.\n  Got: ${subject}`,
    );
    process.exit(1);
  }
} else if (mode === 'pre-push') {
  const ZERO = /^0+$/;
  const allow = process.env.ZAC_ALLOW_PROTECTED_PUSH === '1';
  const findings = [];
  for (const line of readFileSync(0, 'utf8').split('\n').filter(Boolean)) {
    const [, localSha, remoteRef, remoteSha] = line.split(' ');
    if (ZERO.test(localSha)) {
      if (!allow) {
        console.error(`✖ git-guard: refusing to delete remote ref ${remoteRef}.`);
        process.exit(1);
      }
      continue;
    }
    if (isProtectedBranch(remoteRef) && !allow) {
      console.error(
        `✖ git-guard: pushing to the production branch (${remoteRef}) is blocked. Push "development" and merge through a reviewed pull request.`,
      );
      process.exit(1);
    }
    const range = ZERO.test(remoteSha) ? [localSha, '--not', '--remotes'] : [`${remoteSha}..${localSha}`];
    for (const c of git(['rev-list', ...range])
      .split('\n')
      .filter(Boolean)) {
      const files = git(['diff-tree', '--root', '--no-commit-id', '--name-only', '-r', '--diff-filter=ACMR', '-z', c])
        .split('\0')
        .filter(Boolean);
      for (const p of files)
        findings.push(...scanFile(p, () => safe(() => git(['show', `${c}:${p}`]))).map((f) => ({ ...f, commit: c })));
    }
  }
  finish(findings, 'in commits about to be pushed');
} else if (mode === 'scan-all') {
  // List from the top of the working tree: started in a sub-folder, git would list only that folder and the scan
  // would report success having checked a fraction of the files.
  const top = git(['rev-parse', '--show-toplevel']).trim();
  const files = git(['-C', top, 'ls-files', '-co', '--exclude-standard', '-z']).split('\0').filter(Boolean);
  const findings = files.flatMap((p) => scanFile(p, () => safe(() => readFileSync(path.join(top, p), 'utf8'))));
  finish(findings, 'in the working tree');
  console.log(`✔ git-guard: ${files.length} files scanned, no secrets or private data found.`);
} else if (mode === 'scan-history') {
  const findings = [];
  const seen = new Set();
  let commit = '';
  let file = '';
  for (const l of git(['log', '--all', '-p', '-U0', '--no-color', '--format=@@commit %H']).split('\n')) {
    if (l.startsWith('@@commit ')) commit = l.slice(9);
    else if (l.startsWith('+++ b/')) {
      file = l.slice(6);
      if (!seen.has(commit + file)) {
        seen.add(commit + file);
        findings.push(...[...checkPath(file), ...checkRepository(file)].map((f) => ({ path: file, commit, ...f })));
        // Team records are judged as whole files: every version that was ever committed must have been approved.
        const version = /^content\/team\//.test(file) ? safe(() => git(['show', `${commit}:${file}`])) : null;
        if (version != null)
          findings.push(...checkRepository(file, version).map((f) => ({ path: file, commit, ...f })));
      }
    } else if (l.startsWith('+') && !l.startsWith('+++') && isTextFile(file)) {
      findings.push(...scanText(l.slice(1), { path: file }).map((f) => ({ path: file, commit, ...f, line: 0 })));
    }
  }
  finish(findings, 'in git history');
  console.log(`✔ git-guard: history scanned (${seen.size} file versions), no secrets or private data found.`);
} else {
  console.error('usage: git-guard.mjs pre-commit | commit-msg <file> | pre-push | scan-all | scan-history');
  process.exit(2);
}
