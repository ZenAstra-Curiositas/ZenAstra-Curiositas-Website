import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { isEntryPoint } from '../../scripts/lib/entry.mjs';
import { validateContent } from '../../scripts/lib/validate.mjs';
import { REPO, cleanUp, copyOfProject, tempFolder, writeFiles } from '../helpers/site.ts';

const SCRIPT = path.join(REPO, 'scripts', 'validate-content.mjs');
const run = (args: string[] = [], { cwd = REPO, script = SCRIPT } = {}) =>
  spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8' });
const checked = (stdout: string) => Number(/validate-content: (\d+) files checked, 0 error/.exec(stdout)?.[1] ?? 0);

/** Every entry and settings file in content/: the validator must check each of them, not merely some. */
const CONTENT_FILES = readdirSync(path.join(REPO, 'content'), { recursive: true, encoding: 'utf8' }).filter((f) =>
  /\.(md|ya?ml)$/.test(f),
).length;
const announcement = (body: string) =>
  `---\ntitle: A test notice\ndate: 2026-12-01\nsummary: Synthetic.\nstatus: published\n---\n\n${body}\n`;
const messages = (root: string) => validateContent({ root }).errors.map((e) => `${e.file}: ${e.msg}`);

afterAll(cleanUp);

describe('validate-content command', { timeout: 60_000 }, () => {
  it('validates the project when run from its root', () => {
    const result = run();
    expect(result.status, result.stderr).toBe(0);
    expect(CONTENT_FILES).toBeGreaterThan(20);
    expect(checked(result.stdout)).toBe(CONTENT_FILES);
  });

  it('gives the same result from another working folder', () => {
    const inside = run();
    const outside = run([], { cwd: tmpdir() });
    expect(outside.status, outside.stderr).toBe(0);
    expect(checked(outside.stdout)).toBe(checked(inside.stdout));
  });

  it('still validates when reached through a symbolic link', () => {
    const holder = tempFolder();
    symlinkSync(REPO, path.join(holder, 'linked'), 'dir');
    const script = path.join(holder, 'linked', 'scripts', 'validate-content.mjs');
    expect(checked(run([], { script }).stdout)).toBe(CONTENT_FILES);

    // And it really validates: a broken project makes the linked command fail.
    const broken = copyOfProject();
    rmSync(path.join(broken, 'content', 'settings', 'site.yml'));
    const result = run(['--root', broken], { script });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('content/settings/site.yml: Required data file is missing');
  });

  it('checks the folder given with --root, resolved from the current folder', () => {
    const root = copyOfProject();
    const relative = ['--root', path.basename(root)];
    expect(run(relative, { cwd: path.dirname(root) }).status).toBe(0);
    writeFiles(root, { 'content/announcements/broken.md': '---\ndate: 2026-12-01\n---\n' });
    const result = run(relative, { cwd: path.dirname(root) });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('content/announcements/broken.md');
  });

  it.each([[['--root']], [['--root', '--quiet']], [['--root=']]])('rejects %j: no folder given', (args) => {
    const result = run(args);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('--root needs a folder');
    expect(result.stdout).not.toContain('files checked');
  });

  it('rejects a folder that does not exist, or is not the project', () => {
    const missing = run(['--root', path.join(tempFolder(), 'nowhere')]);
    expect([missing.status, missing.stderr.includes('is not a folder')]).toEqual([2, true]);
    const other = run(['--root', tempFolder()]);
    expect([other.status, other.stderr.includes('not the website project folder')]).toEqual([2, true]);
  });

  it('rejects an unknown option instead of ignoring it', () => {
    const result = run(['--quite']);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('--quite');
  });
});

describe('validation of folders and links', { timeout: 60_000 }, () => {
  it('accepts a folder in public/ as a page only when it has an index.html', () => {
    const root = copyOfProject();
    mkdirSync(path.join(root, 'public', 'press'));
    writeFiles(root, { 'content/announcements/t.md': announcement('See [the press folder](/press/).') });
    expect(messages(root)).toEqual([
      'content/announcements/t.md: Internal link "/press/" does not match any page or file',
    ]);
    writeFiles(root, { 'public/press/index.html': '<!doctype html><title>Press</title>' });
    expect(messages(root)).toEqual([]);
  });

  it('is case-sensitive, like the published site', () => {
    const root = copyOfProject();
    writeFiles(root, {
      'content/announcements/t.md': announcement('[PDF](/documents/zac-founding-declaration.pdf)'),
    });
    expect(messages(root).join()).toContain('zac-founding-declaration.pdf" does not match');
  });

  it('reports a missing collection folder instead of passing with nothing checked', () => {
    const root = copyOfProject();
    rmSync(path.join(root, 'content', 'articles'), { recursive: true });
    expect(messages(root).join()).toContain('content/articles: Folder is missing');
  });

  it('refuses symbolic links in published folders', () => {
    const root = copyOfProject();
    const outside = tempFolder();
    writeFiles(outside, { 'private.txt': 'not for publication' });
    symlinkSync(path.join(outside, 'private.txt'), path.join(root, 'public', 'notes.txt'));
    symlinkSync(outside, path.join(root, 'content', 'initiatives', 'linked'), 'dir');
    const found = messages(root);
    expect(found.join('\n')).toContain('public/notes.txt: Symbolic links are not allowed');
    expect(found.join('\n')).toContain('content/initiatives/linked: Symbolic links are not allowed');
  });
});

describe('isEntryPoint', () => {
  it('recognises a script reached through a link, and nothing else', () => {
    const holder = tempFolder();
    symlinkSync(SCRIPT, path.join(holder, 'alias.mjs'));
    const url = new URL(`file://${SCRIPT}`).href;
    expect(isEntryPoint(url, path.join(holder, 'alias.mjs'))).toBe(true);
    expect(isEntryPoint(url, path.join(REPO, 'scripts', 'contrast.mjs'))).toBe(false);
    expect(isEntryPoint(url, path.join(holder, 'missing.mjs'))).toBe(false);
    expect(isEntryPoint(url, undefined)).toBe(false);
  });
});
