// Server Node biasa (tanpa Cloudflare) untuk menjalankan Lexiaa Dracin di hosting lain.
// Dipakai kalau dracinema.com memblokir request dari Cloudflare Workers (halaman "Attention Required").
// Jalankan: npm run build && npm start   (port dari env PORT, default 8787)
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import worker from './worker.js';

const DIST = join(fileURLToPath(new URL('.', import.meta.url)), 'dist');
const PORT = Number(process.env.PORT) || 8787;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.map': 'application/json',
};

async function serveStatic(pathname) {
  let rel = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, '');
  if (rel.endsWith('/') || rel === '') rel = join(rel, 'index.html');
  const file = join(DIST, rel);
  if (!file.startsWith(DIST)) return new Response('Forbidden', { status: 403 });
  try {
    if (!(await stat(file)).isFile()) throw new Error('bukan file');
    const headers = { 'content-type': MIME[extname(file)] || 'application/octet-stream', 'x-content-type-options': 'nosniff' };
    if (file.includes(join(DIST, 'assets'))) headers['cache-control'] = 'public, max-age=31536000, immutable';
    return new Response(await readFile(file), { headers });
  } catch { return new Response('Not found', { status: 404 }); }
}

// Pola yang sama dengan Workers: worker.js memanggil env.ASSETS.fetch() untuk file statis.
const env = {
  ...process.env,
  ASSETS: { fetch: (req) => serveStatic(new URL(req.url).pathname) },
};

http.createServer(async (req, res) => {
  try {
    const url = `http://${req.headers.host || 'localhost'}${req.url}`;
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
    const out = await worker.fetch(new Request(url, { method: req.method, headers }), env, {});
    const h = {};
    out.headers.forEach((v, k) => { h[k] = v; });
    res.writeHead(out.status, h);
    if (!out.body || req.method === 'HEAD') return res.end();
    const stream = Readable.fromWeb(out.body);
    stream.on('error', () => res.destroy());
    res.on('close', () => stream.destroy());
    stream.pipe(res);
  } catch (e) {
    res.writeHead(500, { 'content-type': 'text/plain' });
    res.end('Server error: ' + (e && e.message ? e.message : e));
  }
}).listen(PORT, () => console.log(`Lexiaa Dracin jalan di http://127.0.0.1:${PORT}`));
