// Local dev server: serves ./public and routes /api/* to the same code Cloudflare runs.
// Usage: node dev/server.mjs   (env: PORT, DB_FILE, ADMIN_SETUP_KEY, EA_SIGNING_SECRET)
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createD1 } from './d1-shim.mjs';
import { handleApi } from '../src/app.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pub = join(root, 'public');
const env = {
  DB: createD1(process.env.DB_FILE || join(root, 'dev', 'local.sqlite'), join(root, 'schema.sql')),
  ADMIN_SETUP_KEY: process.env.ADMIN_SETUP_KEY || 'local-dev-setup-key-change-me',
  EA_SIGNING_SECRET: process.env.EA_SIGNING_SECRET || '',
};
// Mirror the production security headers from public/_headers (the "/*" block) so CSP issues show up locally.
const securityHeaders = {};
try {
  const block = (await readFile(join(pub, '_headers'), 'utf8')).split(/\n(?=\S)/)[0];
  for (const line of block.split('\n').slice(1)) { const m = line.match(/^\s+([\w-]+):\s*(.+)$/); if (m && m[1] !== 'Strict-Transport-Security') securityHeaders[m[1]] = m[2]; }
} catch { /* optional */ }
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon' };

export function start(port = Number(process.env.PORT || 8788)) {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://${req.headers.host}`);
      if (url.pathname.startsWith('/api/')) {
        const chunks = []; for await (const c of req) chunks.push(c);
        const headers = { ...req.headers, 'cf-connecting-ip': req.socket.remoteAddress };
        const r = await handleApi(new Request(url, { method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks) }), env);
        res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer())); return;
      }
      let p = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
      if (p.endsWith('/')) p += 'index.html';
      let f = join(pub, p);
      if (!f.startsWith(pub)) { res.writeHead(403); return res.end(); }
      try { if ((await stat(f)).isDirectory()) f = join(f, 'index.html'); } catch { if (!extname(f)) f += '.html'; }
      const data = await readFile(f);
      res.writeHead(200, { 'content-type': types[extname(f)] || 'application/octet-stream', ...securityHeaders }); res.end(data);
    } catch (e) { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('Not found'); }
  });
  return new Promise((ok) => server.listen(port, () => { ok(server); }));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  start().then((s) => console.log(`OBLOCK EA dev server on http://localhost:${s.address().port}  (admin setup key: ${env.ADMIN_SETUP_KEY})`));
}
export { env };
