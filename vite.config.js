import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';

// Struktur repo sengaja datar (semua file di root). API ada di worker.js (lihat wrangler.jsonc),
// hasil build web masuk ke dist/ dan disajikan sebagai static assets. _headers disalin ke dist/.
const copyHeaders = () => ({
  name: 'copy-headers',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: '_headers', source: readFileSync('_headers') });
  },
});

export default defineConfig({
  publicDir: false,
  plugins: [copyHeaders()],
  build: { outDir: 'dist', target: 'es2020' },
  // `npm run dev` cuma untuk lihat tampilan. Untuk API ikut jalan lokal: npm run build && npm run preview
  server: { proxy: { '/api': 'http://127.0.0.1:8787' } },
});
