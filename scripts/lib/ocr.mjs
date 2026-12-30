/**
 * Optical character recognition for the privacy audit: what a person would read in a picture or on the pages of a
 * PDF. Every picture and page gets a status, so that "nothing was found" is never confused with "not looked at".
 *
 * Needs "tesseract" with its English ("eng"), Bengali ("ben") and script-detection ("osd") data, and for PDFs
 * poppler's "pdfinfo", "pdftoppm", "pdftotext" and "pdfdetach". Whatever is missing is reported in the result, never
 * passed over. Only printed, level text in English and Bangla is read: not handwriting, signatures, curved lettering
 * or faces. Text in another script is detected only when it makes up most of what cannot be read.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { inflateSync } from 'node:zlib';
import sharp from 'sharp';

/** Page statuses that mean the page was looked at properly. */
export const VERIFIED_PAGES = new Set(['read', 'blank']);
/** Statuses a person may clear by looking at the page: the programs ran, but could not tell what is there. */
export const CHECKABLE_BY_EYE = new Set(['no-text', 'unclear', 'unsupported-script']);

/** The long side of a rendered page in pixels: about 200 dots per inch for A4, and bounded for very large pages. */
const PAGE_PIXELS = 2400;
/** Anything darker than almost white counts as a mark on the page. */
const MARK_LEVEL = 250;
const MARK_SHARE = 0.00001;
/** A second pass turns everything darker than this black, so that pale lettering is not lost. */
const PALE_LEVEL = 235;
/** Below this average certainty, or with this share of doubtful words, what was "read" may well be noise. */
const MIN_CONFIDENCE = 65;
const MAX_DOUBTFUL = 0.25;
const MAX_PAGES = 200;
const MAX_FRAMES = 20;

const cache = new Map();
const sha256 = (data) => createHash('sha256').update(data).digest('hex');

const doubtful = (result) => result.confidence < MIN_CONFIDENCE || result.doubtful > MAX_DOUBTFUL;

/** Lines that wrap are one paragraph, so that a sentence is judged whole. */
const paragraphs = (text) =>
  text
    .replaceAll('\f', '\n')
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s*\n\s*/g, ' ').trim())
    .filter(Boolean)
    .join('\n\n');

/** tesseract's table of words → the text by paragraph and by block, and how sure the program was. */
function fromTsv(tsv) {
  const blocks = new Map(); // block → paragraph → words
  const certainty = [];
  for (const line of tsv.split('\n').slice(1)) {
    const cells = line.split('\t');
    const word = cells[11]?.trim();
    if (cells[0] !== '5' || !word) continue;
    const block = blocks.get(cells[2]) ?? new Map();
    block.set(cells[3], [...(block.get(cells[3]) ?? []), word]);
    blocks.set(cells[2], block);
    certainty.push(Number(cells[10]));
  }
  const words = certainty.length;
  const grouped = [...blocks.values()].map((block) => [...block.values()].map((w) => w.join(' ')));
  const texts = grouped.flat();
  // A sentence may be split into two "paragraphs", and a short label may stand apart from its value.
  const whole = grouped.filter((block) => block.length > 1).map((block) => block.join(' '));
  const labelled = texts.flatMap((t, i) => (t.split(' ').length <= 4 && texts[i + 1] ? [`${t} ${texts[i + 1]}`] : []));
  return {
    words,
    confidence: words ? certainty.reduce((a, b) => a + b, 0) / words : 0,
    doubtful: words ? certainty.filter((c) => c < 60).length / words : 0,
    text: [...texts, ...whole, ...labelled].join('\n\n'),
  };
}

async function hasMarks(image) {
  const data = await sharp(image).flatten({ background: '#ffffff' }).grayscale().raw().toBuffer();
  let marks = 0;
  for (const value of data) if (value < MARK_LEVEL) marks++;
  return marks > data.length * MARK_SHARE;
}

/** Actions and embedded content that have no place in a published document. */
const ACTIONS =
  /\/(JavaScript|Launch|SubmitForm|ImportData|GoToR|GoToE|RichMedia|XFA|EmbeddedFiles?|Filespec)(?![A-Za-z])|\/(JS|AA)\s*(?=[<(\d])/g;

/** Action keys and link addresses, read from the file and its compressed objects (picture data is left alone). */
function objects(data) {
  const raw = data.toString('latin1');
  const parts = [];
  let at = 0;
  for (const match of raw.matchAll(/stream\r?\n/g)) {
    if (match.index < at) continue;
    const before = raw.slice(at, match.index);
    parts.push(before);
    const end = raw.indexOf('endstream', match.index);
    if (end < 0) break;
    const dictionary = before.slice(Math.max(0, before.lastIndexOf(' obj')));
    if (!/\/Subtype\s*\/Image/.test(dictionary) && /\/FlateDecode/.test(dictionary)) {
      try {
        const body = data.subarray(match.index + match[0].length, end);
        parts.push(inflateSync(body, { maxOutputLength: 32_000_000 }).toString('latin1'));
      } catch {
        /* not readable this way */
      }
    }
    at = end + 'endstream'.length;
  }
  parts.push(raw.slice(at));
  const text = parts.join('\n');
  return {
    actions: [...new Set([...text.matchAll(ACTIONS)].map((m) => m[1] ?? m[2]))],
    links: [...text.matchAll(/\/URI\s*\(((?:\\.|[^\\)])*)\)/g)].map((m) => m[1].replace(/\\(.)/g, '$1')),
  };
}

/**
 * @param {{ tools?: Record<string, string>, timeout?: number }} [options] `tools` names the programs to run (for the
 *   tests), `timeout` is the limit for each run in milliseconds.
 */
export function createOcr({ tools = {}, timeout = 120_000 } = {}) {
  const command = {
    tesseract: 'tesseract',
    pdfinfo: 'pdfinfo',
    pdftoppm: 'pdftoppm',
    pdftotext: 'pdftotext',
    pdfdetach: 'pdfdetach',
    ...tools,
  };
  const settings = sha256(JSON.stringify([command, timeout, process.env.TESSDATA_PREFIX ?? '']));

  function run(tool, args, options = {}) {
    const limits = { timeout, killSignal: /** @type {const} */ ('SIGKILL'), maxBuffer: 128 * 1024 * 1024 };
    const result = spawnSync(command[tool], args, { ...limits, ...options });
    let failure = null;
    if (result.error?.['code'] === 'ENOENT') failure = 'unavailable';
    else if (result.error?.['code'] === 'ETIMEDOUT') failure = 'timed-out';
    else if (result.error || result.status !== 0) failure = 'failed';
    return { failure, stdout: result.stdout?.toString('utf8') ?? '', stderr: result.stderr?.toString('utf8') ?? '' };
  }

  let installed;
  /** The wanted languages that can be read here. Empty when tesseract is missing. */
  function languages() {
    if (!installed) {
      const list = run('tesseract', ['--list-langs']);
      const names = list.failure ? [] : `${list.stdout}\n${list.stderr}`.split(/\r?\n/).map((line) => line.trim());
      installed = ['eng', 'ben'].filter((language) => names.includes(language));
    }
    return installed;
  }

  function recognise(png) {
    if (!languages().includes('eng')) return { failure: 'unavailable' };
    const result = run('tesseract', ['stdin', 'stdout', '-l', languages().join('+'), 'tsv'], { input: png });
    return result.failure ? { failure: result.failure } : { failure: null, ...fromTsv(result.stdout) };
  }

  /** Both passes: the image as it looks, then with pale marks made dark. */
  async function read(png) {
    const first = recognise(png);
    if (first.failure) return first;
    const pale = recognise(await sharp(png).grayscale().threshold(PALE_LEVEL).png().toBuffer());
    if (pale.failure) return pale;
    return { ...first, text: [first.text, pale.text].filter(Boolean).join('\n\n') };
  }

  /** The writing system seen in an image, or '' when the program cannot tell. */
  function scriptOf(png) {
    const result = run('tesseract', ['stdin', 'stdout', '--psm', '0'], { input: png });
    const sure = Number(result.stdout.match(/^Script confidence: ([\d.]+)/m)?.[1] ?? 0);
    return !result.failure && sure >= 2 ? (result.stdout.match(/^Script: (\w+)/m)?.[1] ?? '') : '';
  }
  const readable = (script) => script === 'Latin' || (script === 'Bengali' && languages().includes('ben'));
  /** True when a text layer is largely in letters that the rules do not understand. */
  const foreign = (text) =>
    (text.match(/\p{L}/gu) ?? []).filter(
      (letter) =>
        !/[\p{Script=Latin}\p{Script=Greek}]/u.test(letter) &&
        !(languages().includes('ben') && /\p{Script=Bengali}/u.test(letter)),
    ).length > 10;

  async function readPicture(data) {
    const texts = [];
    let strange = false; // words in a script the rules cannot read
    try {
      const meta = await sharp(data).metadata();
      const { width = 0, hasAlpha, pages = 1 } = meta;
      const height = meta.pageHeight ?? meta.height ?? 0;
      if (width < 40 || height < 12) return { status: 'too-small', text: '' };
      const target = Math.min(3000, width * Math.max(1, Math.min(3, Math.round(1600 / width))));
      for (let frame = 0; frame < Math.min(pages, MAX_FRAMES); frame++) {
        // A see-through picture is read on white and on black, so that pale lettering is not lost.
        for (const background of hasAlpha ? ['#ffffff', '#000000'] : ['#ffffff']) {
          const one = sharp(data, { page: frame }).flatten({ background }).grayscale().resize({ width: target });
          const png = await one.png().toBuffer();
          const result = await read(png);
          if (result.failure) return { status: result.failure, text: texts.join('\n\n') };
          texts.push(result.text);
          if (result.words >= 3 && doubtful(result)) {
            const script = scriptOf(png);
            strange ||= Boolean(script) && !readable(script);
          }
        }
      }
      const text = texts.filter(Boolean).join('\n\n');
      if (strange) return { status: 'unsupported-script', text };
      return { status: pages > MAX_FRAMES ? 'partial' : text ? 'read' : 'no-text', text };
    } catch {
      return { status: 'failed', text: texts.join('\n\n') };
    }
  }

  async function readPage(file, number, folder) {
    const range = ['-f', `${number}`, '-l', `${number}`];
    const layer = run('pdftotext', ['-q', ...range, '-enc', 'UTF-8', file, '-']);
    const written = layer.failure ? '' : paragraphs(layer.stdout);
    const page = { number, status: 'failed', words: 0, confidence: 0, text: written };
    const stem = path.join(folder, `page-${number}`);
    const scale = ['-scale-to', `${PAGE_PIXELS}`, '-png', '-singlefile'];
    const render = run('pdftoppm', ['-q', ...range, ...scale, file, stem]);
    if (render.failure) return { ...page, status: render.failure };
    try {
      const image = readFileSync(`${stem}.png`);
      const result = await read(image);
      if (result.failure) return { ...page, status: result.failure };
      let status = 'read';
      if (!result.words && !written) status = (await hasMarks(image)) ? 'no-text' : 'blank';
      else if (result.words && doubtful(result)) status = 'unclear';
      if (status === 'no-text' || status === 'unclear') {
        const script = scriptOf(image);
        if (script && !readable(script)) status = 'unsupported-script';
      }
      // Text stored in the file can be invisible on the page, so a page whose text layer was not read is not done.
      if (layer.failure && VERIFIED_PAGES.has(status)) status = layer.failure;
      else if (foreign(written)) status = 'unsupported-script';
      return {
        number,
        status,
        words: result.words,
        confidence: Math.round(result.confidence),
        text: [result.text, written].filter(Boolean).join('\n\n'),
      };
    } catch {
      return page;
    }
  }

  async function readPdf(file, data) {
    const reading = {
      pageCount: 0,
      pages: [],
      properties: '',
      links: [],
      hazards: [],
      problems: [],
      coverage: 'none',
    };
    const info = run('pdfinfo', ['-enc', 'UTF-8', file]);
    if (info.failure) {
      reading.problems.push(
        {
          unavailable: 'was not opened: "pdfinfo" (poppler) is not installed',
          'timed-out': 'could not be opened in time',
          failed: 'could not be opened: it may be damaged or locked',
        }[info.failure],
      );
      return reading;
    }
    const field = (name) => info.stdout.match(new RegExp(`^${name}:[ \\t]*(.*)$`, 'm'))?.[1].trim() ?? '';
    reading.pageCount = Number(field('Pages')) || 0;
    if (field('Encrypted').startsWith('yes')) reading.problems.push('is encrypted, so parts of it cannot be checked');
    if (field('JavaScript') === 'yes') reading.hazards.push('contains script');
    const attached = run('pdfdetach', ['-list', file]);
    if (attached.failure) reading.problems.push('could not be checked for attached files');
    else if (!/^0 embedded files/m.test(attached.stdout))
      reading.hazards.push('carries attached files, which are not checked');
    const { actions, links } = objects(data);
    if (actions.length) reading.hazards.push(`contains actions or embedded content (${actions.join(', ')})`);
    reading.links = links;
    if (data.toString('latin1').split('startxref').length > 2 && field('Optimized') !== 'yes')
      reading.problems.push('keeps an earlier version of itself, which is not read: export a fresh copy');
    const xmp = run('pdfinfo', ['-meta', file]);
    reading.properties = [
      ...['Title', 'Subject', 'Keywords', 'Author', 'Creator'].map(field),
      xmp.failure ? '' : xmp.stdout.replace(/<[^>]*>/g, '\n'),
    ]
      .filter((value) => value.trim())
      .join('\n\n');
    if (!reading.pageCount) {
      reading.problems.push('has no pages that can be read');
      return reading;
    }
    const folder = mkdtempSync(path.join(tmpdir(), 'zac-ocr-'));
    try {
      for (let number = 1; number <= reading.pageCount; number++)
        reading.pages.push(
          number > MAX_PAGES
            ? { number, status: 'skipped', words: 0, confidence: 0, text: '' }
            : await readPage(file, number, folder),
        );
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
    const verified = reading.pages.filter((p) => VERIFIED_PAGES.has(p.status)).length;
    reading.coverage = verified === reading.pages.length ? 'complete' : verified ? 'partial' : 'none';
    return reading;
  }

  return {
    languages,
    /** @param {string | Buffer} source a file or its bytes */
    async picture(source) {
      const data = Buffer.isBuffer(source) ? source : readFileSync(source);
      const id = `picture|${settings}|${sha256(data)}`;
      if (!cache.has(id)) cache.set(id, await readPicture(data));
      return cache.get(id);
    },
    async pdf(file) {
      const data = readFileSync(file);
      const id = `pdf|${settings}|${sha256(data)}`;
      if (!cache.has(id)) cache.set(id, await readPdf(file, data));
      return cache.get(id);
    },
  };
}
