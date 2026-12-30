#!/usr/bin/env node
/**
 * Design-token lint for the ZAC identity rules (CLAUDE.md → "Design standards").
 * ERROR fails the run; WARN needs a human decision. Static analysis only: it does not replace looking at the rendered page.
 *   node scripts/design-lint.mjs
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const ALLOWED_RGB = new Set(['255,255,255', '0,33,71', '0,0,0', '0,91,70']); // White, Oxford Blue, Black, Deep Emerald
const BRAND_FONT = /^(?:cormorant garamond|inter|inter variable|libre baskerville)$/i;
const NAMED =
  'gold|goldenrod|orange|pink|purple|violet|magenta|red|crimson|maroon|yellow|amber|brown|tan|beige|ivory|lime|green|teal|cyan|aqua|turquoise|blue|navy|indigo|gray|grey|silver|slate|coral|salmon|tomato';
const NAMED_RE = new RegExp(`(?<![\\w-])(?:${NAMED})(?![\\w-])`, 'i');
const HEX = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{4}|[0-9a-f]{3})(?![0-9a-z_-])/gi;
const FN = /\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(([^()]*)\)/gi;

const issues = [];
const add = (level, file, line, msg) => issues.push({ level, file, line, msg });

function walk(dir, exts, out = []) {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!['node_modules', 'dist', '.astro', 'decap'].includes(e.name)) walk(p, exts, out);
    } else if (exts.includes(path.extname(e.name))) out.push(p);
  }
  return out;
}
const lineAt = (text, index) => text.slice(0, index).split('\n').length;
const blank = (s) => s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));

function rgbOfHex(h) {
  let x = h.slice(1);
  if (x.length <= 4) x = [...x].map((c) => c + c).join('');
  return [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16));
}
function rgbOfFn(name, inner) {
  if (!/^rgba?$/i.test(name)) return null;
  const nums = inner
    .replace(/\/.*$/, '')
    .split(/[\s,]+/)
    .filter(Boolean)
    .slice(0, 3);
  if (nums.length < 3 || nums.some((n) => /var\(|calc\(/.test(n))) return 'dynamic';
  return nums.map((n) => (n.endsWith('%') ? Math.round(parseFloat(n) * 2.55) : Math.round(parseFloat(n))));
}

function checkDecl(file, base, text, d) {
  const where = base + lineAt(text, d.index) - 1;
  const value = d.value.replace(/url\([^)]*\)/gi, '').replace(/(["'])(?:\\.|(?!\1).)*\1/g, '');
  if (/^font-family$/i.test(d.prop)) {
    const first = value
      .split(',')[0]
      .trim()
      .replace(/^['"]|['"]$/g, '');
    if (first && !/^var\(/.test(first) && !/^(?:inherit|initial|unset)$/i.test(first) && !BRAND_FONT.test(first))
      add(
        'ERROR',
        file,
        where,
        `font-family starts with "${first}"; use Cormorant Garamond, Inter or Libre Baskerville (via the font tokens)`,
      );
  }
  for (const m of value.matchAll(HEX)) {
    if (!ALLOWED_RGB.has(rgbOfHex(m[0]).join(',')))
      add('ERROR', file, where, `colour ${m[0]} is outside the four-colour palette`);
  }
  for (const m of value.matchAll(FN)) {
    const rgb = rgbOfFn(m[1], m[2]);
    if (rgb === 'dynamic') continue;
    if (rgb === null)
      add(
        'ERROR',
        file,
        where,
        `${m[1]}() colours are not allowed; use the palette tokens (rgb of the four colours, with alpha if needed)`,
      );
    else if (!ALLOWED_RGB.has(rgb.join(','))) add('ERROR', file, where, `${m[0]} is outside the four-colour palette`);
  }
  const stripped = value.replace(/var\([^)]*\)/g, '');
  if (
    /^(?:color|background(?:-color|-image)?|border(?:-[a-z]+)*|outline(?:-color)?|fill|stroke|stop-color|flood-color|caret-color|accent-color|text-decoration-color|box-shadow|text-shadow|--[\w-]+)$/i.test(
      d.prop,
    ) &&
    NAMED_RE.test(stripped)
  )
    add('ERROR', file, where, `named colour in "${d.prop}: ${d.value.trim().slice(0, 40)}": use palette tokens`);
}

function checkCss(file, text, baseLine = 1) {
  const clean = blank(text);
  for (const m of clean.matchAll(/([a-z-]+|--[\w-]+)\s*:\s*([^;{}]+)(?=;|})/gi))
    checkDecl(file, baseLine, clean, { prop: m[1], value: m[2], index: m.index });
  for (const m of clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sel = m[1].trim();
    const line = baseLine + lineAt(clean, m.index) - 1;
    if (
      /seal/i.test(sel) &&
      /(?:^|[;\s])(?:filter|backdrop-filter|mix-blend-mode|box-shadow|text-shadow|clip-path|mask(?:-image)?)\s*:/i.test(
        m[2],
      )
    )
      add(
        'WARN',
        file,
        line,
        `"${sel.slice(0, 50)}" styles a seal with filter/shadow/blend/clip: the seal must stay unaltered. Confirm this targets a container, not the image`,
      );
    if (/backdrop-filter/i.test(m[2])) {
      const b = /blur\(\s*([\d.]+)px/i.exec(m[2]);
      if (b && (+b[1] > 30 || +b[1] < 6))
        add('WARN', file, line, `backdrop blur ${b[1]}px is far from the 22px glass standard`);
    }
  }
  if (/\b(?:gold(?:en)?|crown)\b/i.test(clean))
    add(
      'ERROR',
      file,
      lineAt(clean, clean.search(/\b(?:gold(?:en)?|crown)\b/i)),
      'gold / crown styling is not part of the identity',
    );
}

const cssFiles = [...walk('src', ['.css']), ...walk('public/admin', ['.css'])];
const astroFiles = walk('src', ['.astro']);
for (const f of cssFiles) checkCss(f, readFileSync(f, 'utf8'));
for (const f of astroFiles) {
  const text = readFileSync(f, 'utf8');
  for (const m of text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) checkCss(f, m[1], lineAt(text, m.index));
  for (const m of text.matchAll(/\b(fill|stroke|stop-color|flood-color)\s*=\s*"([^"]+)"/gi))
    checkDecl(f, lineAt(text, m.index), text, { prop: m[1], value: m[2], index: m.index });
  for (const m of text.matchAll(/\bstyle\s*=\s*"([^"{}]+)"/gi))
    for (const d of m[1].matchAll(/([a-z-]+)\s*:\s*([^;]+)/gi))
      checkDecl(f, lineAt(text, m.index), text, { prop: d[1], value: d[2], index: m.index });
  if (/\b(?:gold(?:en)?|crown)\b/i.test(text.replace(/<!--[\s\S]*?-->/g, '')))
    add('ERROR', f, 0, 'gold / crown wording or styling is not part of the identity');
}

// Global accessibility / motion guarantees that only exist as CSS
if (cssFiles.some((f) => f.startsWith('src'))) {
  const all = cssFiles.map((f) => readFileSync(f, 'utf8')).join('\n');
  if (!/prefers-reduced-motion/.test(all)) add('ERROR', 'src/styles', 0, 'no prefers-reduced-motion handling found');
  if (!/prefers-reduced-transparency/.test(all))
    add(
      'ERROR',
      'src/styles',
      0,
      'no prefers-reduced-transparency handling found (glass must degrade to solid surfaces)',
    );
  if (!/@supports\s+not\s*\(?\s*\(?\s*(?:-webkit-)?backdrop-filter/.test(all))
    add('WARN', 'src/styles', 0, 'no @supports-not fallback for backdrop-filter found');
  if (!/:focus-visible/.test(all)) add('ERROR', 'src/styles', 0, 'no :focus-visible styles found');
}

// Claims review: wording that could imply affiliation or status ZAC does not have
for (const f of [...walk('content', ['.md', '.yml']), ...astroFiles]) {
  const text = readFileSync(f, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  const m = /\b(?:Nobel|Cambridge)\b|\bOxford\b(?!\s+Blue)/.exec(text);
  if (m)
    add(
      'WARN',
      f,
      lineAt(text, m.index),
      `"${m[0]}": ZAC must never imply affiliation with these institutions. Confirm the wording is purely descriptive`,
    );
  const c =
    /(?<!\bnot )(?<!\bno )\b(?:accredited by|affiliated with|in partnership with|partnered with|award[- ]winning)\b/i.exec(
      text,
    );
  if (c)
    add(
      'WARN',
      f,
      lineAt(text, c.index),
      `"${c[0]}": confirm this is true and approved; ZAC must not invent affiliations`,
    );
}

const errors = issues.filter((i) => i.level === 'ERROR');
for (const i of issues) console.log(`${i.level.padEnd(5)} ${i.file}${i.line ? `:${i.line}` : ''}  ${i.msg}`);
console.log(
  `\ndesign-lint: ${cssFiles.length} stylesheet(s), ${astroFiles.length} component(s) scanned: ${errors.length} error(s), ${issues.length - errors.length} warning(s)`,
);
process.exit(errors.length ? 1 : 0);
