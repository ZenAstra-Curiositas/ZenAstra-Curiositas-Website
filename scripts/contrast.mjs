#!/usr/bin/env node
/**
 * WCAG 2.x contrast ratios for the ZAC palette.
 *   node scripts/contrast.mjs                       matrix of palette pairs (plus common alpha variants of text colours)
 *   node scripts/contrast.mjs "#005B46" "#FFFFFF"   one pair; the foreground may be rgba(r,g,b,a) (composited over the background)
 */
import { isEntryPoint } from './lib/entry.mjs';

export const PALETTE = { White: '#FFFFFF', 'Oxford Blue': '#002147', Black: '#000000', 'Deep Emerald': '#005B46' };

function parse(c) {
  const s = String(c).trim();
  let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
  if (m) {
    const h = m[1].length === 3 ? [...m[1]].map((x) => x + x).join('') : m[1];
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).concat(1);
  }
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i.exec(s);
  if (m)
    return [
      +m[1],
      +m[2],
      +m[3],
      m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]),
    ];
  throw new Error(`Cannot parse colour: ${c}`);
}
const lin = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);

export function ratio(fg, bg) {
  const b = parse(bg);
  const f = parse(fg);
  const mixed = [0, 1, 2].map((i) => f[i] * f[3] + b[i] * (1 - f[3]));
  const [hi, lo] = [lum(mixed), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
const grade = (r) => (r >= 7 ? 'AAA' : r >= 4.5 ? 'AA' : r >= 3 ? 'AA large only' : 'FAIL');

if (isEntryPoint(import.meta.url)) {
  const [fg, bg] = process.argv.slice(2);
  if (fg && bg) {
    const r = ratio(fg, bg);
    console.log(`${fg} on ${bg}: ${r.toFixed(2)}:1  (${grade(r)})`);
  } else {
    const alphas = [1, 0.84, 0.72, 0.64];
    console.log('Text colour (alpha) on background → ratio and WCAG grade (body text needs ≥ 4.5, large text ≥ 3)\n');
    for (const [bn, bh] of Object.entries(PALETTE)) {
      for (const [fn, fh] of Object.entries(PALETTE)) {
        if (fn === bn) continue;
        const [r, g, b] = parse(fh);
        const cells = alphas.map((a) => {
          const v = ratio(`rgba(${r},${g},${b},${a})`, bh);
          return `${a === 1 ? 'solid' : `${Math.round(a * 100)}%`} ${v.toFixed(1)}`;
        });
        console.log(`${fn.padEnd(13)} on ${bn.padEnd(12)} ${cells.join('   ')}   [solid: ${grade(ratio(fh, bh))}]`);
      }
    }
  }
}
