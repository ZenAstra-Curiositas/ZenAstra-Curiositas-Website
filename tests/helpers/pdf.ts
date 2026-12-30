// Small synthetic PDF files for tests. Every word in them is made up, and nothing is taken from a real document.
import { deflateSync } from 'node:zlib';
import sharp from 'sharp';

export type Picture = { data: Buffer; width: number; height: number; channels: 1 | 3 };
/** A page holds lines of real text, a picture that fills it, both, or nothing. */
export type PdfPage = { lines?: string[]; picture?: Picture };

const WIDTH = 595;
const HEIGHT = 842;
const escape = (text: string) => text.replace(/[\\()]/g, '\\$&');

/** The bytes of a PDF with these pages. `info` fills the document properties; `catalog` adds entries to the catalog. */
export function pdf(pages: PdfPage[], { info = {} as Record<string, string>, catalog = '' } = {}): Buffer {
  const objects: Buffer[] = [];
  const add = (body: string | Buffer) => objects.push(Buffer.from(body)); // the object number is the new length
  const stream = (dictionary: string, data: Buffer) =>
    Buffer.concat([
      Buffer.from(`<< ${dictionary} /Length ${data.length} >>\nstream\n`),
      data,
      Buffer.from('\nendstream'),
    ]);

  add(''); // 1: the catalog, filled in once the page tree is known
  add(''); // 2: the page tree
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const kids: number[] = [];
  for (const { lines = [], picture } of pages) {
    let image = 0;
    if (picture) {
      const space = picture.channels === 1 ? '/DeviceGray' : '/DeviceRGB';
      image = add(
        stream(
          `/Type /XObject /Subtype /Image /Width ${picture.width} /Height ${picture.height} /ColorSpace ${space} ` +
            '/BitsPerComponent 8 /Filter /FlateDecode',
          deflateSync(picture.data),
        ),
      );
    }
    const text = lines.length
      ? `BT /F1 20 Tf 30 TL 60 ${HEIGHT - 80} Td ${lines.map((l) => `(${escape(l)}) Tj T*`).join(' ')} ET`
      : '';
    const draw = picture ? `q ${WIDTH} 0 0 ${HEIGHT} 0 0 cm /Im1 Do Q ` : '';
    const content = add(stream('', Buffer.from(draw + text)));
    const resources = `<< /Font << /F1 3 0 R >>${image ? ` /XObject << /Im1 ${image} 0 R >>` : ''} >>`;
    kids.push(
      add(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${WIDTH} ${HEIGHT}] /Resources ${resources} /Contents ${content} 0 R >>`,
      ),
    );
  }
  const properties = Object.entries(info).map(([key, value]) => `/${key} (${escape(value)})`);
  const infoNumber = properties.length ? add(`<< ${properties.join(' ')} >>`) : 0;
  objects[0] = Buffer.from(`<< /Type /Catalog /Pages 2 0 R ${catalog} >>`);
  objects[1] = Buffer.from(`<< /Type /Pages /Kids [${kids.map((n) => `${n} 0 R`).join(' ')}] /Count ${kids.length} >>`);

  const parts = [Buffer.from('%PDF-1.7\n')];
  const offsets: number[] = [];
  let length = parts[0].length;
  objects.forEach((body, i) => {
    offsets.push(length);
    const object = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), body, Buffer.from('\nendobj\n')]);
    parts.push(object);
    length += object.length;
  });
  const table = offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  parts.push(
    Buffer.from(
      `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${table}trailer\n` +
        `<< /Size ${objects.length + 1} /Root 1 0 R${infoNumber ? ` /Info ${infoNumber} 0 R` : ''} >>\n` +
        `startxref\n${length}\n%%EOF\n`,
    ),
  );
  return Buffer.concat(parts);
}

const xml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');

/** Lines of text drawn as a picture: what a scanned page is to the audit. */
export async function textPicture(
  lines: string[],
  { width = 1240, height = 1754, size = 44, ink = '#111111', paper = '#ffffff' } = {},
): Promise<Picture> {
  const rows = lines.map((l, i) => `<text x="90" y="${150 + i * size * 1.7}">${xml(l)}</text>`).join('');
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
    `<rect width="100%" height="100%" fill="${paper}"/>` +
    `<g font-family="DejaVu Sans, Liberation Sans, Arial, sans-serif" font-size="${size}" fill="${ink}">${rows}</g></svg>`;
  const { data, info } = await sharp(Buffer.from(svg))
    .flatten({ background: paper })
    .toColourspace('b-w')
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height, channels: info.channels as 1 | 3 };
}
