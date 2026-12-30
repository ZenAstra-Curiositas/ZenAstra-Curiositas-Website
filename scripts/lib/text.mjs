/**
 * Making text comparable. Personal data, names and unpublished passages can be written in many ways: markup between
 * the words, soft hyphens, non-breaking spaces, accents, full-width or Bengali digits, HTML entities, %20. Every check
 * reads them all the same way, so that none of these hides anything.
 */
import { decodeEntities } from './html.mjs';

const DIGIT = /\p{Nd}/u;
/** Any decimal digit (Bengali, Arabic-Indic, …) as its ASCII equivalent. */
const asciiDigits = (text) =>
  text.replace(/\p{Nd}/gu, (char) => {
    const code = char.codePointAt(0);
    if (code < 128) return char;
    let zero = code;
    while (code - (zero - 1) < 10 && DIGIT.test(String.fromCodePoint(zero - 1))) zero--;
    return String(code - zero);
  });

/** One spelling for dashes, spaces, quotes and digits; invisible characters (soft hyphen, zero width) removed. */
export const clean = (text) =>
  asciiDigits(
    decodeEntities(String(text))
      .normalize('NFKC')
      .replace(/\p{Cf}/gu, '')
      .replace(/\p{Pd}|\u2212/gu, '-')
      .replace(/[\p{Zs}\t]/gu, ' ')
      .replace(/[\u2018\u2019\u201B\u2032]/g, "'")
      .replace(/[\u201C\u201D]/g, '"'),
  );

/** `clean`, with Latin accents removed, so that "Zoë" and "Zoe" are the same word. */
export const fold = (text) =>
  clean(text)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC');

/** Percent escapes in addresses and file names, decoded where they are valid. */
export const decodeUrlEscapes = (text) =>
  String(text).replace(/(?:%[0-9a-f]{2})+/gi, (run) => {
    try {
      return decodeURIComponent(run);
    } catch {
      return run;
    }
  });

/** Only the words: lower case, no punctuation, single spaces. Two texts with the same words come out the same. */
export const words = (text) =>
  fold(decodeUrlEscapes(text))
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();

/** Elements that do not separate words, so that a phrase broken across them is still read as one. */
const INLINE = new Set(
  'a abbr b bdi bdo cite code data del dfn em font i ins kbd mark q ruby s samp small span strong sub sup time u var wbr'.split(
    ' ',
  ),
);
const TAG = /<(\/?)([a-zA-Z][\w:-]*)(?:[^>"']|"[^"]*"|'[^']*')*>/g;

/** What a visitor reads on a page, one line per block. Scripts, styles and comments are left out. */
export const visibleText = (html) =>
  String(html)
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, '\u0000')
    .replace(TAG, (_tag, _close, name) => (INLINE.has(name.toLowerCase()) ? '' : '\u0000'))
    .split('\u0000')
    .map((block) => block.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');

/** Markdown without its punctuation, as a reader would see the words. */
export const plainMarkdown = (markdown) =>
  String(markdown)
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/^\s*\[[^\]]+\]:\s*\S+.*$/gm, ' ') // link definitions
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, ' $1 ')
    .replace(/\[([^\]]*)\](?:\([^)]*\)|\[[^\]]*\])/g, '$1')
    .replace(/<\/?[a-zA-Z][^>]*>/g, '')
    .replace(/^\s*(?:\d{1,9}[.)]|[-*+])\s+/gm, '') // list markers
    .replace(/^\s*(?:#{1,6}|>)\s*/gm, '')
    .replace(/(\*\*|__|~~|`|\*|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}]))/gu, '');
