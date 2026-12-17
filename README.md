# Lexiaa Dracin — Discord Activity (gratis di Cloudflare Pages)

Web katalog + player Dracin (sumber sama kayak APK Lexiaa: dracinema.com) yang dibuka langsung di Discord lewat tombol Activity / command `/nonton` di bot.

```
Discord Activity (iframe) ──> Cloudflare Pages
                               ├─ index.html + main.js + style.css  (katalog, detail, player hls.js)
                               └─ worker.js  (API /api/* : scraper + proxy video/gambar, port dari DracinApi.kt)
```

## 1. Upload ke GitHub
Semua file sengaja ditaruh **datar di root** (tanpa subfolder), jadi bisa langsung di-upload lewat web GitHub (Add file → Upload files) atau di-push biasa. `node_modules` dan `dist` sudah di-ignore.

File di root: `index.html`, `main.js`, `style.css`, `worker.js`, `_headers`, `vite.config.js`, `package.json`, `gitignore.txt` (opsional, ganti nama jadi `.gitignore` kalau mau), `dev.vars.example.txt` (opsional, cuma contoh), `README.md`.
Catatan: `worker.js` otomatis disalin jadi `dist/_worker.js` saat `npm run build` (Cloudflare Pages "advanced mode"), jadi nggak perlu folder `functions/`.

## 2. Deploy di Cloudflare Pages (gratis)
1. dash.cloudflare.com → **Workers & Pages** → **Create** → **Pages** → **Connect to Git** → pilih repo.
2. Build command: `npm run build`  · Output directory: `dist`
3. Environment variables (Production):
   - `VITE_DISCORD_CLIENT_ID` = Application ID bot kamu (Developer Portal → General Information)
   - `NODE_VERSION` = `20`
   - (opsional) `DRACIN_API_KEY` kalau key Dracinema berubah
4. Deploy → dapat domain `https://NAMA.pages.dev`.

Cek di browser: `https://NAMA.pages.dev/api/catalog` harus keluar JSON daftar drama.

## 3. Aktifkan Activity di Discord
Developer Portal → aplikasi bot kamu:
1. **Activities** → *Enable Activities*.
2. **Activities → URL Mappings**: tambah `/` → `NAMA.pages.dev` (tanpa https://).
3. Pastikan ada "Entry Point Command" (otomatis dibuat saat Activities diaktifkan).
4. Opsional: di **Installation**, aktifkan *Guild Install* supaya Activity bisa dipakai di server.

## 4. Pakai
- Masuk voice channel → ikon roket (Activities) → pilih **Lexiaa Dracin**, atau ketik `/nonton` (bot ini sudah dipatch di `lexiaa-bot`, jalankan ulang bot supaya command-nya terdaftar).

## Jalan lokal
```
npm install
npm run build && npm run preview     # API + web di http://127.0.0.1:8788
```

## Catatan jujur
- **Belum diuji langsung ke dracinema.com** (dari sandbox gue nggak bisa akses situsnya). Logika parser/token/proxy sudah dites dengan data tiruan; kalau situs mengubah susunan halaman atau API, perbaiki di `worker.js` (bagian atas: parser/token).
- Video lewat proxy Pages Functions: free plan = 100.000 request/hari (tiap segmen HLS = 1 request). Cukup untuk nonton ramai-ramai skala kecil.
- Belum ada sinkronisasi nonton bareng (play/pause serempak). Sekarang tiap orang memutar sendiri. Itu butuh Durable Objects/WebSocket — bisa jadi langkah berikutnya.
- Episode VIP/login di dracinema.com akan menampilkan pesan error, sama seperti di APK.
- Kalau video hitam di dalam Discord tapi jalan di browser, cek CSP Activity (blob: untuk media). Kasih tahu pesan error di console.
