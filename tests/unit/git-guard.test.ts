import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { REPO, cleanUp, tempFolder, writeFiles } from '../helpers/site.ts';

const token = 'ghp_' + 'A1b2'.repeat(9); // assembled at run time: this file never contains one

/** A throwaway repository with two files at the top and one in a sub-folder. */
function repository(extra: Record<string, string> = {}) {
  const root = tempFolder('zac-git-');
  spawnSync('git', ['init', '--quiet'], { cwd: root });
  writeFiles(root, { 'readme.md': 'Hello', 'docs/notes.md': 'Notes', ...extra });
  return root;
}
const scanFrom = (cwd: string) =>
  spawnSync(process.execPath, [path.join(REPO, 'scripts', 'git-guard.mjs'), 'scan-all'], { cwd, encoding: 'utf8' });

afterAll(cleanUp);

describe('git-guard scan-all', { timeout: 30_000 }, () => {
  it('scans the whole working tree even when started in a sub-folder', () => {
    const clean = repository();
    expect(scanFrom(path.join(clean, 'docs')).stdout).toContain('2 files scanned');

    const leaking = repository({ 'config.txt': `token ${token}` });
    const result = scanFrom(path.join(leaking, 'docs'));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('config.txt:1  [github-token]');
    expect(result.stderr).not.toContain(token);
  });
});

describe('team records in a public repository', { timeout: 30_000 }, () => {
  const record = (flags: boolean) =>
    `---\nname: Synthetic Person\npublished: true\nconsentConfirmed: ${flags}\nnameVerified: true\npositionVerified: true\n---\n`;
  const git = (cwd: string, ...args: string[]) =>
    spawnSync('git', ['-c', 'user.email=t@example.org', '-c', 'user.name=t', '-c', 'core.hooksPath=', ...args], {
      cwd,
    });
  const history = (cwd: string) =>
    spawnSync(process.execPath, [path.join(REPO, 'scripts', 'git-guard.mjs'), 'scan-history'], {
      cwd,
      encoding: 'utf8',
    });

  it('accepts an approved record and refuses one without consent', () => {
    expect(scanFrom(repository({ 'content/team/a.md': record(true) })).status).toBe(0);
    const refused = scanFrom(repository({ 'content/team/a.md': record(false) }));
    expect(refused.status).toBe(1);
    expect(refused.stderr).toContain('[unapproved-record]');
  });

  it('still finds it in the history after it was removed', () => {
    const root = repository({ 'content/team/a.md': record(false) });
    git(root, 'add', '-A');
    git(root, 'commit', '--quiet', '-m', 'add');
    git(root, 'rm', '--quiet', 'content/team/a.md');
    git(root, 'commit', '--quiet', '-m', 'remove');
    const result = history(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('[unapproved-record]');
  });
});
