#!/usr/bin/env node
/** Enables the repository's git hooks (.githooks) for this clone. Runs from `npm install` (prepare); never fails the install. */
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync } from 'node:fs';

if (process.env.CI || !existsSync('.git') || !existsSync('.githooks')) process.exit(0);
try {
  execFileSync('git', ['config', 'core.hooksPath', '.githooks'], { stdio: 'ignore' });
  for (const h of ['pre-commit', 'commit-msg', 'pre-push']) {
    try {
      chmodSync(`.githooks/${h}`, 0o755);
    } catch {
      /* hook file missing: nothing to enable */
    }
  }
  console.log('git hooks enabled (.githooks): secret / private-data scan, protected branches, commit subjects');
} catch {
  /* not a usable git checkout */
}
