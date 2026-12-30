/**
 * Small readers for the HTML and CSS this site generates (well formed, attribute values quoted). Not a general parser:
 * it exists so the link check and the privacy audit read the built pages in exactly the same way.
 */
const INSIDE_TAG = `(?:[^>"']|"[^"]*"|'[^']*')*`;
const TOKEN = new RegExp(
  `<!--[\\s\\S]*?-->|<(script|style)\\b(${INSIDE_TAG})>([\\s\\S]*?)</\\1\\s*>|<([a-zA-Z][\\w:-]*)(${INSIDE_TAG})>`,
  'gi',
);
const ATTRIBUTE = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const NAMED = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  colon: ':',
  tab: '\t',
  newline: '\n',
  shy: '\u00AD',
  zwj: '\u200D',
  zwnj: '\u200C',
  hyphen: '\u2010',
  ndash: '\u2013',
  mdash: '\u2014',
  lsquo: '\u2018',
  rsquo: '\u2019',
  ldquo: '\u201C',
  rdquo: '\u201D',
  hellip: '\u2026',
  thinsp: ' ',
  ensp: ' ',
  emsp: ' ',
};

export const decodeEntities = (text) =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity) => {
    if (entity[0] !== '#') return NAMED[entity.toLowerCase()] ?? match;
    const code = /^#x/i.test(entity) ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });

/** Every element start tag: { tag, attrs, body } (body is the text of <script> and <style> only). */
export function elements(html) {
  const found = [];
  for (const m of html.matchAll(TOKEN)) {
    const tag = (m[1] ?? m[4])?.toLowerCase();
    if (!tag) continue; // a comment
    const attrs = {};
    for (const a of (m[2] ?? m[5] ?? '').matchAll(ATTRIBUTE))
      attrs[a[1].toLowerCase()] = decodeEntities(a[2] ?? a[3] ?? a[4] ?? '');
    found.push({ tag, attrs, body: m[3] ?? '' });
  }
  return found;
}

const CSS_URL = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^"')\s]+))\s*\)|@import\s+(?:"([^"]*)"|'([^']*)')/g;
const IMAGE_SET = /image-set\(((?:[^()]|\([^()]*\))*)\)/gi;
export const cssUrls = (css) => [
  ...[...css.matchAll(CSS_URL)].map((m) => m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5]),
  // image-set() also takes plain strings.
  ...[...css.matchAll(IMAGE_SET)].flatMap(([, list]) => [...list.matchAll(/["']([^"']+)["']/g)].map((m) => m[1])),
];

const srcset = (value) =>
  value
    .split(',')
    .map((part) => part.trim().split(/\s+/)[0])
    .filter(Boolean);

/** <link rel> values that make the browser contact the address without anyone clicking it. */
const LOADING_REL =
  /(^|\s)(stylesheet|preload|modulepreload|prefetch|preconnect|dns-prefetch|icon|apple-touch-icon|mask-icon|manifest)(\s|$)/i;
const SRC_TAGS = new Set(['img', 'script', 'iframe', 'frame', 'video', 'audio', 'source', 'track', 'embed', 'input']);

/**
 * Addresses named by a page. `kind` is "load" (fetched by the browser on its own), "form" (where a form is sent) or
 * "link" (followed only when the visitor chooses to).
 */
export function references(html) {
  const out = [];
  const add = (kind, url, tag) => url !== undefined && url !== '' && out.push({ kind, url: url.trim(), tag });
  for (const { tag, attrs, body } of elements(html)) {
    if (SRC_TAGS.has(tag)) add('load', attrs.src, tag);
    for (const name of ['srcset', 'imagesrcset'])
      if (attrs[name] !== undefined) for (const url of srcset(attrs[name])) add('load', url, tag);
    if (attrs.poster !== undefined) add('load', attrs.poster, tag);
    if (attrs.background !== undefined) add('load', attrs.background, tag);
    // A "ping" address is contacted when the link is followed, without the visitor seeing it.
    if (attrs.ping !== undefined) for (const url of attrs.ping.split(/\s+/)) add('load', url, tag);
    if (tag === 'object') add('load', attrs.data, tag);
    if (tag === 'use' || tag === 'image' || tag === 'feimage') add('load', attrs.href ?? attrs['xlink:href'], tag);
    // A frame written out in the page loads whatever it names.
    if (tag === 'iframe' && attrs.srcdoc !== undefined) out.push(...references(attrs.srcdoc));
    if (tag === 'link') add(LOADING_REL.test(attrs.rel ?? '') ? 'load' : 'link', attrs.href, tag);
    if (tag === 'a' || tag === 'area') add('link', attrs.href, tag);
    if (tag === 'base') add('load', attrs.href, tag);
    if (tag === 'form') add('form', attrs.action, tag);
    if (attrs.formaction !== undefined) add('form', attrs.formaction, tag);
    if (tag === 'meta' && /^refresh$/i.test(attrs['http-equiv'] ?? ''))
      add('load', /url\s*=\s*['"]?([^'"]+)/i.exec(attrs.content ?? '')?.[1], tag);
    if (tag === 'meta' && /^(og:image|og:url|twitter:image)$/.test(attrs.property ?? attrs.name ?? ''))
      add('link', attrs.content, tag);
    if (attrs.style) for (const url of cssUrls(attrs.style)) add('load', url, tag);
    if (tag === 'style') for (const url of cssUrls(body)) add('load', url, tag);
  }
  return out;
}
