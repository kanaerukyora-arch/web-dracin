import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';

// Struktur repo sengaja datar (semua file di root). Cloudflare Pages butuh folder `functions/` untuk API,
// jadi API dijalankan lewat "advanced mode": worker.js disalin ke dist/_worker.js saat build (begitu juga _headers).
const cloudflarePagesFiles = () => ({
  name: 'cloudflare-pages-files',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: '_worker.js', source: readFileSync('worker.js') });
    this.emitFile({ type: 'asset', fileName: '_headers', source: readFileSync('_headers') });
  },
});

export default defineConfig({
  publicDir: false,
  plugins: [cloudflarePagesFiles()],
  build: { outDir: 'dist', target: 'es2020' },
  // `npm run dev` cuma untuk lihat tampilan. Untuk API ikut jalan lokal: npm run build && npm run preview
  server: { proxy: { '/api': 'http://127.0.0.1:8788' } },
});
