/**
 * Small, dependency-light readers for the repository's content files, shared by the build scripts
 * (validate-content, privacy-audit, export-register). They never print the content they read.
 */
import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';

export const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');

/** Recursively list files (sorted, POSIX-style relative paths) whose extension is in `exts`. */
/** @param {string} dir @param {string[] | null} [exts] */
export function listFiles(dir, exts = null) {
  if (!existsSync(dir)) return [];
  const out = [];
  const walk = (d) => {
    for (const entry of readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(d, entry.name);
      if (entry.isDirectory()) walk(p);
      else if (!exts || exts.includes(path.extname(entry.name).toLowerCase())) out.push(p);
    }
  };
  walk(dir);
  return out;
}

export const toPosix = (p) => p.split(path.sep).join('/');

/** Split `---` front matter from the body. `data` is null when the file has no front matter. */
export function parseFrontMatter(raw) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(raw);
  if (!m) return { data: null, body: raw };
  return { data: YAML.parse(m[1]) ?? {}, body: m[2] };
}

/**
 * Read every Markdown entry of a content collection. Parse failures are returned, not thrown,
 * so a validator can report all of them at once.
 */
export function readCollection(root, dir, folder = 'content') {
  const base = path.join(root, folder, dir);
  return listFiles(base, ['.md']).map((file) => {
    const rel = toPosix(path.relative(root, file));
    const id = toPosix(path.relative(base, file)).replace(/\.md$/i, '');
    try {
      const { data, body } = parseFrontMatter(readFileSync(file, 'utf8'));
      return { id, file: rel, data, body, error: data === null ? 'Missing front matter (--- block)' : null };
    } catch (err) {
      return { id, file: rel, data: null, body: '', error: `YAML parse error: ${err.message.split('\n')[0]}` };
    }
  });
}

/** Read one YAML data file; returns { data, error }. */
export function readYaml(root, relPath) {
  const file = path.join(root, 'content', relPath);
  if (!existsSync(file)) return { data: null, error: 'File is missing' };
  try {
    return { data: YAML.parse(readFileSync(file, 'utf8')), error: null };
  } catch (err) {
    return { data: null, error: `YAML parse error: ${err.message.split('\n')[0]}` };
  }
}

export const isFile = (p) => {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
};

export const isDirectory = (p) => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

/**
 * Is `rel` (slash separated) a file under `base`, spelled exactly so? GitHub Pages is case-sensitive while Windows and
 * macOS are not, so a plain existence check would pass a link there that breaks on the published site.
 */
export function isFileExact(base, rel) {
  const parts = rel.split('/').filter(Boolean);
  let current = base;
  for (const part of parts) {
    let names;
    try {
      names = readdirSync(current);
    } catch {
      return false;
    }
    if (!names.includes(part)) return false; // also rejects "." and "..", which are never listed
    current = path.join(current, part);
  }
  return parts.length > 0 && isFile(current);
}

/**
 * Symbolic links at or below `dir`. Published folders must hold real files only: the build would copy whatever a link
 * points to (possibly a private file), and a linked folder would be skipped by the content checks.
 */
export function findSymlinks(dir) {
  let stat;
  try {
    stat = lstatSync(dir);
  } catch {
    return [];
  }
  if (stat.isSymbolicLink()) return [dir];
  if (!stat.isDirectory()) return [];
  return readdirSync(dir)
    .sort((a, b) => a.localeCompare(b))
    .flatMap((name) => findSymlinks(path.join(dir, name)));
}
