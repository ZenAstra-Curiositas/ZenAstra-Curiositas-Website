/**
 * The content rules behind `npm run validate` (command: scripts/validate-content.mjs).
 *
 * It validates every content file against the SAME Zod schemas the site uses (src/lib/schemas.ts), then checks
 * the things a schema cannot: referenced PDFs and images exist, internal links resolve to real routes, slugs and
 * and team profiles respect the privacy gate.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { visit } from 'unist-util-visit';
import * as S from '../../src/lib/schemas.ts';
import {
  REPO_ROOT,
  findSymlinks,
  isDirectory,
  isFileExact,
  listFiles,
  readCollection,
  readYaml,
  toPosix,
} from './content-files.mjs';

/** Data files and the schema that governs them. Anything not listed here is reported, never silently skipped. */
export const SINGLETONS = {
  'settings/site.yml': 'siteSchema',
  'settings/navigation.yml': 'navigationSchema',
  'settings/footer.yml': 'footerSchema',
  'settings/contact.yml': 'contactSchema',
  'settings/social.yml': 'socialSchema',
  'settings/taxonomies.yml': 'taxonomiesSchema',
  'foundation/identity.yml': 'identitySchema',
  'foundation/principles.yml': 'principlesSchema',
  'foundation/values.yml': 'valuesSchema',
  'foundation/roles.yml': 'rolesSchema',
  'foundation/disciplines.yml': 'disciplinesSchema',
  'foundation/publication-standards.yml': 'standardsSchema',
  'pages/home.yml': 'homeSchema',
  'pages/about.yml': 'aboutSchema',
  'pages/governance.yml': 'governanceSchema',
  'pages/declaration.yml': 'declarationSchema',
  'pages/charter.yml': 'charterSchema',
  'pages/privacy.yml': 'privacySchema',
};

export const COLLECTIONS = {
  articles: 'articleSchema',
  videos: 'videoSchema',
  initiatives: 'initiativeSchema',
  team: 'teamSchema',
  announcements: 'announcementSchema',
  documents: 'documentSchema',
};

/** URL prefix of the detail pages of each collection (the first path segment of /<prefix>/<id>/). */
const DETAIL_ROUTES = {
  initiatives: 'initiatives',
  articles: 'publications',
  videos: 'media',
  documents: 'documents',
  announcements: 'announcements',
};

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const fmtIssues = (error) =>
  error.issues.map((i) => `${i.path.length ? i.path.join('.') : '(root)'}: ${i.message}`).join('; ');

/** Addresses of Markdown images held on another host (the site never loads them: see src/lib/markdown.ts). */
export function externalImages(markdown) {
  if (!markdown.includes('![')) return [];
  const tree = unified().use(remarkParse).use(remarkGfm).parse(markdown);
  const definitions = new Map();
  visit(tree, 'definition', (n) => definitions.set(n.identifier, n.url));
  const found = [];
  visit(tree, ['image', 'imageReference'], (n) => {
    const url = n.type === 'image' ? n.url : definitions.get(n.identifier);
    if (url && /^(https?:)?\/\//i.test(url)) found.push(url);
  });
  return found;
}

/** Static routes implied by src/pages, plus dynamic-route prefixes. */
function discoverRoutes(root) {
  const pagesDir = path.join(root, 'src', 'pages');
  const exact = new Set();
  const dynamicPrefixes = new Set();
  for (const file of listFiles(pagesDir, ['.astro', '.ts', '.md', '.mdx'])) {
    let rel = toPosix(path.relative(pagesDir, file));
    if (/\.(astro|md|mdx)$/.test(rel)) {
      rel = rel.replace(/\.(astro|md|mdx)$/, '');
      const segs = rel.split('/');
      if (segs.at(-1) === 'index') segs.pop();
      if (segs.some((s) => /^\[.+\]$/.test(s))) {
        dynamicPrefixes.add(segs.filter((s) => !/^\[.+\]$/.test(s)).join('/'));
      } else exact.add('/' + segs.join('/') + (segs.length ? '/' : ''));
    } else {
      // endpoint such as search-index.json.ts → /search-index.json
      exact.add('/' + rel.replace(/\.ts$/, ''));
    }
  }
  return { exact, dynamicPrefixes };
}

export function validateContent({ root = REPO_ROOT } = {}) {
  const errors = [];
  const warnings = [];
  const stats = { files: 0 };
  const err = (file, msg) => errors.push({ file, msg });
  const warn = (file, msg) => warnings.push({ file, msg });

  const parsedYaml = {};
  const parsedColl = {};
  const linkSources = []; // { file, url }

  const collectUrls = (file, value, keyName = '') => {
    if (typeof value === 'string') {
      for (const url of externalImages(value))
        err(file, `Image "${url}" is on another host: upload it to this site instead`);
      if (/^(url|htmlPage|link|href)$/.test(keyName) && value.startsWith('/')) linkSources.push({ file, url: value });
      for (const m of value.matchAll(/\]\((\/[^)\s]*)\)/g)) linkSources.push({ file, url: m[1] });
    } else if (Array.isArray(value)) value.forEach((v) => collectUrls(file, v, keyName));
    else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) collectUrls(file, v, k);
  };

  // ---- 0. Folder structure --------------------------------------------------------------------------------
  // A missing folder would otherwise be read as "no entries" and pass without anything being checked.
  for (const dir of Object.keys(COLLECTIONS)) {
    if (!isDirectory(path.join(root, 'content', dir)))
      err(`content/${dir}`, 'Folder is missing: keep it (with its .gitkeep file) even while it holds no entries');
  }
  for (const dir of ['content', 'public', 'src']) {
    for (const link of findSymlinks(path.join(root, dir)))
      err(toPosix(path.relative(root, link)), 'Symbolic links are not allowed here: use a real file or folder');
  }

  // ---- 1. Singleton YAML files ---------------------------------------------------------------------------
  for (const [rel, schemaName] of Object.entries(SINGLETONS)) {
    const schema = S[schemaName];
    const fileLabel = `content/${rel}`;
    const { data, error } = readYaml(root, rel);
    if (error === 'File is missing') {
      // Optional pages (e.g. privacy.yml before it exists) are only an error when their schema exists.
      if (schema) err(fileLabel, 'Required data file is missing');
      continue;
    }
    stats.files++;
    if (error) {
      err(fileLabel, error);
      continue;
    }
    if (!schema) {
      warn(fileLabel, `No schema "${schemaName}" is exported from src/lib/schemas.ts, so this file is unvalidated`);
      continue;
    }
    const parsed = schema.safeParse(data);
    if (!parsed.success) err(fileLabel, fmtIssues(parsed.error));
    else parsedYaml[rel] = parsed.data;
    collectUrls(fileLabel, data);
  }
  for (const file of listFiles(path.join(root, 'content'), ['.yml', '.yaml'])) {
    const rel = toPosix(path.relative(path.join(root, 'content'), file));
    if (!(rel in SINGLETONS))
      warn(`content/${rel}`, 'Data file has no registered schema (scripts/validate-content.mjs)');
  }

  // ---- 2. Markdown collections ---------------------------------------------------------------------------
  for (const [dir, schemaName] of Object.entries(COLLECTIONS)) {
    const schema = S[schemaName];
    const entries = readCollection(root, dir);
    parsedColl[dir] = [];
    for (const e of entries) {
      stats.files++;
      if (e.error) {
        err(e.file, e.error);
        continue;
      }
      if (!SLUG.test(e.id)) err(e.file, `File name "${e.id}" must be lower-case words joined by hyphens`);
      const parsed = schema.safeParse(e.data);
      if (!parsed.success) {
        err(e.file, fmtIssues(parsed.error));
        continue;
      }
      parsedColl[dir].push({ ...e, parsed: parsed.data });
      collectUrls(e.file, e.data);
      collectUrls(e.file, e.body);
      if (/<script\b|javascript:/i.test(e.body) || /<script\b|javascript:/i.test(JSON.stringify(e.data)))
        err(e.file, 'Contains <script> or a javascript: link; content must be plain Markdown');
    }
  }

  // ---- 3. Cross-file rules -------------------------------------------------------------------------------
  const publicRoot = path.join(root, 'public');
  const assetRoot = path.join(root, 'src', 'assets');
  const imageExists = (p) => {
    if (!p) return true;
    if (p.startsWith('/src/assets/')) return isFileExact(root, p.slice(1));
    if (p.startsWith('/')) return isFileExact(publicRoot, p.slice(1));
    return false;
  };
  const checkImage = (file, label, p) => {
    if (p && !imageExists(p)) err(file, `${label} "${p}" does not exist (uploads live in src/assets/uploads)`);
  };

  const site = parsedYaml['settings/site.yml'];
  if (site) checkImage('content/settings/site.yml', 'Logo', site.logo);
  if (site && !isFileExact(assetRoot, 'brand/zac-seal.png'))
    err('src/assets/brand/zac-seal.png', 'The seal is missing');

  for (const e of parsedColl.documents ?? []) {
    if (!e.parsed.file) continue;
    const pdf = path.join(publicRoot, e.parsed.file.slice(1));
    if (!isFileExact(publicRoot, e.parsed.file.slice(1)))
      err(e.file, `PDF "${e.parsed.file}" does not exist in public/documents`);
    else if (readFileSync(pdf).subarray(0, 5).toString('latin1') !== '%PDF-')
      err(e.file, `"${e.parsed.file}" is not a PDF`);
  }
  for (const [dir, key, label] of [
    ['articles', 'cover', 'Cover image'],
    ['initiatives', 'cover', 'Cover image'],
    ['videos', 'thumbnail', 'Thumbnail'],
    ['videos', 'thumbnailUrl', 'Thumbnail'],
    ['team', 'photo', 'Photo'],
  ]) {
    for (const e of parsedColl[dir] ?? []) checkImage(e.file, label, e.parsed[key]);
  }
  for (const e of parsedColl.articles ?? []) {
    if (e.parsed.cover && !e.parsed.coverAlt) warn(e.file, 'Cover image has no alternative text (coverAlt)');
    const ids = new Set((parsedColl.articles ?? []).map((a) => a.id));
    for (const rel of e.parsed.related) if (!ids.has(rel)) err(e.file, `Related article "${rel}" does not exist`);
  }
  for (const e of parsedColl.team ?? []) {
    const d = e.parsed;
    const ready = d.consentConfirmed && d.nameVerified && d.positionVerified;
    if (d.published && !ready)
      warn(e.file, 'published is on but consent/name/position verification is incomplete: the profile stays hidden');
    if (d.photo && !d.photoAlt) warn(e.file, 'Photo has no alternative text (photoAlt)');
  }

  // Home page composition
  const home = parsedYaml['pages/home.yml'];
  if (home) {
    const seen = new Set();
    for (const s of home.sections) {
      if (seen.has(s.type)) warn('content/pages/home.yml', `Section type "${s.type}" appears more than once`);
      seen.add(s.type);
    }
    if (!home.sections.some((s) => s.type === 'hero' && s.enabled))
      err('content/pages/home.yml', 'No enabled hero section');
  }

  // Contact: visitors write by email or through a form service. Having neither is worth knowing about.
  const contact = parsedYaml['settings/contact.yml'];
  if (contact && !contact.formEndpoint && !(contact.enquiries ?? []).some((e) => e.email))
    warn('content/settings/contact.yml', 'no email address and no form endpoint: visitors cannot write to ZAC');

  // ---- 4. Internal links resolve ---------------------------------------------------------------------------
  const { exact, dynamicPrefixes } = discoverRoutes(root);
  const detailIds = {};
  for (const [coll, prefix] of Object.entries(DETAIL_ROUTES)) {
    detailIds[prefix] = new Set((parsedColl[coll] ?? []).map((e) => e.id));
  }
  const resolves = (url) => {
    const p = url.split('#')[0].split('?')[0];
    if (p === '') return true;
    const norm = p.endsWith('/') || /\.[a-z0-9]+$/i.test(p) ? p : p + '/';
    if (exact.has(norm)) return true;
    // A file in public/, or a folder there that has its own index.html (a folder without one is not a page).
    if (isFileExact(publicRoot, norm.endsWith('/') ? `${norm}index.html` : norm)) return true;
    const segs = norm.split('/').filter(Boolean);
    if (segs.length === 2 && dynamicPrefixes.has(segs[0]) && detailIds[segs[0]]?.has(segs[1])) return true;
    return false;
  };
  const reported = new Set();
  for (const { file, url } of linkSources) {
    if (!resolves(url) && !reported.has(file + url)) {
      reported.add(file + url);
      err(file, `Internal link "${url}" does not match any page or file`);
    }
  }

  return { errors, warnings, stats };
}
