import type { ImageMetadata } from 'astro';
import { withBase, isExternal } from './url.ts';

// Everything uploaded through the CMS lands in src/assets/uploads, so Astro can optimise it
// (responsive sizes, modern formats). The brand folder holds the logo.
const local = import.meta.glob<{ default: ImageMetadata }>('/src/assets/**/*.{jpg,jpeg,png,webp,avif,gif,svg}', {
  eager: true,
});

export type ResolvedImage = { kind: 'asset'; meta: ImageMetadata } | { kind: 'url'; src: string };

/** Maps a path stored in content to something renderable, or null when it is empty/missing. */
export function resolveImage(path: string | undefined | null): ResolvedImage | null {
  const p = (path ?? '').trim();
  if (!p) return null;
  const hit = local[p];
  if (hit) return { kind: 'asset', meta: hit.default };
  if (isExternal(p)) return null; // never load an image from another host (the schemas refuse these already)
  if (p.startsWith('/') && !p.startsWith('/src/')) return { kind: 'url', src: withBase(p) };
  return null;
}
