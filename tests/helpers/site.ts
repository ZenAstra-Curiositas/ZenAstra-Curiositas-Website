// Disposable copies and hand-made fixtures for tests of the build gates. Everything lives in the system temp folder:
// nothing is ever written into the project's own content.
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO = fileURLToPath(new URL('../../', import.meta.url)).replace(/[\\/]$/, '');

const made: string[] = [];

/** An empty temporary folder, removed by `cleanUp()`. */
export function tempFolder(label = 'zac-test-'): string {
  const dir = mkdtempSync(path.join(tmpdir(), label));
  made.push(dir);
  return dir;
}

/** A copy of the parts of the project the content validator reads. */
export function copyOfProject(): string {
  const root = tempFolder('zac-site-');
  for (const dir of ['content', 'public', 'src/pages', 'src/assets'])
    cpSync(path.join(REPO, dir), path.join(root, dir), { recursive: true });
  return root;
}

/** Write `files` (relative path → text or bytes) under `root`, creating folders as needed. */
export function writeFiles(root: string, files: Record<string, string | Uint8Array>): void {
  for (const [rel, data] of Object.entries(files)) {
    const file = path.join(root, rel);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, data);
  }
}

export function cleanUp(): void {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
}
