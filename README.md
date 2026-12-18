# Lexiaa Dracin — Discord Activity (gratis di Cloudflare Workers)

Web katalog + player Dracin (sumber sama kayak APK Lexiaa: dracinema.com) yang dibuka langsung di Discord lewat tombol Activity / command `/nonton` di bot.

```
Discord Activity (iframe) ──> Cloudflare Worker + static assets
                               ├─ index.html + main.js + style.css  (katalog, detail, player hls.js)
                               └─ worker.js  (API /api/* : scraper + proxy video/gambar, port dari DracinApi.kt)
```

## 1. Upload ke GitHub
Semua file sengaja ditaruh **datar di root** (tanpa subfolder), jadi bisa langsung di-upload lewat web GitHub (Add file → Upload files) atau di-push biasa. `node_modules` dan `dist` sudah di-ignore.

File di root: `index.html`, `main.js`, `style.css`, `worker.js`, `_headers`, `vite.config.js`, `package.json`, `gitignore.txt` (opsional, ganti nama jadi `.gitignore` kalau mau), `dev.vars.example.txt` (opsional, cuma contoh), `README.md`.
Tambahan: `server.js` (server Node alternatif non-Cloudflare), `wrangler.jsonc` (config Worker: `worker.js` = API, `dist/` = web). Nggak perlu folder `functions/`.

## 2. Deploy di Cloudflare (gratis)
1. dash.cloudflare.com → **Workers & Pages** → **Create** → **Import a repository** (Connect to Git) → pilih repo.
2. Build command: `npm run build` · Deploy command: `npx wrangler deploy` (bawaan, biarkan).
3. Buka `wrangler.jsonc`, pastikan `"name"` sama persis dengan nama Worker di dashboard (kalau beda, build bakal protes).
4. Variables:
   - **Build variables** (Settings → Build → Variables and secrets): `VITE_DISCORD_CLIENT_ID` = Application ID bot kamu, dan `NODE_VERSION` = `20`. Harus di sini karena dipakai saat build, bukan runtime.
   - (opsional, Settings → Variables and Secrets / runtime) `DRACIN_API_KEY` kalau key Dracinema berubah.
5. Deploy → dapat domain `https://NAMA.SUBDOMAIN.workers.dev`.

Cek di browser: `https://NAMA.SUBDOMAIN.workers.dev/api/catalog` harus keluar JSON daftar drama.

## 3. Aktifkan Activity di Discord
Developer Portal → aplikasi bot kamu:
1. **Activities** → *Enable Activities*.
2. **Activities → URL Mappings**: tambah `/` → `NAMA.SUBDOMAIN.workers.dev` (tanpa https://).
3. Pastikan ada "Entry Point Command" (otomatis dibuat saat Activities diaktifkan).
4. Opsional: di **Installation**, aktifkan *Guild Install* supaya Activity bisa dipakai di server.

## 4. Pakai
- Masuk voice channel → ikon roket (Activities) → pilih **Lexiaa Dracin**, atau ketik `/nonton` (bot ini sudah dipatch di `lexiaa-bot`, jalankan ulang bot supaya command-nya terdaftar).

## Jalan lokal
```
npm install
npm run build && npm run preview     # API + web di http://127.0.0.1:8787
```

## Catatan jujur
- **Belum diuji langsung ke dracinema.com** (dari sandbox gue nggak bisa akses situsnya). Logika parser/token/proxy sudah dites dengan data tiruan; kalau situs mengubah susunan halaman atau API, perbaiki di `worker.js` (bagian atas: parser/token).
- Video lewat proxy Worker: free plan = 100.000 request/hari (tiap segmen HLS = 1 request). Cukup untuk nonton ramai-ramai skala kecil.
- Belum ada sinkronisasi nonton bareng (play/pause serempak). Sekarang tiap orang memutar sendiri. Itu butuh Durable Objects/WebSocket — bisa jadi langkah berikutnya.
- Episode VIP/login di dracinema.com akan menampilkan pesan error, sama seperti di APK.
- Kalau video hitam di dalam Discord tapi jalan di browser, cek CSP Activity (blob: untuk media). Kasih tahu pesan error di console.

## Kalau muncul "Cannot destructure property 'items'" / "API nggak membalas JSON"
Artinya `/api/*` malah mengembalikan halaman web, bukan JSON: Worker (`worker.js`) nggak jalan. Tes: buka `/api/catalog` di browser.
- Project **Workers**: pastikan `wrangler.jsonc` ada di root dan deploy command `npx wrangler deploy`.
- Project **Pages**: build otomatis menyalin `worker.js` ke `dist/_worker.js`; build command `npm run build`, output `dist`.

## Kalau dracinema.com memblokir Cloudflare ("Attention Required | Cloudflare", HTTP 403)
Situs memblokir request dari server Cloudflare Workers/Pages. Solusinya: jalankan API di hosting non-Cloudflare memakai `server.js` (Node biasa, tanpa dependency tambahan, isi API sama persis dengan `worker.js`).

Contoh di hosting Node (Render, Koyeb, Railway, VPS, dll):
- Build command: `npm install && npm run build`
- Start command: `npm start`  (port otomatis dari env `PORT`)
- Env saat build: `VITE_DISCORD_CLIENT_ID` = Application ID bot. Opsional: `DRACIN_API_KEY`.
- Setelah live, cek `https://DOMAIN-KAMU/api/catalog`, lalu isi URL Mapping Discord `/` → `DOMAIN-KAMU` (tanpa https://).

Belum tentu semua hosting lolos: kalau IP-nya juga diblokir, hasilnya tetap 403. Cek dulu dengan `/api/catalog`.
