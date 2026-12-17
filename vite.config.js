import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';

// Struktur repo sengaja datar (semua file di root). API ada di worker.js.
// - Cloudflare Workers: pakai wrangler.jsonc (main = worker.js, assets = dist/).
// - Cloudflare Pages (build-nya otomatis set CF_PAGES=1): worker.js disalin ke dist/_worker.js (advanced mode).
const copyHeaders = () => ({
  name: 'copy-headers',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: '_headers', source: readFileSync('_headers') });
    if (process.env.CF_PAGES) this.emitFile({ type: 'asset', fileName: '_worker.js', source: readFileSync('worker.js') });
  },
});

export default defineConfig({
  publicDir: false,
  plugins: [copyHeaders()],
  build: { outDir: 'dist', target: 'es2020' },
  // `npm run dev` cuma untuk lihat tampilan. Untuk API ikut jalan lokal: npm run build && npm run preview
  server: { proxy: { '/api': 'http://127.0.0.1:8787' } },
});
