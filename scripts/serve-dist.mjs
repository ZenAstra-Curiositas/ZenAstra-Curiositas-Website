#!/usr/bin/env node
/** Serve dist/ the way GitHub Pages would.  node scripts/serve-dist.mjs [--dir dist] [--port 4173] [--base /repo/] */
import { existsSync } from 'node:fs';
import { normaliseBase, startServer } from './lib/serve.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const dir = arg('dir', 'dist');
const base = normaliseBase(arg('base', '/'));
if (!existsSync(`${dir}/index.html`)) {
  console.error(`✖ ${dir}/index.html not found. Build the site first: npm run build`);
  process.exit(1);
}
const server = await startServer({ dir, port: Number(arg('port', 4173)), base });
console.log(`Serving ${dir}/ at http://127.0.0.1:${server.address().port}${base} (GitHub Pages emulation)`);
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => server.close(() => process.exit(0)));
