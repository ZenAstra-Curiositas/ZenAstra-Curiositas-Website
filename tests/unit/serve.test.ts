import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startServer } from '../../scripts/lib/serve.mjs';

let dir: string;
let server: Server;
let origin: string;

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'zac-serve-'));
  mkdirSync(path.join(dir, 'about'));
  writeFileSync(path.join(dir, 'index.html'), '<h1>home</h1>');
  writeFileSync(path.join(dir, 'about', 'index.html'), '<h1>about</h1>');
  writeFileSync(path.join(dir, '404.html'), '<h1>custom 404</h1>');
  server = (await startServer({ dir, port: 0, base: '/repo/' })) as Server;
  origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(() => {
  server.close();
  rmSync(dir, { recursive: true, force: true });
});

const get = (p: string, init?: RequestInit) => fetch(origin + p, { redirect: 'manual', ...init });
const raw = (p: string) =>
  new Promise<{ status: number; body: string }>((resolve, reject) => {
    const req = request(origin + p, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
    });
    req.on('error', reject);
    req.end();
  });

describe('GitHub Pages emulation', () => {
  it('serves the site under its base path', async () => {
    const res = await get('/repo/');
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('home');
    expect(res.headers.get('content-type')).toContain('text/html');
  });
  it('redirects a directory to its trailing-slash form, keeping the query', async () => {
    const res = await get('/repo/about?x=1');
    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe('/repo/about/?x=1');
  });
  it('serves the custom 404 page with a 404 status, including outside the base path', async () => {
    for (const p of ['/repo/missing/', '/']) {
      const res = await get(p);
      expect(res.status).toBe(404);
      expect(await res.text()).toContain('custom 404');
    }
  });
  it('refuses path traversal out of the site directory', async () => {
    const res = await raw('/repo/%2e%2e/%2e%2e/etc/passwd');
    expect(res.status).toBe(404);
    expect(res.body).not.toContain('root:');
  });
  it('allows only GET and HEAD', async () => {
    expect((await get('/repo/', { method: 'POST' })).status).toBe(405);
    expect((await get('/repo/', { method: 'HEAD' })).status).toBe(200);
  });
});
