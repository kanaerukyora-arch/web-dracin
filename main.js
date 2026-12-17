import './style.css';
import Hls from 'hls.js';
import { DiscordSDK } from '@discord/embedded-app-sdk';

const app = document.getElementById('app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const img = (u) => (u ? `/api/img?u=${encodeURIComponent(u)}` : '');
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* abaikan */ } },
};

async function api(path) {
  const r = await fetch(path);
  let data = null;
  try { data = await r.json(); } catch { /* bukan JSON */ }
  if (!r.ok) throw new Error((data && data.error) || `Server membalas ${r.status}`);
  if (data === null) throw new Error('API nggak membalas JSON (worker/API belum aktif di deploy ini). Cek ' + path.split('?')[0] + ' langsung di browser.');
  return data;
}

// ---------------------------------------------------------------- Discord
async function bootDiscord() {
  const clientId = import.meta.env.VITE_DISCORD_CLIENT_ID;
  const inDiscord = new URLSearchParams(location.search).has('frame_id');
  if (!inDiscord || !clientId) return;       // dibuka di browser biasa: lewati SDK
  try { const sdk = new DiscordSDK(clientId); await sdk.ready(); }
  catch (e) { console.warn('Discord SDK gagal:', e); }
}

// ---------------------------------------------------------------- tampilan
let hls = null;
const stopPlayer = () => { if (hls) { hls.destroy(); hls = null; } };

const gridHtml = (items) => `<div class="grid">${items.map((d) => `
  <a class="card" href="#/d/${encodeURIComponent(d.url)}">
    <div class="poster">${d.cover ? `<img loading="lazy" alt="" src="${esc(img(d.cover))}">` : ''}</div>
    <div class="t">${esc(d.title)}</div>${d.epCount ? `<div class="s">${d.epCount} episode</div>` : ''}
  </a>`).join('')}</div>`;

const loading = () => { app.innerHTML = '<div class="grid">' + '<div class="skeleton"></div>'.repeat(8) + '</div>'; };
const showError = (e, retry) => {
  app.innerHTML = `<div class="note err">${esc(e.message || e)}<br><br><button class="btn ghost" id="retry">Coba lagi</button></div>`;
  document.getElementById('retry').onclick = retry;
};

async function home(genre) {
  stopPlayer(); loading();
  try {
    const { items, genres } = await api('/api/catalog' + (genre ? `?genre=${encodeURIComponent(genre)}` : ''));
    const chips = [{ name: 'Semua', slug: '' }, ...genres].map((g) =>
      `<a class="chip${(g.slug || '') === (genre || '') ? ' on' : ''}" href="#/${g.slug ? 'g/' + encodeURIComponent(g.slug) : ''}">${esc(g.name)}</a>`).join('');
    app.innerHTML = `<div class="chips">${chips}</div><h2>${genre ? 'Genre' : 'Terbaru'}</h2>${gridHtml(items)}`;
  } catch (e) { showError(e, () => home(genre)); }
}

async function search(q) {
  stopPlayer(); loading();
  try {
    const { items } = await api('/api/search?q=' + encodeURIComponent(q));
    app.innerHTML = `<h2>Hasil untuk "${esc(q)}"</h2>` + (items.length ? gridHtml(items) : '<div class="note">Nggak ada hasil.</div>');
  } catch (e) { showError(e, () => search(q)); }
}

async function detail(path) {
  stopPlayer(); loading();
  try {
    const { drama, genres, episodes } = await api('/api/detail?path=' + encodeURIComponent(path));
    const last = store.get('last:' + path);
    app.innerHTML = `
      <div class="detail">
        <div class="poster">${drama.cover ? `<img alt="" src="${esc(img(drama.cover))}">` : ''}</div>
        <div>
          <h1>${esc(drama.title)}</h1>
          <div class="chips">${genres.slice(0, 8).map((g) => `<a class="chip" href="#/g/${encodeURIComponent(g.slug)}">${esc(g.name)}</a>`).join('')}</div>
          <p>${esc(drama.intro)}</p>
          ${episodes.length ? `<a class="btn" href="#/p/${encodeURIComponent(path)}/${last && +last < episodes.length ? +last : 0}">${last ? 'Lanjut nonton' : 'Mulai nonton'}</a>` : '<div class="note">Episode belum tersedia.</div>'}
        </div>
      </div>
      ${episodes.length ? `<h2>${episodes.length} episode</h2><div class="eps">${episodes.map((e, i) => `<a class="ep" href="#/p/${encodeURIComponent(path)}/${i}">${i + 1}</a>`).join('')}</div>` : ''}`;
    detailCache = { path, drama, episodes };
  } catch (e) { showError(e, () => detail(path)); }
}

let detailCache = null;

async function play(path, idx) {
  stopPlayer();
  if (!detailCache || detailCache.path !== path) {
    loading();
    try { const d = await api('/api/detail?path=' + encodeURIComponent(path)); detailCache = { path, drama: d.drama, episodes: d.episodes }; }
    catch (e) { return showError(e, () => play(path, idx)); }
  }
  const { drama, episodes } = detailCache;
  if (idx < 0 || idx >= episodes.length) return (location.hash = `#/d/${encodeURIComponent(path)}`);
  store.set('last:' + path, String(idx));
  const at = (i) => `#/p/${encodeURIComponent(path)}/${i}`;

  app.innerHTML = `
    <div class="player">
      <h1>${esc(drama.title)} · Episode ${idx + 1}</h1>
      <div class="stage"><video id="v" controls playsinline></video><div class="msg" id="msg">Memuat video...</div></div>
      <div class="bar">
        <a class="btn ghost" href="#/d/${encodeURIComponent(path)}">Daftar episode</a>
        <span class="grow"></span>
        <select id="qual" aria-label="Kualitas" hidden></select>
        ${idx > 0 ? `<a class="btn ghost" href="${at(idx - 1)}">Sebelumnya</a>` : ''}
        ${idx < episodes.length - 1 ? `<a class="btn" href="${at(idx + 1)}">Berikutnya</a>` : ''}
      </div>
      <div class="eps">${episodes.map((e, i) => `<a class="ep${i === idx ? ' on' : ''}" href="${at(i)}">${i + 1}</a>`).join('')}</div>
    </div>`;

  const v = document.getElementById('v'); const msg = document.getElementById('msg'); const sel = document.getElementById('qual');
  const setMsg = (t, err) => { msg.textContent = t || ''; msg.className = 'msg' + (err ? ' err' : ''); msg.style.display = t ? '' : 'none'; };
  v.addEventListener('playing', () => setMsg(''));
  v.addEventListener('waiting', () => setMsg('Buffering...'));
  v.addEventListener('ended', () => { if (idx < episodes.length - 1) location.hash = at(idx + 1); });

  let streams;
  try { streams = (await api('/api/stream?path=' + encodeURIComponent(episodes[idx].url))).streams; }
  catch (e) { return setMsg(e.message, true); }
  if (!streams.length) return setMsg('Link video nggak ketemu', true);

  const load = (s, resume) => {
    stopPlayer();
    const start = () => { if (resume) v.currentTime = resume; v.play().catch(() => {}); };
    if (s.hls && Hls.isSupported()) {
      hls = new Hls({ maxBufferLength: 30 });
      hls.on(Hls.Events.ERROR, (_, d) => { if (d.fatal) setMsg('Video gagal diputar (' + d.details + '). Coba kualitas/server lain.', true); });
      hls.loadSource(s.src); hls.attachMedia(v);
      hls.on(Hls.Events.MANIFEST_PARSED, start);
    } else {
      v.src = s.src; v.addEventListener('loadedmetadata', start, { once: true });
    }
  };
  if (streams.length > 1) {
    sel.hidden = false;
    sel.innerHTML = streams.map((s, i) => `<option value="${i}">${esc(s.label)}</option>`).join('');
    sel.onchange = () => { setMsg('Memuat video...'); load(streams[+sel.value], v.currentTime); };
  }
  load(streams[0], 0);
}

// ---------------------------------------------------------------- router
function route() {
  const h = location.hash.replace(/^#\/?/, '');
  const [kind, ...rest] = h.split('/');
  window.scrollTo(0, 0);
  if (kind === 'd') return detail(decodeURIComponent(rest[0]));
  if (kind === 'p') return play(decodeURIComponent(rest[0]), parseInt(rest[1], 10) || 0);
  if (kind === 'g') return home(decodeURIComponent(rest[0]));
  if (kind === 's') return search(decodeURIComponent(rest[0]));
  return home();
}

document.getElementById('searchForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = document.getElementById('q').value.trim();
  if (q) location.hash = '#/s/' + encodeURIComponent(q);
});
window.addEventListener('hashchange', route);
bootDiscord().finally(route);
