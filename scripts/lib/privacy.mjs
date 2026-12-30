/**
 * The privacy audit: what must never be published, checked on the source folders and on the built site.
 * Command: scripts/privacy-audit.mjs. Findings name the file and the rule, never the matched text or person.
 *
 * Each file is checked on its own: details of one person split across two separate files are not put together.
 * Whatever cannot be read (a page, a picture, a language) is reported as unverified, which fails a release.
 */
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { buildNow } from '../../src/lib/format.ts';
import * as S from '../../src/lib/schemas.ts';
import {
  REPO_ROOT,
  findSymlinks,
  isFile,
  listFiles,
  parseFrontMatter,
  readCollection,
  readYaml,
  toPosix,
  isDirectory,
} from './content-files.mjs';
import { policyProblems } from './csp.mjs';
import { fileProblem } from './file-types.mjs';
import { cssUrls, elements, references } from './html.mjs';
import { PHOTO, embeddedText, photoProblem, svgIsActive } from './image-checks.mjs';
import { CHECKABLE_BY_EYE, VERIFIED_PAGES, createOcr } from './ocr.mjs';
import { checkPath, isTextFile, scanText } from './patterns.mjs';
import { finder, jsonEntries, nameMatchers, passages, views, wordViews } from './privacy-text.mjs';
import { fold, plainMarkdown, visibleText, words } from './text.mjs';
import { unreferencedUploads } from './unused-uploads.mjs';

export const CHECKS = [
  'file types, file contents and symbolic links',
  'secrets and personal data',
  'names of people whose profiles are not approved',
  'drafts, hidden entries and internal notes',
  'documents, withheld documents and open owner decisions',
  'photographs: approval, location data, stored and visible text',
  'PDF pages and pictures read by OCR, with anything unread reported',
  'active content in SVG',
  'search index',
  'requests to other sites and page security policy',
  'uploads that no page uses',
];

/**
 * @typedef {{ check: string, where: string, message: string }} Finding
 * @typedef {{ id: string, title: string, file: string }} Decision
 * @typedef {{ file: string, sameAs?: string, pageCount?: number, coverage?: string, languages?: string[],
 *   pages?: { number: number, status: string, words: number, confidence: number }[],
 *   checkedByEye?: number[] }} Reading
 * @typedef {{ errors: Finding[], warnings: Finding[], decisions: Decision[], notes: string[], documents: Reading[],
 *   inspected: Record<string, number>, pages: number }} Report
 */

/** Collection folder → first path segment of its pages. */
const ROUTES = {
  articles: 'publications',
  videos: 'media',
  announcements: 'announcements',
  initiatives: 'initiatives',
  documents: 'documents',
};
const SCHEMAS = {
  articles: S.articleSchema,
  videos: S.videoSchema,
  announcements: S.announcementSchema,
  initiatives: S.initiativeSchema,
  documents: S.documentSchema,
  team: S.teamSchema,
};
const DOCUMENT = /\.(pdf|docx?|odt|rtf|xlsx?|ods|pptx?|odp|csv|zip|7z|rar|gz|tar)$/i;
const IMAGE = /\.(png|jpe?g|jfif|webp|avif|gif|tiff?|ico|svg)$/i;
const RASTER = /\.(png|jpe?g|jfif|webp|avif|gif|tiff?)$/i;
const UNREADABLE_PICTURE = /\.(heic|heif|bmp|jp2|jxl|psd|dng|cr2|nef|arw)$/i;
/** Where the founder may be named when site.founder.showOnDocuments is on: the signature blocks only. */
const FOUNDER_SOURCES = new Set([
  'content/settings/site.yml',
  'content/pages/declaration.yml',
  'content/pages/charter.yml',
]);
const FOUNDER_PAGES = /^(declaration|charter)\/index\.html$/;
/** Hosts that scripts may name: the click-to-play video players, the contact form service and XML namespaces. */
const SCRIPT_HOSTS = new Set([
  'www.youtube-nocookie.com',
  'player.vimeo.com',
  'formspree.io',
  'www.w3.org',
  'schema.org',
]);
const SCRIPT_URL = /(?:https?|wss?):\/\/[^\s"'`\\)<>]+|(?<=["'`])\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+[^\s"'`\\)<>]*/gi;
const FORM_TARGET = /^https:\/\/formspree\.io\//;
const DATA_PICTURE = /data:image\/(?:png|jpe?g|gif|webp|avif);base64,([A-Za-z0-9+/=]{64,})/g;
const DATA_DOCUMENT = /data:application\/(?:pdf|msword|zip|octet-stream|vnd\.)/i;
/** What each page status that is not a clean reading means. */
const PAGE_PROBLEMS = {
  'no-text': 'has marks but no text that OCR could read',
  unclear: 'could be read only doubtfully',
  'unsupported-script': 'holds writing that the rules cannot read',
  failed: 'could not be read (the program failed)',
  'timed-out': 'was not read in time',
  unavailable: 'was not read (a program or language is missing)',
  skipped: 'was not read (the document is too long)',
};

const sha256 = (data) => createHash('sha256').update(data).digest('hex');
/** Break minified output into short lines, so that each sentence or statement is read on its own. */
const unminify = (rel, text) => {
  if (/\.(json|webmanifest)$/.test(rel)) {
    try {
      return JSON.stringify(JSON.parse(text), null, 1);
    } catch {
      return text; // not JSON after all: scan it as it is
    }
  }
  return /\.(html|xml|svg)$/.test(rel) ? text.replaceAll('>', '>\n') : text.replace(/([;{}])/g, '$1\n');
};
/** What a page shows, plus each short label joined to the value under it ("Age" / "15"). */
const shown = (text) => {
  const lines = visibleText(text).split('\n');
  const labelled = lines.flatMap((line, i) =>
    /\p{L}/u.test(line) && line.split(' ').length <= 4 && lines[i + 1] ? [`${line} ${lines[i + 1]}`] : [],
  );
  return [...lines, ...labelled].join('\n');
};

function collector(release) {
  const seen = new Set();
  /** @type {Report} */
  const report = { errors: [], warnings: [], decisions: [], notes: [], documents: [], inspected: {}, pages: 0 };
  const add = (list, check, where, message, line) => {
    const key = `${check}|${where}|${message}`;
    if (seen.has(key)) return;
    seen.add(key);
    list.push({ check, where: line ? `${where}:${line}` : where, message });
  };
  return {
    report,
    error: (check, where, message, line) => add(report.errors, check, where, message, line),
    warn: (check, where, message, line) => add(report.warnings, check, where, message, line),
    /** Something that could not be looked at: a warning in a build, an error for a release. */
    unverified: (where, message) => add(release ? report.errors : report.warnings, 'unverified', where, message),
    note: (message) => {
      if (!report.notes.includes(message)) report.notes.push(message);
    },
  };
}

/** Everything the rules need to know about the content: what is published, and who may be named. */
function loadModel(root, now, out) {
  const load = (dir) =>
    readCollection(root, dir).map((e) => {
      const parsed = SCHEMAS[dir].safeParse(e.data ?? {});
      if (e.error || !parsed.success)
        out.error('content', e.file, 'cannot be audited because it is invalid (see npm run validate)');
      return { ...e, data: parsed.success ? parsed.data : (e.data ?? {}), valid: parsed.success };
    });
  const collections = Object.fromEntries(Object.keys(ROUTES).map((dir) => [dir, load(dir)]));
  // Anything invalid counts as unpublished: the safe reading.
  const built = (dir, e) => e.valid && S.isBuiltPage[dir](e.data, now);
  // private-seed/ is never committed. Where it exists, its draft profiles and register notes are checked as well, so
  // that nothing from them reaches the site. A private profile is never public, whatever it says.
  const drafts = readCollection(root, 'team', 'private-seed').map((e) => ({ ...e, data: e.data ?? {}, public: false }));
  const team = [...load('team').map((e) => ({ ...e, public: e.valid && S.isPublicProfile(e.data) })), ...drafts];
  // A clone of the public repository has no private records. Say what that leaves unchecked rather than pass silently.
  if (!isDirectory(path.join(root, 'private-seed')))
    out.note(
      'no private records here: names of people without consent, and the private review register, are checked only where private-seed/ exists',
    );
  const register = [
    ...readCollection(root, 'review-register'),
    ...readCollection(root, 'register', 'private-seed'),
  ].map((e) => ({ ...e, data: e.data ?? {} }));

  const site = readYaml(root, 'settings/site.yml').data ?? {};
  const founderName = words(site.founder?.name ?? '');
  const onDocuments = site.founder?.showOnDocuments === true;
  const people = team
    .filter((e) => !e.public && e.data.name)
    .map((e) => ({
      label: `team profile with order ${e.data.order ?? '?'}`,
      founder: onDocuments && words(e.data.name) === founderName,
      ...nameMatchers(e.data.name),
    }));
  // The founder without a profile of their own is covered too.
  if (founderName && !team.some((e) => words(e.data.name ?? '') === founderName))
    people.push({ label: 'the founder', founder: onDocuments, ...nameMatchers(site.founder.name) });

  /** A path with any such name taken out, for printing. */
  const mask = (text) => {
    const folded = fold(text);
    const masked = people
      .flatMap((p) => [p.full, p.part])
      .filter(Boolean)
      .reduce((t, re) => t.replace(new RegExp(re.source, 'giu'), '‹name›'), folded);
    return masked === folded ? text : masked;
  };

  return { collections, built, team, register, people, mask };
}

/** `texts` are the different readings of one thing (see views()). */
function checkNames(model, out, where, texts, { founderAllowed = false } = {}) {
  for (const person of model.people) {
    if (person.founder && founderAllowed) continue;
    if (person.full && texts.some((t) => person.full.test(t)))
      out.error('names', where, `names a person whose profile is not approved (${person.label})`);
    else if (person.part && texts.some((t) => person.part.test(t)))
      out.warn('names', where, `may name a person whose profile is not approved (${person.label}): please check`);
  }
}

function checkPersonalData(out, where, text, scanAs, only) {
  for (const f of scanText(text, { path: scanAs, only })) out.error('personal-data', where, f.message, f.line);
}

/** A word one letter off a name is how OCR often gets it: worth a look, not proof. */
function checkMisread(model, out, where, folded) {
  for (const person of model.people)
    if (!person.full?.test(folded) && !person.part?.test(folded) && person.near(folded))
      out.warn('names', where, `may name a person whose profile is not approved (${person.label}), as OCR read it`);
}

/** Text found in a picture, held to the same rules as text on a page. */
function checkPictureText(model, out, where, text, source, { ocr = false, forbidden = [] } = {}) {
  if (!text) return;
  const folded = fold(text);
  checkNames(model, out, where, [folded]);
  if (ocr) checkMisread(model, out, where, folded);
  for (const f of scanText(text, { path: 'picture.txt' })) out.error('photo', where, `${f.message} ${source}`);
  const found = forbidden.length ? finder(wordViews('picture.txt', text)) : null;
  for (const item of forbidden)
    if (item.passages.some(found)) out.error('unpublished', where, `shows text from ${item.source}`);
}

/** Report a picture that OCR could not read in full. */
function pictureStatus(tally, out, where, status) {
  if (['read', 'no-text', 'too-small'].includes(status)) tally.pictures++;
  else if (status === 'unavailable') tally.unread++;
  else
    out.unverified(
      where,
      {
        failed: 'its visible text could not be read: look at it before publishing',
        'timed-out': 'reading its visible text timed out: look at it before publishing',
        partial: 'has more frames than were read: look at it before publishing',
        'unsupported-script': 'holds writing that the rules cannot read: look at it before publishing',
      }[status] ?? 'was not read: look at it before publishing',
    );
}

async function checkMedia({ model, out, ocr, tally }, file, where, forbidden = []) {
  if (UNREADABLE_PICTURE.test(file))
    return out.unverified(where, 'is a picture format that the audit cannot read: convert it or check it by hand');
  if (PHOTO.test(file)) {
    const problem = await photoProblem(file);
    if (problem === 'gps') out.error('photo', where, 'carries the location where it was taken (GPS data): remove it');
    if (problem === 'unreadable') out.error('photo', where, 'could not be checked for location data');
  }
  if (/\.svg$/i.test(file) && svgIsActive(readFileSync(file, 'utf8')))
    out.error('svg', where, 'SVG contains script, an event handler or an address on another site');
  if (!RASTER.test(file)) return;
  checkPictureText(model, out, where, await embeddedText(file), 'stored inside the picture file');
  const reading = await ocr.picture(file);
  pictureStatus(tally, out, where, reading.status);
  checkPictureText(model, out, where, reading.text, 'visible in the picture', { ocr: true, forbidden });
}

/** Photographs named by profiles that are not approved, and by everything that is published. */
function photographs(root, model) {
  const fileOf = (address) => path.join(root, address.startsWith('/src/') ? '' : 'public', address);
  const unapproved = model.team
    .filter((e) => !e.public && typeof e.data.photo === 'string' && e.data.photo)
    .map((e) => {
      const file = fileOf(e.data.photo);
      return {
        address: e.data.photo,
        file,
        hash: isFile(file) ? sha256(readFileSync(file)) : null,
        stem: path.posix.parse(e.data.photo).name,
      };
    });
  const published = [
    ...model.team.filter((e) => e.public).map((e) => e.data.photo),
    ...Object.entries(model.collections).flatMap(([dir, entries]) =>
      entries.filter((e) => model.built(dir, e)).flatMap((e) => [e.data.cover, e.data.thumbnail]),
    ),
  ].filter(Boolean);
  return { unapproved, publishedStems: new Set(published.map((a) => path.posix.parse(String(a)).name)) };
}

const NOT_APPROVED = 'is the photograph of a person whose profile is not approved';

function checkPhotoApproval(out, where, rel, file, photos) {
  const hash = IMAGE.test(rel) ? sha256(readFileSync(file)) : null;
  for (const photo of photos.unapproved) {
    if (rel === photo.address.slice(1) || (photo.hash && hash === photo.hash)) out.error('photo', where, NOT_APPROVED);
    // The build renames what it optimises to "<name>.<hash>.<type>".
    else if (rel.startsWith('_astro/') && IMAGE.test(rel) && path.posix.basename(rel).startsWith(`${photo.stem}.`)) {
      if (photos.publishedStems.has(photo.stem))
        out.warn('photo', where, 'may be a photograph from a profile that is not approved: please check');
      else out.error('photo', where, NOT_APPROVED);
    }
  }
}

/** The values of a YAML file or of Markdown front matter, where a sentence may be wrapped over several lines. */
function yamlValues(rel, text) {
  const strings = (value) =>
    typeof value === 'string'
      ? [value]
      : value && typeof value === 'object'
        ? Object.values(value).flatMap(strings)
        : [];
  try {
    return strings(/\.mdx?$/i.test(rel) ? parseFrontMatter(text).data : YAML.parse(text)).join('\n\n');
  } catch {
    return ''; // reported by the content validator
  }
}

function checkWithheld(out, where, digest, withheld) {
  const entry = withheld.get(digest);
  if (entry)
    out.error('documents', where, `is a document that must not be published (${entry.issue ?? 'owner decision'})`);
}

async function auditSource(context, photos) {
  const { root, model, out, withheld } = context;
  const documents = [];
  for (const folder of ['content', 'public', 'src']) {
    const base = path.join(root, folder);
    const links = new Set(findSymlinks(base));
    for (const link of links)
      out.error('files', model.mask(toPosix(path.relative(root, link))), 'symbolic link in a published folder');
    for (const file of listFiles(base)) {
      if (links.has(file)) continue;
      const rel = toPosix(path.relative(root, file));
      const where = model.mask(rel);
      out.report.inspected[folder] = (out.report.inspected[folder] ?? 0) + 1;
      for (const f of checkPath(rel)) out.error('files', where, f.message);
      checkWithheld(out, where, sha256(readFileSync(file)), withheld);
      // Files in public/ are copied to the site exactly as they are.
      if (folder === 'public') {
        const problem = fileProblem(rel, file);
        if (problem) out.error('files', where, problem);
      }
      // Profiles and the review register are internal records: they name people by design and are never pages.
      const internal = /^content\/(team|review-register)\//.test(rel);
      if (!internal) checkNames(model, out, where, views('x.txt', rel));
      if (isTextFile(rel)) {
        const text = readFileSync(file, 'utf8');
        checkPersonalData(out, where, text, rel);
        if (/\.(ya?ml|mdx?)$/i.test(rel))
          checkPersonalData(out, where, yamlValues(rel, text), 'values.txt', 'personal');
        if (!internal) checkNames(model, out, where, views(rel, text), { founderAllowed: FOUNDER_SOURCES.has(rel) });
      }
      if (DOCUMENT.test(rel)) documents.push(rel);
      await checkMedia(context, file, where);
      if (photos.unapproved.some((p) => p.file === file))
        out.warn('photo', where, 'is a photograph from a profile that is not approved, kept in a published folder');
    }
  }
  return documents;
}

/** Page numbers as "page 2" or "pages 2, 3". */
const pageList = (numbers) => `page${numbers.length === 1 ? '' : 's'} ${numbers.join(', ')}`;

/** What could not be looked at, unless a person has checked those pages of this exact file. */
function reportCoverage(out, where, reading, checkedByEye) {
  for (const hazard of reading.hazards) out.error('documents', where, hazard);
  for (const problem of reading.problems) out.unverified(where, problem);
  const open = new Map();
  for (const page of reading.pages) {
    if (VERIFIED_PAGES.has(page.status)) continue;
    if (CHECKABLE_BY_EYE.has(page.status) && checkedByEye.has(page.number)) continue;
    open.set(page.status, [...(open.get(page.status) ?? []), page.number]);
  }
  for (const [status, numbers] of open)
    out.unverified(where, `${pageList(numbers)} ${PAGE_PROBLEMS[status] ?? 'was not read'}: check by eye`);
}

/**
 * What an approved document says cannot be changed by the build, so its findings inform rather than block: they name
 * the rules that its text trips and the pages, so that the approval is an informed one. What could not be read is
 * reported as unverified.
 */
async function inspectDocument(context, entry, forbidden) {
  const { root, model, out, ocr, tally, textDir } = context;
  const where = model.mask(entry.path);
  const reading = await ocr.pdf(path.resolve(root, entry.path));
  const checkedByEye = new Set(entry.checkedByEye?.pages ?? []);
  tally.documents++;
  out.report.documents.push({
    file: entry.path,
    pageCount: reading.pageCount,
    coverage: reading.coverage,
    languages: ocr.languages(),
    pages: reading.pages.map(({ number, status, words, confidence }) => ({ number, status, words, confidence })),
    checkedByEye: [...checkedByEye],
  });
  if (textDir) {
    const folder = path.join(textDir, path.basename(entry.path, '.pdf'));
    mkdirSync(folder, { recursive: true });
    for (const page of reading.pages) writeFileSync(path.join(folder, `page-${page.number}.txt`), page.text);
  }
  reportCoverage(out, where, reading, checkedByEye);

  const findings = new Map(); // what was found → where in the document
  const add = (what, at) => findings.set(what, [...new Set([...(findings.get(what) ?? []), at])]);
  const bridges = reading.pages.slice(1).map((page, i) => {
    const before = reading.pages[i].text.split('\n\n').at(-1);
    return [page.number, `${before} ${page.text.split('\n\n')[0]}`];
  });
  const readings = [
    ...reading.pages.map((page) => [page.number, page.text]),
    ...bridges,
    ['properties', reading.properties],
    ['links', reading.links.join('\n')],
  ];
  const named = new Set();
  const namedOn = [];
  for (const [at, text] of readings) {
    if (!text) continue;
    for (const f of scanText(text, { path: 'document.txt' })) add(f.message.toLowerCase(), at);
    const folded = fold(text);
    for (const person of model.people.filter((p) => !p.founder)) {
      if (person.full?.test(folded) || person.part?.test(folded) || (typeof at === 'number' && person.near(folded))) {
        named.add(person.label);
        namedOn.push(at);
      }
    }
    const found = forbidden.length ? finder(wordViews('document.txt', text)) : null;
    for (const item of forbidden) if (item.passages.some(found)) add(`text from ${item.source}`, at);
  }
  if (named.size)
    findings.set(`the name of ${named.size} ${named.size === 1 ? 'person' : 'people'} without an approved profile`, [
      ...new Set(namedOn),
    ]);
  if (!findings.size) return;
  const list = [...findings].map(([what, at]) => {
    const pages = at.filter((a) => typeof a === 'number').sort((a, b) => a - b);
    const other = at.filter((a) => typeof a !== 'number');
    return `${what} (${[...(pages.length ? [pageList(pages)] : []), ...other].join(', ')})`;
  });
  const message = `${entry.inspectOnly ? 'the document' : 'the approved copy'} contains: ${list.join('; ')}`;
  if (entry.inspectOnly) out.note(`${where}: ${message}`);
  else if (entry.openDecision) out.note(`${where}: ${message} (awaiting ${entry.openDecision})`);
  else out.warn('documents', where, `${message}: confirm that this was reviewed`);
}

/** The list of documents that may be published, and of those that must not be. */
function documentList(root) {
  const file = path.join(root, 'scripts', 'approved-documents.json');
  const { documents = [], withheld = [] } = isFile(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  return { approved: documents, withheld: new Map(withheld.map((w) => [w.sha256, w])) };
}

function privateOriginals(root) {
  const file = path.join(root, 'private-seed', 'originals.json');
  return isFile(file) ? JSON.parse(readFileSync(file, 'utf8')) : [];
}

/** Documents cannot be judged by rule, so only approved copies may be published; some still await a decision. */
async function auditDocuments(context, documents, forbidden, release) {
  const { root, model, out, approved } = context;
  const listed = new Set(
    model.collections.documents
      .filter((e) => model.built('documents', e) && e.data.file)
      .map((e) => `public${e.data.file}`),
  );
  for (const rel of documents) {
    const where = model.mask(rel);
    const entry = approved.find((a) => a.path === rel);
    if (!entry) out.error('documents', where, 'is not an approved document (see scripts/approved-documents.json)');
    else if (sha256(readFileSync(path.join(root, rel))) !== entry.sha256)
      out.error('documents', where, 'differs from the approved copy (see scripts/approved-documents.json)');
    if (rel.startsWith('public/documents/') && !listed.has(rel))
      out.error(
        'documents',
        where,
        'is published although no public library entry lists it (hiding an entry does not withdraw its file)',
      );
  }
  // Where the originals are kept is private. On a computer that holds them, private-seed/originals.json lists
  // [{ "path", "sha256" }] and they must stay exactly as the owner supplied them.
  for (const original of privateOriginals(root)) {
    const file = path.join(root, original.path);
    if (!context.withheld.has(original.sha256))
      out.error('documents', 'private-seed/originals.json', 'lists a document that is not on the withheld list');
    else if (isFile(file) && sha256(readFileSync(file)) !== original.sha256)
      out.error('documents', 'private-seed/originals.json', 'a stored original has changed');
  }
  const waiting = new Set();
  const decision = (id, file) => {
    const issue = model.register.find((r) => r.data.issueId === id);
    if (issue?.data.status === 'resolved' || waiting.has(id)) return false;
    waiting.add(id);
    out.report.decisions.push({ id, title: issue?.data.title ?? 'its register entry is missing', file });
    return true;
  };
  for (const entry of approved) {
    if (!isFile(path.join(root, entry.path))) {
      out.warn('documents', entry.path, 'is on the approved list but not in the project');
      continue;
    }
    if (/\.pdf$/i.test(entry.path)) await inspectDocument(context, entry, forbidden);
    else {
      out.report.documents.push({ file: entry.path, coverage: 'none' });
      out.unverified(entry.path, 'is a kind of document that the audit cannot read: publish it as a PDF');
    }
    if (entry.openDecision && decision(entry.openDecision, entry.path) && release)
      out.error('documents', entry.path, `waits for an owner decision (${entry.openDecision}): not for release`);
  }
  // Questions the register marks as blocking a release, whether or not a document is involved.
  for (const item of model.register.filter((r) => r.data.blocksRelease === true))
    if (decision(item.data.issueId, item.file) && release)
      out.error('decision', item.file, `waits for an owner decision (${item.data.issueId}): not for release`);
}

/** Text that is public anyway: a passage found there does not show that an unpublished entry leaked. */
function publicText(root, model) {
  const segments = [];
  const add = (...texts) => segments.push(...texts.map((t) => words(t)));
  // An internal note is never public, even on a profile that is.
  const entry = (e) =>
    add(
      plainMarkdown(e.body),
      ...Object.values({ ...e.data, internalNote: '' })
        .flat()
        .map(String),
    );
  for (const [dir, entries] of Object.entries(model.collections))
    entries.filter((e) => model.built(dir, e)).forEach(entry);
  model.team.filter((e) => e.public).forEach(entry);
  for (const file of listFiles(path.join(root, 'content'), ['.yml', '.yaml'])) {
    const text = readFileSync(file, 'utf8');
    add(text, plainMarkdown(text));
  }
  for (const file of listFiles(path.join(root, 'src'), ['.astro', '.ts'])) add(readFileSync(file, 'utf8'));
  return finder(segments);
}

/** Passages that must appear nowhere in the built site, with a description of where each came from. */
function privatePassages(root, model) {
  const isPublic = publicText(root, model);
  const out = [];
  const add = (source, what) => {
    const list = passages(what).filter((p) => !isPublic(p));
    if (list.length) out.push({ passages: list, source: model.mask(source) });
  };
  for (const [dir, entries] of Object.entries(model.collections))
    for (const e of entries.filter((x) => !model.built(dir, x))) {
      const d = e.data;
      add(`the unpublished entry ${e.file}`, {
        fields: [d.title, d.subtitle, d.summary, d.excerpt, d.description, d.authorBio, d.reviewNote, d.team].concat(
          d.objectives ?? [],
          (d.references ?? []).map((r) => r.text),
        ),
        body: e.body,
      });
    }
  for (const e of model.team) {
    const d = e.data;
    add('an internal note on a team profile', { fields: [d.internalNote] });
    if (!e.public)
      add('a team profile that is not approved', {
        fields: [...(d.contributions ?? []), ...(d.social ?? []).map((s) => s.url)],
        body: e.body,
      });
  }
  // The register's "conflicting versions" quote source documents that may well be public: only its own prose counts.
  for (const e of model.register)
    add('the internal review register', {
      fields: [e.data.description, ...(e.data.auditTrail ?? []).map((a) => a.note)],
      body: e.body,
    });
  return out;
}

function auditRequests(out, rel, text, origin) {
  const where = `dist/${rel}`;
  const elsewhere = (url) => {
    try {
      const u = new URL(url, `${origin}/`);
      return /^(https?|wss?):$/.test(u.protocol) && u.origin !== origin ? u : null;
    } catch {
      return null;
    }
  };
  const loads = (url) => {
    const u = elsewhere(url);
    if (u) out.error('third-party', where, `makes the browser contact another site (${u.host})`);
  };
  const scripted = (code) => {
    for (const [url] of code.matchAll(SCRIPT_URL)) {
      const u = elsewhere(url);
      if (u && !SCRIPT_HOSTS.has(u.host)) out.error('third-party', where, `script names another site (${u.host})`);
    }
  };
  if (rel.endsWith('.css')) for (const url of cssUrls(text)) loads(url);
  if (/\.m?js$/.test(rel)) scripted(text);
  if (!rel.endsWith('.html')) return;

  for (const r of references(text)) {
    if (r.kind === 'load') loads(r.url);
    if (r.kind === 'form' && !FORM_TARGET.test(r.url) && elsewhere(r.url))
      out.error('third-party', where, `a form sends what visitors type to another site (${elsewhere(r.url).host})`);
  }
  const all = elements(text);
  for (const e of all)
    if (e.tag === 'script' && e.attrs.src === undefined && e.attrs.type !== 'application/ld+json') scripted(e.body);

  const isPolicy = (e) => e.tag === 'meta' && /^content-security-policy$/i.test(e.attrs['http-equiv'] ?? '');
  const policies = all.filter(isPolicy);
  const problems = policies.flatMap((e) => policyProblems(e.attrs.content ?? ''));
  // A policy written into the page governs only what comes after it.
  const first = all.findIndex(isPolicy);
  const governed = /^(script|link|img|iframe|object|embed|video|audio|source|body)$/;
  if (!policies.length) problems.push('there is none');
  else if (all.slice(0, first).some((e) => governed.test(e.tag))) problems.push('it comes after what it should govern');
  if (problems.length)
    out.error(
      'security-policy',
      where,
      `Content-Security-Policy is missing or weaker than required (${[...new Set(problems)].join('; ')})`,
    );
}

function auditSearchIndex(out, text) {
  const where = 'dist/search-index.json';
  let index = null;
  try {
    index = JSON.parse(text);
  } catch {
    /* reported below */
  }
  if (!Array.isArray(index)) return out.error('search', where, 'is missing or is not a list of entries');
  for (const entry of index) {
    if (typeof entry?.url !== 'string') out.error('search', where, 'has an entry without an address');
    else if (/\.(pdf|docx?|xlsx?|pptx?)([#?]|$)/i.test(entry.url))
      out.error('search', where, 'points at a document file: documents are not to be indexed');
    if (/%PDF-|\/FlateDecode/.test(`${entry?.summary} ${entry?.text}`))
      out.error('search', where, 'holds the raw content of a document');
  }
  return index;
}

/** Pictures written into a page or style sheet as data: decoded and held to the same rules as picture files. */
async function checkDataPictures({ model, out, ocr, tally }, where, text, photos, forbidden) {
  for (const [, base64] of text.matchAll(DATA_PICTURE)) {
    const data = Buffer.from(base64, 'base64');
    if (photos.unapproved.some((p) => p.hash === sha256(data))) out.error('photo', where, NOT_APPROVED);
    checkPictureText(model, out, where, await embeddedText(data), 'stored inside an embedded picture');
    const reading = await ocr.picture(data);
    pictureStatus(tally, out, where, reading.status);
    checkPictureText(model, out, where, reading.text, 'visible in an embedded picture', { ocr: true, forbidden });
  }
}

async function auditDist(context, forbidden, { site, photos }) {
  const { root, model, out, approved, withheld } = context;
  const dist = path.join(root, 'dist');
  if (!isFile(path.join(dist, 'index.html')))
    throw new Error('there is no built site in dist/ to audit (run the build first)');
  if (lstatSync(dist).isSymbolicLink()) throw new Error('dist/ is a symbolic link, not a built site');
  const origin = new URL(site).origin;
  // Links are reported and never followed: what they point to is not part of the site.
  const links = new Set(findSymlinks(dist));
  for (const link of links)
    out.error('files', model.mask(toPosix(path.relative(root, link))), 'symbolic link in the built site');
  const files = listFiles(dist)
    .filter((f) => !links.has(f))
    .map((f) => toPosix(path.relative(dist, f)));
  out.report.inspected.dist = files.length;
  out.report.pages = files.filter((f) => f.endsWith('.html')).length;
  const unpublished = Object.entries(model.collections).flatMap(([dir, entries]) =>
    entries.filter((e) => !model.built(dir, e)).map((e) => ({ path: `${ROUTES[dir]}/${e.id}/`, file: e.file })),
  );

  for (const rel of files) {
    const file = path.join(dist, rel);
    const where = model.mask(`dist/${rel}`);
    for (const f of checkPath(rel)) out.error('files', where, f.message);
    const problem = fileProblem(rel, file);
    if (problem) out.error('files', where, problem);
    checkNames(model, out, where, views('x.txt', rel));
    const digest = sha256(readFileSync(file));
    checkWithheld(out, where, digest, withheld);
    if (DOCUMENT.test(rel)) {
      const copy = approved.find((a) => a.sha256 === digest);
      if (!copy) out.error('documents', where, 'is not an approved document');
      else out.report.documents.push({ file: `dist/${rel}`, sameAs: copy.path });
    }
    checkPhotoApproval(out, where, rel, file, photos);
    await checkMedia(context, file, where, forbidden);
    if (!isTextFile(rel)) continue;

    const text = readFileSync(file, 'utf8');
    if (DATA_DOCUMENT.test(text)) out.error('documents', where, 'embeds a document inside the page');
    // As stored (comments and attributes included), then as a reader sees it (markup between words removed).
    checkPersonalData(out, where, unminify(rel, text), `built/${rel}`);
    if (/\.(html|xml|svg)$/.test(rel)) checkPersonalData(out, where, shown(text), `built/${rel}`, 'personal');
    const entries = /\.(json|webmanifest)$/.test(rel) ? jsonEntries(text) : null;
    if (entries) checkPersonalData(out, where, entries.join('\n'), `built/${rel}`, 'personal');
    await checkDataPictures(context, where, text, photos, forbidden);

    const readings = views(rel, text);
    if (rel !== 'search-index.json')
      checkNames(model, out, where, readings, { founderAllowed: FOUNDER_PAGES.test(rel) });
    if (/\.(js|css)$/.test(rel) && /[#@]\s*sourceMappingURL=/.test(text))
      out.error('files', where, 'refers to a source map');
    if (readings.some((t) => /ZAC-RR-\d{3}/i.test(t)))
      out.error('internal', where, 'shows an internal review-register number');
    const found = finder(wordViews(rel, text));
    for (const item of forbidden)
      if (item.passages.some(found)) out.error('unpublished', where, `contains text from ${item.source}`);
    for (const u of unpublished) {
      if (rel === `${u.path}index.html`)
        out.error('unpublished', where, `is a page for an unpublished entry (${model.mask(u.file)})`);
      else if (text.includes(`/${u.path}`))
        out.error('unpublished', where, `links to an unpublished entry (${model.mask(u.file)})`);
    }
    auditRequests(out, rel, text, origin);
  }

  const searchFile = path.join(dist, 'search-index.json');
  const index = auditSearchIndex(out, files.includes('search-index.json') ? readFileSync(searchFile, 'utf8') : '');
  for (const entry of index ?? [])
    checkNames(model, out, 'dist/search-index.json', views('entry.json', JSON.stringify(entry)), {
      founderAllowed: /\/(declaration|charter)\/(#.*)?$/.test(entry?.url ?? ''),
    });
  for (const rel of unreferencedUploads(dist))
    out.error('uploads', model.mask(`dist/${rel}`), 'is published although no page uses it');
}

/**
 * Read documents that are not being published, page by page, so that a person can judge them before approving
 * publication. Nothing is judged safe: the report says what was read, what was not and which rules the text trips.
 * @param {{ root?: string, files: string[], now?: Date, textDir?: string,
 *   ocr?: { tools?: Record<string, string>, timeout?: number } }} options
 * @returns {Promise<Report>}
 */
export async function inspectDocuments({ root = REPO_ROOT, files, now = buildNow(), textDir, ocr: ocrOptions }) {
  assertPrivateFolder(root, textDir);
  const out = collector(false);
  const model = loadModel(root, now, out);
  const context = {
    root,
    model,
    out,
    ocr: createOcr(ocrOptions),
    textDir,
    tally: { pictures: 0, documents: 0, unread: 0 },
  };
  const forbidden = privatePassages(root, model);
  for (const file of files) {
    if (!isFile(path.resolve(root, file))) throw new Error(`${model.mask(toPosix(file))}: there is no such file`);
    await inspectDocument(context, { path: toPosix(file), inspectOnly: true }, forbidden);
  }
  ocrSummary(context);
  return out.report;
}

/** Page text is private: it may not be written where the site or the repository would pick it up. */
function assertPrivateFolder(root, textDir) {
  if (!textDir) return;
  const published = ['content', 'public', 'src', 'dist', 'docs', 'scripts'].map((dir) => path.resolve(root, dir));
  if (published.some((dir) => `${path.resolve(textDir)}/`.startsWith(`${dir}/`)))
    throw new Error('page text may not be written into a folder that is published or committed');
}

/** What the report should say about the OCR itself: what was read, and what could not be. */
function ocrSummary({ out, ocr, tally }) {
  if (tally.unread)
    out.unverified(
      'OCR',
      `text inside ${tally.unread} picture(s) was not read: tesseract with English data is missing`,
    );
  if (!tally.pictures && !tally.documents && !tally.unread) return;
  const languages = ocr.languages();
  if (languages.includes('eng') && !languages.includes('ben'))
    out.unverified('OCR', 'Bangla script is not read here: install the Bengali data ("tesseract-ocr-ben")');
  out.note(
    `pictures and PDF pages are read by OCR (${languages.join(' + ') || 'not available'}); names are matched in Latin ` +
      'script only, and handwriting, signatures, curved lettering and faces are not read: look at each one',
  );
}

/**
 * @param {{ root?: string, dist?: boolean, site?: string, now?: Date, release?: boolean, textDir?: string,
 *   ocr?: { tools?: Record<string, string>, timeout?: number } }} [options] `release` turns every open owner decision
 *   and everything unverified into an error. `textDir` keeps the text read from each PDF page, for a person to check.
 * @returns {Promise<Report>}
 */
export async function auditPrivacy({
  root = REPO_ROOT,
  dist = false,
  site = process.env.SITE_URL || 'http://localhost:4321',
  now = buildNow(),
  release = false,
  textDir,
  ocr: ocrOptions,
} = {}) {
  assertPrivateFolder(root, textDir);
  const out = collector(release);
  const model = loadModel(root, now, out);
  const photos = photographs(root, model);
  const context = { root, model, out, ocr: createOcr(ocrOptions), textDir, ...documentList(root) };
  context.tally = { pictures: 0, documents: 0, unread: 0 };
  const forbidden = privatePassages(root, model);
  const documents = await auditSource(context, photos);
  if (!out.report.inspected.content) throw new Error('no content files were found, so nothing was audited');
  await auditDocuments(context, documents, forbidden, release);
  if (dist) await auditDist(context, forbidden, { site, photos });
  ocrSummary(context);
  return out.report;
}
