/**
 * Checks on image files that are about to be published: location data and other text stored in photographs, and
 * active content in SVG. Text visible in pictures is read by scripts/lib/ocr.mjs.
 */
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import sharp from 'sharp';
import { cssUrls, decodeEntities, elements } from './html.mjs';

export const PHOTO = /\.(jpe?g|jfif|png|webp|avif|tiff?|heic|heif|gif)$/i;

/** Does raw EXIF data hold a GPS block? Reads the first directory of the TIFF structure only. */
export function exifHasGps(exif) {
  if (!exif) return false;
  const data = exif.subarray(0, 6).toString('latin1') === 'Exif\0\0' ? exif.subarray(6) : exif;
  const order = data.subarray(0, 2).toString('latin1');
  if (order !== 'II' && order !== 'MM') return false;
  const u16 = (o) => (order === 'II' ? data.readUInt16LE(o) : data.readUInt16BE(o));
  const u32 = (o) => (order === 'II' ? data.readUInt32LE(o) : data.readUInt32BE(o));
  const directory = u32(4);
  const entries = u16(directory);
  for (let i = 0; i < entries; i++) if (u16(directory + 2 + i * 12) === 0x8825) return true; // GPSInfo
  return false;
}

/** 'gps' when the photograph records where it was taken, 'unreadable' when that cannot be checked, else null. */
export async function photoProblem(file) {
  try {
    const { exif, xmp } = await sharp(readFileSync(file)).metadata();
    return exifHasGps(exif) || xmp?.toString('utf8').includes('GPSLatitude') ? 'gps' : null;
  } catch {
    return 'unreadable';
  }
}

/** Comment and text blocks that the image library does not report: JPEG comments and PNG text chunks. */
function commentBlocks(data) {
  const blocks = [];
  if (data.subarray(0, 8).toString('latin1') === '\x89PNG\r\n\x1a\n') {
    for (let at = 8; at + 8 <= data.length;) {
      const length = data.readUInt32BE(at);
      const type = data.subarray(at + 4, at + 8).toString('latin1');
      const body = data.subarray(at + 8, at + 8 + length);
      if (type === 'tEXt' || type === 'iTXt') blocks.push(body);
      if (type === 'zTXt' || type === 'iTXt') {
        // Compressed text starts after the keyword; try every plausible start and keep what inflates.
        for (let i = body.indexOf(0) + 1; i > 0 && i < Math.min(body.length, 200); i++) {
          if (body[i] !== 0x78) continue; // start of a zlib stream
          try {
            blocks.push(inflateSync(body.subarray(i), { maxOutputLength: 1_000_000 }));
            break;
          } catch {
            /* not the start of the stream */
          }
        }
      }
      at += 12 + length;
    }
  } else if (data[0] === 0xff && data[1] === 0xd8) {
    for (let at = 2; at + 4 <= data.length && data[at] === 0xff && data[at + 1] !== 0xda;) {
      const length = data.readUInt16BE(at + 2);
      if (data[at + 1] === 0xfe) blocks.push(data.subarray(at + 4, at + 2 + length)); // comment
      at += 2 + length;
    }
  }
  return blocks;
}

const printable = (buffer) =>
  // Windows writes some tags as UTF-16, so both readings are tried.
  [buffer.toString('utf8'), buffer.toString('utf16le'), buffer.subarray(1).toString('utf16le')].flatMap(
    (text) => text.match(/[\p{L}\p{M}\p{N}\p{P}\p{Zs}@+=<>]{4,}/gu) ?? [],
  );

/** The text stored inside a picture (a file or its bytes): EXIF, XMP, IPTC and comments. Empty when there is none. */
export async function embeddedText(picture) {
  const data = Buffer.isBuffer(picture) ? picture : readFileSync(picture);
  let blocks = commentBlocks(data);
  try {
    const { exif, xmp, iptc } = await sharp(data).metadata();
    blocks = blocks.concat([exif, xmp, iptc].filter(Boolean));
  } catch {
    /* reported by photoProblem */
  }
  return blocks.flatMap(printable).join('\n');
}

const RASTER_DATA = /^data:image\/(png|jpe?g|gif|webp|avif)[;,]/i;
const ELSEWHERE = /^(?:[a-z][\w+.-]*:)?\/\//i;
/** Elements that have no place in a picture: they run code, load other files or embed other documents. */
const ACTIVE_ELEMENTS = new Set([
  'script',
  'foreignobject',
  'iframe',
  'embed',
  'object',
  'audio',
  'video',
  'meta',
  'link',
  'handler',
]);

/** True when an SVG can run script or fetch something from elsewhere if opened directly. */
export function svgIsActive(source) {
  // As a browser reads it: character references and CSS escapes decoded.
  const text = decodeEntities(String(source)).replace(/\\([0-9a-f]{1,6})\s?/gi, (match, hex) =>
    parseInt(hex, 16) <= 0x10ffff ? String.fromCodePoint(parseInt(hex, 16)) : match,
  );
  if (
    /<script\b|\son[a-z]+\s*=|javascript:|<foreignObject\b|<!ENTITY|<\?xml-stylesheet|@import\b/i.test(text) ||
    /(?:href\s*=\s*["']?|url\(\s*["']?)\s*(?:https?:)?\/\//i.test(text)
  )
    return true;
  const badUrl = (value) => {
    // Browsers ignore control characters and spaces inside a scheme.
    // eslint-disable-next-line no-control-regex
    const url = value.replace(/[\u0000-\u0020]/g, '');
    return (
      /^(?:javascript|vbscript):/i.test(url) || ELSEWHERE.test(url) || (/^data:/i.test(url) && !RASTER_DATA.test(url))
    );
  };
  return elements(String(source)).some(({ tag, attrs, body }) => {
    const name = tag.replace(/^.*:/, '');
    if (ACTIVE_ELEMENTS.has(name)) return true;
    if (Object.keys(attrs).some((key) => key.startsWith('on'))) return true;
    if (/^(?:set|animate)/.test(name) && /^on|href$/i.test(attrs.attributename ?? '')) return true;
    const css = [attrs.style, name === 'style' ? decodeEntities(body) : '', ...Object.values(attrs)].join('\n');
    return (
      ['href', 'xlink:href', 'src'].some((key) => attrs[key] !== undefined && badUrl(attrs[key])) ||
      cssUrls(css).some(badUrl)
    );
  });
}
