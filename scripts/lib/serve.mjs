/**
 * Static server for the built site that behaves like GitHub Pages:
 *  - the site lives under `base` (e.g. /repo/); anything outside it is a 404
 *  - /dir redirects to /dir/ and /dir/ serves dir/index.html
 *  - unknown paths serve 404.html with a 404 status
 * Binds to loopback only.
 */
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import path from 'node:path';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.yml': 'text/yaml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.pdf': 'application/pdf',
};

export const normaliseBase = (base = '/') => (base === '/' ? '/' : `/${String(base).replace(/^\/+|\/+$/g, '')}/`);

export function startServer({ dir = 'dist', port = 4173, base = '/', host = '127.0.0.1' } = {}) {
  const root = path.resolve(dir);
  const prefix = normaliseBase(base);
  const headers = (file) => ({
    'Content-Type': TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  });

  const sendFile = (req, res, file, status = 200) => {
    res.writeHead(status, headers(file));
    if (req.method === 'HEAD') return res.end();
    createReadStream(file).pipe(res);
  };
  const notFound = (req, res) => {
    const page = path.join(root, '404.html');
    if (existsSync(page)) return sendFile(req, res, page, 404);
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(req.method === 'HEAD' ? undefined : 'Not found');
  };

  const server = createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      return res.end();
    }
    const url = new URL(req.url ?? '/', 'http://localhost');
    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      return notFound(req, res);
    }
    if (prefix !== '/') {
      if (pathname === prefix.slice(0, -1)) {
        res.writeHead(301, { Location: prefix + url.search });
        return res.end();
      }
      if (!pathname.startsWith(prefix)) return notFound(req, res);
      pathname = '/' + pathname.slice(prefix.length);
    }
    const target = path.join(root, pathname);
    if (target !== root && !target.startsWith(root + path.sep)) return notFound(req, res);

    let file = target;
    if (existsSync(file) && statSync(file).isDirectory()) {
      if (!pathname.endsWith('/')) {
        res.writeHead(301, { Location: `${prefix}${pathname.slice(1)}/${url.search}` });
        return res.end();
      }
      file = path.join(file, 'index.html');
    }
    if (!existsSync(file) || !statSync(file).isFile()) return notFound(req, res);
    sendFile(req, res, file);
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve(server));
  });
}
