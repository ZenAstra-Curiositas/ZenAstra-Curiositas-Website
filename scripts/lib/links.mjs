/**
 * Every internal address in the built site must lead somewhere: pages, files, #anchors, search results, sitemap,
 * manifest icons. The content validator checks what editors type; this checks what visitors actually get, including
 * the base path the site is published under.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { isFileExact, listFiles, toPosix } from './content-files.mjs';
import { cssUrls, decodeEntities, elements, references } from './html.mjs';

export function checkLinks({ dist, base = '/', site = 'http://localhost:4321' }) {
  const prefix = base.endsWith('/') ? base : `${base}/`;
  const origin = new URL(site).origin;
  const files = listFiles(dist).map((f) => toPosix(path.relative(dist, f)));
  const read = (rel) => readFileSync(path.join(dist, rel), 'utf8');
  const problems = [];
  const anchors = new Map();
  let links = 0;

  const anchorsOf = (rel) => {
    if (!anchors.has(rel)) {
      const ids = elements(read(rel)).flatMap((e) => [e.attrs.id, e.tag === 'a' ? e.attrs.name : undefined]);
      anchors.set(rel, new Set(ids.filter(Boolean)));
    }
    return anchors.get(rel);
  };

  /** Why `url`, named in the file served at `from`, leads nowhere; or null when it is fine or external. */
  const broken = (url, from) => {
    if (/^(mailto|tel|data|blob):/i.test(url)) return null;
    if (/^javascript:/i.test(url)) return 'is a javascript: link';
    const absolute = /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(url);
    let target;
    try {
      target = new URL(url, origin + from);
    } catch {
      return 'is not a valid address';
    }
    if (target.origin !== origin) return null; // another site: the privacy audit judges what may be loaded from there
    links++;
    // The 404 page is served at whatever address was asked for, so only rooted addresses work there.
    if (from === `${prefix}404.html` && !absolute && !/^[/#]/.test(url)) return 'is relative on the 404 page';
    if (`${target.pathname}/` === prefix) return 'is missing the trailing slash';
    if (!target.pathname.startsWith(prefix)) return `is outside the base path "${prefix}"`;
    let rel;
    try {
      rel = decodeURIComponent(target.pathname.slice(prefix.length));
    } catch {
      return 'is not a valid address';
    }
    if (rel === '' || rel.endsWith('/')) rel += 'index.html';
    if (!isFileExact(dist, rel))
      return isFileExact(dist, `${rel}/index.html`) ? 'is missing the trailing slash' : 'does not exist';
    const fragment = target.hash.slice(1);
    if (fragment && fragment !== 'top' && rel.endsWith('.html') && !anchorsOf(rel).has(decodeURIComponent(fragment)))
      return 'names an anchor that is not on that page';
    return null;
  };
  const check = (file, url, from) => {
    const why = broken(url, from);
    if (why) problems.push({ file, url, why });
  };
  const servedAt = (rel) => prefix + rel.replace(/(^|\/)index\.html$/, '$1');

  for (const file of files) {
    const from = servedAt(file);
    if (file.endsWith('.html')) {
      const html = read(file);
      for (const { url } of references(html)) check(file, url, from);
      for (const e of elements(html)) {
        if (e.tag !== 'link' || e.attrs.rel !== 'canonical') continue;
        if (e.attrs.href !== origin + from)
          problems.push({ file, url: e.attrs.href, why: 'is not this page’s address' });
      }
    } else if (file.endsWith('.css')) {
      for (const url of cssUrls(read(file))) check(file, url, from);
    } else if (file.endsWith('.webmanifest')) {
      for (const icon of JSON.parse(read(file)).icons ?? []) check(file, icon.src, from);
    } else if (file === 'search-index.json') {
      for (const entry of JSON.parse(read(file))) check(file, entry.url, prefix);
    } else if (/^sitemap.*\.xml$/.test(file)) {
      for (const m of read(file).matchAll(/<loc>([^<]*)<\/loc>/g)) check(file, decodeEntities(m[1]), prefix);
    } else if (file === 'robots.txt') {
      for (const m of read(file).matchAll(/^Sitemap:\s*(\S+)/gim)) check(file, m[1], prefix);
    }
  }
  return { problems, links, pages: files.filter((f) => f.endsWith('.html')).length };
}
