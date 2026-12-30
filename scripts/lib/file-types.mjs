/**
 * Which files may be published, and whether each one is what its name says. A file's extension is only a label: a PDF,
 * an archive or an office document renamed to ".txt" or ".json" would otherwise pass as text.
 */
import { closeSync, openSync, readSync } from 'node:fs';
import path from 'node:path';

const TEXT = ['html', 'css', 'js', 'mjs', 'json', 'xml', 'txt', 'webmanifest', 'svg'];
const IMAGE = ['png', 'jpg', 'jpeg', 'webp', 'avif', 'gif', 'ico'];
const FONT = ['woff', 'woff2'];
/** Everything a static page of this site is made of. PDFs are also subject to the approved-documents list. */
export const SITE_TYPES = new Set([...TEXT, ...IMAGE, ...FONT, 'pdf']);
/** Files without an extension that GitHub Pages understands. */
const PLAIN_NAMES = new Set(['CNAME', '.nojekyll']);

const at = (data, offset, bytes) => data.subarray(offset, offset + bytes.length).equals(Buffer.from(bytes, 'latin1'));
const starts = (data, ...signatures) => signatures.some((signature) => at(data, 0, signature));

const isImage = (data) =>
  starts(data, '\x89PNG\r\n\x1a\n', '\xff\xd8\xff', 'GIF87a', 'GIF89a', '\0\0\x01\0', 'BM', 'II*\0', 'MM\0*') ||
  (at(data, 0, 'RIFF') && at(data, 8, 'WEBP')) ||
  (at(data, 4, 'ftyp') && /^(avif|avis|mif1|heic|heix)/.test(data.subarray(8, 12).toString('latin1')));

/** Documents and archives, which must never travel under another name. */
const isDocumentOrArchive = (data) =>
  starts(
    data,
    '%PDF',
    'PK\x03\x04',
    'PK\x05\x06',
    '\xd0\xcf\x11\xe0', // older office documents
    '{\\rtf',
    'Rar!',
    '7z\xbc\xaf',
    '\x1f\x8b', // gzip
    'SQLite format 3',
  );

/** The first bytes of a file: enough to recognise what it is. */
export function head(file, length = 4096) {
  const data = Buffer.alloc(length);
  const handle = openSync(file, 'r');
  try {
    return data.subarray(0, readSync(handle, data, 0, length, 0));
  } finally {
    closeSync(handle);
  }
}

/** null when `file` (published as `rel`) is acceptable, otherwise the reason it is not. */
export function fileProblem(rel, file) {
  const name = path.posix.basename(rel);
  const extension = PLAIN_NAMES.has(name) ? 'txt' : path.posix.extname(name).slice(1).toLowerCase();
  if (!SITE_TYPES.has(extension)) return 'this type of file must not be on the site';
  const data = head(file);
  const disguised = 'is a different kind of file from what its name says';
  if (TEXT.includes(extension)) return isDocumentOrArchive(data) || data.includes(0) ? disguised : null;
  if (IMAGE.includes(extension)) return data.length === 0 || isImage(data) ? null : disguised;
  if (FONT.includes(extension)) return starts(data, extension === 'woff' ? 'wOFF' : 'wOF2') ? null : disguised;
  return starts(data, '%PDF') ? null : disguised;
}
