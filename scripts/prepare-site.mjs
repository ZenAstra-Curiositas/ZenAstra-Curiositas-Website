#!/usr/bin/env node
/**
 * Generates the files that must exist before `astro dev` / `astro build` but are never committed
 * (see .gitignore): favicons, touch icon, manifest icons, the default social-sharing image, the web manifest
 * and (when scripts/prepare-admin.mjs exists) the admin portal assets.
 *
 * Every image is derived from the official seal, src/assets/brand/zac-seal.png, which is only scaled — never
 * recoloured, cropped or filtered. Running it twice produces identical files.
 *
 *   node scripts/prepare-site.mjs
 */
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import YAML from 'yaml';
import { REPO_ROOT } from './lib/content-files.mjs';
import { isEntryPoint } from './lib/entry.mjs';

const TRANSPARENT = { r: 0, g: 0, b: 0, alpha: 0 };
const WHITE = { r: 255, g: 255, b: 255, alpha: 1 };
const OXFORD = '#002147'; // brand colour, written once here because sharp reads SVG text, not CSS tokens

/** Same normalisation as astro.config.mjs: "/" or "/segment". */
export function normaliseBase(raw = process.env.BASE_PATH || '/') {
  return raw === '/' ? '/' : '/' + raw.replace(/^\/+|\/+$/g, '');
}

/** An .ico container holding PNG images (supported by every current browser). */
export function buildIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(images.length, 4);
  const entries = Buffer.alloc(16 * images.length);
  let offset = 6 + entries.length;
  images.forEach(({ size, png }, i) => {
    const o = i * 16;
    entries.writeUInt8(size >= 256 ? 0 : size, o);
    entries.writeUInt8(size >= 256 ? 0 : size, o + 1);
    entries.writeUInt8(0, o + 2); // palette
    entries.writeUInt8(0, o + 3);
    entries.writeUInt16LE(1, o + 4); // colour planes
    entries.writeUInt16LE(32, o + 6); // bits per pixel
    entries.writeUInt32LE(png.length, o + 8);
    entries.writeUInt32LE(offset, o + 12);
    offset += png.length;
  });
  return Buffer.concat([header, entries, ...images.map((i) => i.png)]);
}

export async function prepareSite({ root = REPO_ROOT, base = normaliseBase(), log = console.log } = {}) {
  const publicDir = path.join(root, 'public');
  const sealPath = path.join(root, 'src', 'assets', 'brand', 'zac-seal.png');
  if (!existsSync(sealPath)) throw new Error('Missing src/assets/brand/zac-seal.png');
  await mkdir(publicDir, { recursive: true });

  const seal = readFileSync(sealPath);
  const scaled = (size) =>
    sharp(seal).resize(size, size, { fit: 'contain', background: TRANSPARENT }).png({ compressionLevel: 9 }).toBuffer();

  const out = {};
  for (const size of [16, 32, 48, 192, 512]) out[size] = await scaled(size);
  // iOS fills transparency with black: give the touch icon a white ground and a little breathing room.
  out.touch = await sharp(seal)
    .resize(156, 156, { fit: 'contain', background: TRANSPARENT })
    .extend({ top: 12, bottom: 12, left: 12, right: 12, background: WHITE })
    .flatten({ background: WHITE })
    .png({ compressionLevel: 9 })
    .toBuffer();

  // Social-sharing card: the seal (which already carries the name) on Oxford Blue with quiet concentric rings.
  const W = 1200;
  const H = 630;
  const rings = [250, 310, 370, 430, 490, 550]
    .map(
      (r, i) =>
        `<circle cx="${W / 2}" cy="${H / 2}" r="${r}" fill="none" stroke="#ffffff" stroke-opacity="${(0.2 - i * 0.025).toFixed(3)}" stroke-width="1.2"/>`,
    )
    .join('');
  const background = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="${OXFORD}"/>${rings}</svg>`,
  );
  const ogSeal = await sharp(seal).resize(440, 440, { fit: 'contain', background: TRANSPARENT }).png().toBuffer();
  const og = await sharp(background)
    .composite([{ input: ogSeal, left: Math.round((W - 440) / 2), top: Math.round((H - 440) / 2) }])
    .png({ compressionLevel: 9 })
    .toBuffer();

  // Manifest strings come from the same settings file the site uses, so they cannot drift.
  const site = YAML.parse(readFileSync(path.join(root, 'content', 'settings', 'site.yml'), 'utf8'));
  const manifest = {
    name: site.name,
    short_name: site.shortName,
    description: site.description,
    lang: 'en-GB',
    start_url: base === '/' ? '/' : base + '/',
    scope: base === '/' ? '/' : base + '/',
    display: 'browser',
    background_color: '#ffffff',
    theme_color: OXFORD,
    icons: [
      { src: `${base === '/' ? '' : base}/icon-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: `${base === '/' ? '' : base}/icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
    ],
  };

  const files = {
    'favicon.ico': buildIco([16, 32, 48].map((size) => ({ size, png: out[size] }))),
    'favicon-16.png': out[16],
    'favicon-32.png': out[32],
    'apple-touch-icon.png': out.touch,
    'icon-192.png': out[192],
    'icon-512.png': out[512],
    'og-default.png': og,
    'site.webmanifest': JSON.stringify(manifest, null, 2) + '\n',
  };
  for (const [name, data] of Object.entries(files)) await writeFile(path.join(publicDir, name), data);
  log(`prepare-site: wrote ${Object.keys(files).length} generated files to public/ (base "${base}")`);

  // Admin portal assets (Decap bundle, config.yml, site-meta.json) are produced by their own module.
  const adminModule = path.join(root, 'scripts', 'prepare-admin.mjs');
  if (existsSync(adminModule)) {
    const mod = await import(pathToFileURL(adminModule).href);
    await (mod.prepareAdmin ?? mod.default)({ root, base, env: process.env, log });
  }
  return Object.keys(files);
}

if (isEntryPoint(import.meta.url)) {
  prepareSite().catch((err) => {
    console.error(`prepare-site failed: ${err.message}`);
    process.exit(1);
  });
}
