/**
 * Text matching for the privacy audit: team members' names, and passages that belong only to unpublished material.
 * Both sides are normalised the same way first (scripts/lib/text.mjs), so that markup between the words, soft hyphens,
 * accents, punctuation, entities or "%20" do not hide a match. Findings never quote what was matched.
 */
import { decodeUrlEscapes, fold, plainMarkdown, visibleText, words } from './text.mjs';

/** How many consecutive words of unpublished text are enough to say that it was published. */
const WINDOW = 8;
const MARKUP = /\.(html|xml|svg|astro)$/i;
const MARKDOWN = /\.mdx?$/i;

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const word = (pattern) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${pattern})(?![\\p{L}\\p{N}])`, 'iu');
// Also matches file names and addresses: "given-family", "given_family", "given+family", "GivenFamily".
const joined = (parts) => parts.map(escape).join("[\\s\\-_.,'+]*");

/** One letter added, dropped or changed: how OCR typically misreads a name. */
function oneLetterApart(a, b) {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + (a.length >= b.length ? 1 : 0)) === b.slice(i + (b.length >= a.length ? 1 : 0));
}

/**
 * `full` matches the name as a whole (also without middle names); `part` any single distinctive part of it; `near`
 * a word that is one letter away from a distinctive part (for text read by OCR, where it only warns).
 */
export function nameMatchers(name) {
  const parts = fold(name)
    .split(/[\s\-_]+/)
    .filter(Boolean);
  if (!parts.length) return { full: null, part: null, near: () => false };
  const forms = [joined(parts)];
  if (parts.length > 2) forms.push(joined([parts[0], parts.at(-1)]));
  if (parts.length > 1) forms.push(joined([parts.at(-1), ...parts.slice(0, -1)])); // "Family, Given"
  const singles = parts.length > 1 ? parts.filter((p) => p.length >= 5) : [];
  const long = parts.filter((p) => p.length >= 5).map((p) => p.toLowerCase());
  const near = (text) =>
    (text.toLowerCase().match(/\p{L}+/gu) ?? []).some((w) => long.some((p) => oneLetterApart(w, p)));
  return { full: word(forms.join('|')), part: singles.length ? word(singles.map(escape).join('|')) : null, near };
}

const strings = (value) =>
  typeof value === 'string' ? [value] : value && typeof value === 'object' ? Object.values(value).flatMap(strings) : [];

/** The text of each entry of a JSON file (each element of a list), or null when it is not JSON. */
export function jsonEntries(text) {
  try {
    const data = JSON.parse(text);
    return (Array.isArray(data) ? data : [data]).map((entry) => strings(entry).join('\n'));
  } catch {
    return null;
  }
}

/** The ways a file spells things out: as stored, and as a reader sees it once markup and encoding are undone. */
export function views(path, text) {
  const stored = fold(decodeUrlEscapes(text));
  if (/\.(json|webmanifest)$/i.test(path))
    return [stored, ...(jsonEntries(text) ?? []).map((entry) => fold(decodeUrlEscapes(entry)))];
  if (MARKUP.test(path)) return [stored, fold(decodeUrlEscapes(visibleText(text)))];
  if (MARKDOWN.test(path)) return [stored, fold(decodeUrlEscapes(plainMarkdown(visibleText(text))))];
  return [stored];
}

/** The same views reduced to words, for finding passages. Separate entries stay separate. */
export function wordViews(path, text) {
  if (/\.(json|webmanifest)$/i.test(path)) {
    const entries = jsonEntries(text);
    if (entries) return entries.map(words);
  }
  if (MARKUP.test(path)) return [words(text), words(visibleText(text))];
  if (MARKDOWN.test(path)) return [words(text), words(plainMarkdown(text))];
  return [words(text)];
}

/** A test for whether a passage occurs in any of the given word strings. */
export function finder(segments) {
  const shingles = new Set();
  for (const segment of segments) {
    const list = segment.split(' ');
    for (let i = 0; i + WINDOW <= list.length; i++) shingles.add(list.slice(i, i + WINDOW).join(' '));
  }
  const whole = segments.map((segment) => ` ${segment} `).join('|');
  return (passage) => (passage.count === WINDOW ? shingles.has(passage.text) : whole.includes(` ${passage.text} `));
}

/** Every run of WINDOW words, or the whole text when it is shorter but still distinctive. */
function windows(text, minWords, minLength) {
  const list = words(text).split(' ').filter(Boolean);
  if (list.length > WINDOW)
    return Array.from({ length: list.length - WINDOW + 1 }, (_, i) => ({
      text: list.slice(i, i + WINDOW).join(' '),
      count: WINDOW,
    }));
  const whole = list.join(' ');
  return list.length >= minWords && whole.length >= minLength ? [{ text: whole, count: list.length }] : [];
}

/** Passages distinctive enough to show that an entry's text was published: its descriptive fields and its body. */
export const passages = ({ fields = [], body = '' }) => [
  ...fields.flatMap((field) => windows(String(field ?? ''), 3, 16)),
  ...windows(plainMarkdown(body), 4, 20),
];
