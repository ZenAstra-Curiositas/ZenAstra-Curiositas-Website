/** Prefix site-relative paths with the GitHub Pages base path. External links and anchors are untouched. */
const rawBase = (import.meta.env.BASE_URL as string) || '/';
export const BASE = rawBase.endsWith('/') ? rawBase : rawBase + '/';

export function isExternal(url: string): boolean {
  return /^(https?:)?\/\//i.test(url) || /^mailto:/i.test(url);
}

export function withBase(path: string): string {
  if (!path) return BASE;
  if (isExternal(path) || path.startsWith('#') || path.startsWith('data:')) return path;
  if (path.startsWith(BASE) && BASE !== '/') return path; // already prefixed
  return BASE + path.replace(/^\/+/, '');
}

/** Absolute URL (for canonical links, Open Graph, structured data). */
export function absoluteUrl(path: string, site: URL | undefined): string {
  if (isExternal(path)) return path;
  return new URL(withBase(path), site ?? 'http://localhost:4321').toString();
}
