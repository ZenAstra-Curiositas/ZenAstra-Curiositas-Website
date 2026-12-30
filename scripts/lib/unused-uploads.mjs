/**
 * Which uploaded files in a built site does no page use?
 *
 * The build copies EVERY image under src/assets/ and every file under public/uploads/ into dist/, whether a page shows
 * it or not. A photo uploaded for a draft, or for a team profile that has not consented, would therefore be public at a
 * guessable address. "Published" has to mean "used by a published page": the build removes the rest
 * (scripts/lib/prune-uploads.mjs) and the privacy audit fails if any is left.
 */
import { lstatSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { listFiles, toPosix } from './content-files.mjs';

const IMAGE = /\.(png|jpe?g|webp|avif|gif|svg|tiff?|heic|heif|bmp)$/i;
const TEXT = /\.(html|css|js|mjs|json|xml|txt|webmanifest)$/i;

const spellings = (name) => {
  const forms = [name, encodeURI(name), encodeURIComponent(name).replaceAll('%2F', '/')];
  return [...new Set(forms.flatMap((f) => [f, f.replaceAll('&', '&amp;'), f.replaceAll("'", '&#39;')]))];
};

/** Paths (relative to dist, slash separated) of uploaded files that nothing in the built site mentions. */
export function unreferencedUploads(dist) {
  const files = listFiles(dist)
    .filter((file) => !lstatSync(file).isSymbolicLink())
    .map((file) => toPosix(path.relative(dist, file)));
  const uploads = files.filter((f) => f.startsWith('uploads/') || (f.startsWith('_astro/') && IMAGE.test(f)));
  const candidates = new Set(uploads);
  const text = files
    .filter((f) => TEXT.test(f) && !candidates.has(f))
    .map((f) => readFileSync(path.join(dist, f), 'utf8'))
    .join('\n');
  return uploads.filter((f) => {
    // Generated assets have unique hashed names; files in uploads/ are matched by their path, not just their name.
    const needle = f.startsWith('_astro/') ? f.slice('_astro/'.length) : f;
    return !spellings(needle).some((form) => text.includes(form));
  });
}
