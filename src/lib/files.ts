// File facts for the document library. Pure helpers plus one build-time stat of a file in /public.
import { statSync } from 'node:fs';
import { resolve } from 'node:path';

/** 0 B, 812 B, 54 KB, 2.1 MB, 14 MB: short, human, never more precision than a reader needs. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

export interface PublicFile {
  /** The file exists in /public, so a link to it will not be broken. */
  exists: boolean;
  bytes: number;
  /** Human size such as "2.1 MB"; empty when the file is missing. */
  size: string;
  /** Upper-case format label such as "PDF". */
  format: string;
}

/**
 * Looks up a file that the site serves from /public (for example "/documents/x.pdf") at build time,
 * so a download link is shown only for a file that really exists and its size is a measured fact.
 */
export function publicFile(urlPath: string, root: string = process.cwd()): PublicFile {
  const rel = urlPath.replace(/^\/+/, '');
  const format = (rel.split('.').pop() ?? '').toUpperCase();
  const missing: PublicFile = { exists: false, bytes: 0, size: '', format };
  if (!rel || rel.split('/').includes('..')) return missing;
  try {
    const stat = statSync(resolve(root, 'public', rel));
    if (!stat.isFile()) return missing;
    return { exists: true, bytes: stat.size, size: formatBytes(stat.size), format };
  } catch {
    return missing;
  }
}
