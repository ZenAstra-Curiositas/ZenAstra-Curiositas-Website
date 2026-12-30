/**
 * robots.txt. Crawlers only read it at the root of a host, so it has an effect with a custom domain; on a
 * GitHub project address (a sub-path) it is served but ignored.
 */
import type { APIRoute } from 'astro';
import { absoluteUrl } from '../lib/url.ts';

export const GET: APIRoute = ({ site }) =>
  new Response(`User-agent: *\nAllow: /\n\nSitemap: ${absoluteUrl('/sitemap-index.xml', site)}\n`, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
