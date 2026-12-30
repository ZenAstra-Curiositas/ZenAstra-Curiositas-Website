// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { pruneUnusedUploads } from './scripts/lib/prune-uploads.mjs';

/**
 * Deployment target (GitHub Pages).
 *  - SITE_URL  : origin, e.g. https://zenastra.github.io  (set by the workflow)
 *  - BASE_PATH : sub-path, e.g. /zenastra-curiositas      (set by the workflow; "/" for a custom domain)
 * Locally both default so `npm run dev` just works.
 */
const site = (process.env.SITE_URL || 'http://localhost:4321').replace(/\/+$/, '');
const rawBase = process.env.BASE_PATH || '/';
const base = rawBase === '/' ? '/' : '/' + rawBase.replace(/^\/+|\/+$/g, '');

export default defineConfig({
  site,
  base,
  output: 'static',
  trailingSlash: 'always',
  build: { format: 'directory', inlineStylesheets: 'auto' },
  devToolbar: { enabled: false },
  integrations: [
    sitemap({
      // Admin tools, the 404 page and search index are never listed.
      filter: (page) => !/\/(admin|404)\b/.test(page),
    }),
    // Uploaded images that no page uses must not be published (see scripts/lib/unused-uploads.mjs).
    pruneUnusedUploads(),
  ],
  vite: {
    build: { sourcemap: false }, // never ship source maps publicly
  },
});
