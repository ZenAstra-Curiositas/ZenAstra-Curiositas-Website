/**
 * Astro integration: after every build (also a bare `astro build`), delete uploaded files that no built page uses.
 * See scripts/lib/unused-uploads.mjs for why. Only the count is logged: a file name can name a person.
 */
import { rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unreferencedUploads } from './unused-uploads.mjs';

export function pruneUnusedUploads() {
  return {
    name: 'zac-prune-unused-uploads',
    hooks: {
      'astro:build:done': ({ dir, logger }) => {
        const dist = fileURLToPath(dir);
        const unused = unreferencedUploads(dist);
        for (const file of unused) rmSync(path.join(dist, file));
        if (unused.length) logger.info(`kept ${unused.length} unused upload(s) out of the published site`);
      },
    },
  };
}
