// Lexiaa Dracin - Cloudflare Worker (satu file) + static assets dari dist/ (lihat wrangler.jsonc).
// Port dari DracinApi.kt di APK Lexiaa.
// Rute: /api/catalog, /api/detail, /api/search, /api/stream, /api/img, /api/hls. Selain itu -> file statis.

const BASE = 'https://dracinema.com';
const UA = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';
const DEFAULT_KEY = 'xb3MdwdLrZrpaDXvrLLwfP==';
const apiKey = (env) => (env && env.DRACIN_API_KEY) || DEFAULT_KEY;

function json(data, status = 200, maxAge = 0) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': maxAge ? `public, max-age=${maxAge}` : 'no-store',
    },
  });
}

class DracinError extends Error {
  constructor(msg, status = 502) { super(msg); this.status = status; }
}

function fail(e) {
  return json({ error: e instanceof DracinError ? e.message : `Gagal: ${e && e.message ? e.message : e}` }, e && e.status ? e.status : 502);
}

async function getText(url, { api = false, env, cookie } = {}) {
  const h = { 'User-Agent': UA };
  if (api) {
    h.Referer = BASE + '/'; h['X-API-Key'] = apiKey(env); h.Accept = 'application/json, text/plain, */*';
  } else {
    h.Accept = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'; h['Accept-Language'] = 'id-ID,id;q=0.9,en;q=0.5';
    h['Upgrade-Insecure-Requests'] = '1';
  }
  if (cookie) h.Cookie = cookie;
  // Kalau 403 di dracinema.com, coba lagi lewat www.dracinema.com (dan sebaliknya).
  const tries = [url];
  try {
    const u = new URL(url);
    if (u.hostname === 'dracinema.com') { u.hostname = 'www.dracinema.com'; tries.push(u.href); }
    else if (u.hostname === 'www.dracinema.com') { u.hostname = 'dracinema.com'; tries.push(u.href); }
  } catch { /* abaikan */ }
  let last = null;
  for (const t of tries) {
    const r = await fetch(t, { headers: h, redirect: 'follow' });
    const body = await r.text();
    if (r.ok) return { body, res: r };
    last = { r, body };
    if (r.status !== 403 && r.status !== 429) break;
  }
  const mitig = last.r.headers.get('cf-mitigated') || '';
  const snip = last.body.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
  throw new DracinError(`Situs membalas HTTP ${last.r.status}${mitig ? ' (' + mitig + ')' : ''}${snip ? ': ' + snip : ''}`);
}

const ENT = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };
function decodeEntities(s) {
  return String(s || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, g) => {
    if (g[0] === '#') {
      const n = g[1].toLowerCase() === 'x' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return ENT[g.toLowerCase()] ?? m;
  });
}
const stripTags = (s) => decodeEntities(String(s || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

function cleanTitle(t) {
  return String(t || '')
    .replace(/\s+Full\s+Episode\s+Subtitle\s+Indonesia\s+-\s+Dracinema/i, '')
    .replace(/\s+Sub\s+Indo\s+-\s+Dracinema/i, '')
    .replace(/\s+-\s+Dracinema/i, '')
    .trim();
}

function slugOf(t) {
  return String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]+/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function abs(u) {
  const s = String(u || '').trim();
  if (!s) return null;
  if (s.startsWith('http')) return s;
  if (s.startsWith('//')) return 'https:' + s;
  if (s.startsWith('/')) return BASE + s;
  return BASE + '/' + s;
}

const attr = (tag, name) => {
  const m = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(tag);
  return m ? decodeEntities(m[2] ?? m[3]) : '';
};

function unwrapNextImage(src) {
  if (src && src.includes('/_next/image')) {
    try { const u = new URL(src, BASE).searchParams.get('url'); if (u) return u; } catch { /* abaikan */ }
  }
  return src;
}

const idOf = (path) => path.substring(path.lastIndexOf('/') + 1).substring(path.substring(path.lastIndexOf('/') + 1).lastIndexOf('-') + 1);

function parseCards(html) {
  const seen = new Set(); const out = [];
  const re = /<a\b[^>]*?href="(\/movie\/[^"?#]+)[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const href = m[1]; const id = idOf(href);
    if (!id || seen.has(id)) continue;
    const img = /<img\b[^>]*>/i.exec(m[2]);
    const tag = img ? img[0] : '';
    const title = cleanTitle(attr(tag, 'alt') || stripTags(m[2]));
    if (!title) continue;
    seen.add(id);
    const src = unwrapNextImage(attr(tag, 'src') || attr(tag, 'data-src'));
    out.push({ id, title, cover: abs(src), intro: '', url: href, epCount: 0 });
  }
  return out;
}

function parseGenres(html) {
  const seen = new Set(); const out = [];
  const re = /<a\b[^>]*?href="\/genre\/([^"?#/]+)[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const slug = m[1]; const name = stripTags(m[2]);
    if (!slug || !name || seen.has(slug)) continue;
    seen.add(slug); out.push({ name, slug });
  }
  return out;
}

function metaContent(html, prop) {
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const t = m[0];
    if (attr(t, 'property') === prop || attr(t, 'name') === prop) return attr(t, 'content');
  }
  return '';
}

function parseDetail(html, fallback) {
  let title = '';
  for (const m of html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)) {
    const t = stripTags(m[1]);
    if (t && t.toLowerCase() !== 'dracinema') { title = t; break; }
  }
  title = cleanTitle(title || metaContent(html, 'og:title')) || fallback.title;
  const cover = abs(metaContent(html, 'og:image')) || fallback.cover;
  let synopsis = '';
  const p = /<p\b[^>]*itemprop="description"[^>]*>([\s\S]*?)<\/p>/i.exec(html);
  if (p) synopsis = stripTags(p[1]);
  if (!synopsis) synopsis = metaContent(html, 'og:description') || metaContent(html, 'description');
  const seen = new Set(); const episodes = [];
  for (const m of html.matchAll(/href="([^"#]*\/play\/[^"#]*)"/gi)) {
    const href = decodeEntities(m[1]);
    if (seen.has(href)) continue;
    seen.add(href); episodes.push({ url: href.replace(/^https?:\/\/[^/]+/, ''), label: `Eps ${episodes.length + 1}` });
  }
  return { drama: { ...fallback, title, cover, intro: synopsis || fallback.intro }, genres: parseGenres(html), episodes };
}

// ---------------------------------------------------------------- stream
async function b64text(s) {
  try {
    const t = s.trim().replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(t + '='.repeat((4 - (t.length % 4)) % 4));
    let bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    if (bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
      const ds = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      bytes = new Uint8Array(await new Response(ds).arrayBuffer());
    }
    return new TextDecoder().decode(bytes);
  } catch { return null; }
}

const tryJson = (s) => { try { const o = JSON.parse(String(s).trim()); return o && typeof o === 'object' ? o : null; } catch { return null; } };

async function decodeToken(tok) {
  if (tok && typeof tok === 'object') return tok;
  const t = typeof tok === 'string' ? tok.trim() : '';
  if (!t) return null;
  const cands = [];
  const parts = t.split('.');
  if (parts.length >= 2) { const x = await b64text(parts[1]); if (x) cands.push(x); }
  cands.push(t, t.replace(/^"|"$/g, ''));
  const whole = await b64text(t); if (whole) cands.push(whole);
  if (parts.length >= 2) for (const p of parts) { const x = await b64text(p); if (x) cands.push(x); }
  if (t.includes(':')) { const x = await b64text(t.substring(t.indexOf(':') + 1)); if (x) cands.push(x); }
  for (const c of [...cands]) { const x = await b64text(c); if (x) cands.push(x); }
  const parsed = cands.map(tryJson).filter(Boolean);
  return parsed.find((o) => 'kind' in o || 'data' in o || 'videoUrls' in o) || parsed.find((o) => !('alg' in o)) || null;
}

function findVideoUrls(o) {
  if (Array.isArray(o)) { for (const x of o) { const r = findVideoUrls(x); if (r) return r; } return null; }
  if (o && typeof o === 'object') {
    if (Array.isArray(o.videoUrls)) return o.videoUrls;
    for (const k of Object.keys(o)) { const r = findVideoUrls(o[k]); if (r) return r; }
  }
  return null;
}

function parseVideoUrls(arr) {
  const fix = (raw) => (raw.startsWith('/') && !raw.startsWith('//') ? 'https://www.dracinema.com' + raw : abs(raw));
  const out = [];
  for (const e of arr) {
    if (typeof e === 'string') { const u = fix(e); if (u) out.push({ url: u, quality: 0, cdn: null }); continue; }
    if (!e || typeof e !== 'object') continue;
    const raw = ['url', 'videoUrl', 'src', 'playUrl', 'link'].map((k) => e[k]).find((v) => typeof v === 'string' && v.trim());
    if (!raw) continue;
    const u = fix(raw); if (!u) continue;
    const q = Number(e.quality ?? e.definition ?? e.resolution ?? 0) || 0;
    const cdn = ['cdn', 'provider', 'name'].map((k) => e[k]).find((v) => typeof v === 'string' && v && v !== 'null') || null;
    out.push({ url: u, quality: q, cdn });
  }
  return out;
}

function cookieHeader(res) {
  const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  return list.map((c) => c.split(';')[0]).join('; ');
}

async function streamFromApi(playPath, env) {
  const parts = playPath.replace(/^\/play\//, '').split('?')[0].replace(/^\/+|\/+$/g, '').split('/');
  const key = parts[0] || ''; const epStr = parts[1] || '1';
  if (!key) return null;
  const ep = /^\d+$/.test(epStr) ? parseInt(epStr, 10) : epStr;
  const pageUrl = BASE + playPath;
  const origins = [BASE, 'https://www.dracinema.com'];
  let cookie = '';
  try { const { res } = await getText(pageUrl, { env }); cookie = cookieHeader(res); } catch { /* lanjut tanpa cookie */ }
  let code = 0; let txt = '';
  for (let attempt = 0; attempt < 4; attempt++) {
    const origin = origins[(attempt + 1) % 2];
    const headers = {
      'User-Agent': UA, Referer: pageUrl, Origin: origin, 'X-API-Key': apiKey(env), 'Content-Type': 'application/json',
      Accept: 'application/json, text/plain, */*', 'Accept-Language': 'id-ID,id;q=0.9,en;q=0.5',
      'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-Mode': 'cors', 'Sec-Fetch-Dest': 'empty',
    };
    if (cookie) headers.Cookie = cookie;
    let r;
    try { r = await fetch(BASE + '/api/playback', { method: 'POST', headers, body: JSON.stringify({ movieKey: key, episode: ep }) }); }
    catch { return null; }
    code = r.status; txt = await r.text();
    if (code >= 200 && code < 300) break;
    if (!txt.includes('origin_refused')) break;
  }
  if (code < 200 || code >= 300) return null;
  const resp = tryJson(txt); if (!resp) return null;
  const dec = (await decodeToken(resp.token)) || ('data' in resp || 'kind' in resp ? resp : null);
  if (!dec) return null;
  if (dec.kind === 'login_required') throw new DracinError('Episode ini butuh login di dracinema.com', 403);
  if (dec.kind === 'vip_required') throw new DracinError('Episode ini khusus VIP di dracinema.com', 403);
  if (dec.kind === 'unreleased') throw new DracinError('Episode ini belum dirilis', 404);
  const arr = findVideoUrls(dec);
  if (!arr || !arr.length) return null;
  const list = parseVideoUrls(arr);
  return list.length ? list : null;
}

function arrayAfter(s, key) {
  const k = s.indexOf(key); if (k < 0) return null;
  const start = s.indexOf('[', k); if (start < 0) return null;
  let depth = 0; let inStr = false; let esc = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true; else if (c === '[') depth++; else if (c === ']') { depth--; if (depth === 0) return s.substring(start, i + 1); }
  }
  return null;
}

async function streamFromHtml(playPath, env) {
  const { body: html } = await getText(BASE + playPath, { env });
  let text = '';
  for (const m of html.matchAll(/self\.__next_f\.push\(\[\d+,\s*"((?:[^"\\]|\\.)*)"\]\)/g)) {
    try { text += JSON.parse(`"${m[1]}"`); } catch { text += m[1].replace(/\\"/g, '"').replace(/\\\\/g, '\\'); }
  }
  let out = [];
  const arrText = arrayAfter(text, '"videoUrls"');
  if (arrText) { try { out = parseVideoUrls(JSON.parse(arrText)); } catch { /* abaikan */ } }
  if (!out.length) {
    const direct = /https?:(?:\\?\/){2}[^\s"'\\]+?\.(?:m3u8|mp4)[^\s"'\\]*/g;
    const all = [...(text.match(direct) || []), ...(html.match(direct) || [])]
      .map((x) => x.replace(/\\\//g, '/').replace(/\\u0026/g, '&'));
    out = [...new Set(all)].map((url) => ({ url, quality: 0, cdn: null }));
  }
  if (!out.length) throw new DracinError('Link video nggak ketemu di halaman episode ini');
  return out;
}

async function resolveStreams(playPath, env) {
  const p = playPath.startsWith('/play/') ? playPath : '/play/' + playPath.replace(/^\/+/, '');
  const list = (await streamFromApi(p, env)) || (await streamFromHtml(p, env));
  const seen = new Set();
  return list.filter((s) => !seen.has(s.url) && seen.add(s.url)).sort((a, b) => b.quality - a.quality);
}

// ---------------------------------------------------------------- proxy util
function safeTarget(u) {
  let t;
  try { t = new URL(u); } catch { return null; }
  if (t.protocol !== 'https:') return null;
  const h = t.hostname.toLowerCase();
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || h.includes(':') || /^\d+(\.\d+){3}$/.test(h)) return null;
  return t;
}

const isDracinHost = (host) => /(^|\.)dracinema\.com$/i.test(host);

// ---------------------------------------------------------------- endpoints
async function api_catalog({ request, env }) {
  try {
    const genre = new URL(request.url).searchParams.get('genre');
    const path = genre ? `/genre/${encodeURIComponent(genre)}` : '/';
    const { body } = await getText(BASE + path, { env });
    const items = parseCards(body);
    if (!items.length) throw new DracinError('Daftar kosong: susunan halaman situs mungkin berubah');
    return json({ items, genres: parseGenres(body) }, 200, 300);
  } catch (e) { return fail(e); }
}

async function api_detail({ request, env }) {
  try {
    const sp = new URL(request.url).searchParams;
    let path = sp.get('path') || '';
    if (!path) throw new DracinError('Parameter path kosong', 400);
    if (!path.startsWith('/movie/')) path = '/movie/' + path.replace(/^\/+/, '');
    if (/[\s<>"]|\.\./.test(path)) throw new DracinError('Path tidak valid', 400);
    const { body } = await getText(BASE + path, { env });
    const fallback = { id: path.split('-').pop(), title: sp.get('title') || '', cover: sp.get('cover') || null, intro: '', url: path, epCount: 0 };
    return json(parseDetail(body, fallback), 200, 300);
  } catch (e) { return fail(e); }
}

const text = (s) => decodeEntities(String(s || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

async function api_search({ request, env }) {
  try {
    const q = (new URL(request.url).searchParams.get('q') || '').trim();
    if (!q) return json({ items: [] });
    const { body } = await getText(`${BASE}/api/search?keyword=${encodeURIComponent(q)}`, { api: true, env });
    let arr;
    try { arr = JSON.parse(body).data || []; } catch { throw new DracinError('Balasan pencarian bukan JSON'); }
    const items = arr.map((o) => {
      const id = o.originalBookId || o.id;
      const title = cleanTitle(text(o.bookName));
      if (!id || !title) return null;
      return { id: String(id), title, cover: abs(o.cover), intro: text(o.introduction), url: `/movie/${slugOf(title)}-${id}`, epCount: o.chapterCount || 0 };
    }).filter(Boolean);
    return json({ items }, 200, 60);
  } catch (e) { return fail(e); }
}

async function api_stream({ request, env }) {
  try {
    const path = new URL(request.url).searchParams.get('path') || '';
    if (!/^\/?(play\/)?[\w\-./]+$/.test(path) || path.includes('..')) throw new DracinError('Path episode tidak valid', 400);
    const list = await resolveStreams(path, env);
    const streams = list.map((s) => {
      const hls = /\.m3u8/i.test(s.url);
      const label = (s.quality > 0 ? `${s.quality}p` : 'Auto') + (s.cdn ? ` · ${s.cdn}` : '');
      return { src: `/api/hls?u=${encodeURIComponent(s.url)}`, quality: s.quality, cdn: s.cdn, hls, label };
    });
    return json({ streams });
  } catch (e) { return fail(e); }
}

// Proxy gambar sampul (CSP Discord memblokir gambar dari domain luar).

async function api_img({ request }) {
  const t = safeTarget(new URL(request.url).searchParams.get('u') || '');
  if (!t) return new Response('URL tidak valid', { status: 400 });
  let res;
  try { res = await fetch(t.href, { headers: { 'User-Agent': UA, Referer: BASE + '/', Accept: 'image/*,*/*;q=0.8' }, redirect: 'follow' }); }
  catch { return new Response('Gagal ambil gambar', { status: 502 }); }
  const ct = res.headers.get('content-type') || '';
  if (!res.ok || !ct.startsWith('image/')) return new Response('Bukan gambar', { status: 415 });
  return new Response(res.body, { headers: { 'content-type': ct, 'cache-control': 'public, max-age=86400' } });
}

// Proxy video (HLS/MP4) lewat domain sendiri: Discord Activity hanya boleh bicara ke domain yang dipetakan,
// dan proxy situs butuh header X-API-Key yang nggak bisa dikirim <video> langsung.

const proxied = (abs) => `/api/hls?u=${encodeURIComponent(abs)}`;

function rewritePlaylist(text, base) {
  return text.split(/\r?\n/).map((line) => {
    const l = line.trim();
    if (!l) return line;
    if (l.startsWith('#')) {
      return line.replace(/URI="([^"]+)"/g, (_, u) => {
        try { return `URI="${proxied(new URL(u, base).href)}"`; } catch { return `URI="${u}"`; }
      });
    }
    try { return proxied(new URL(l, base).href); } catch { return line; }
  }).join('\n');
}

async function api_hls({ request, env }) {
  const t = safeTarget(new URL(request.url).searchParams.get('u') || '');
  if (!t) return new Response('URL tidak valid', { status: 400 });

  const h = { 'User-Agent': UA, Referer: BASE + '/' };
  if (isDracinHost(t.hostname)) { h['X-API-Key'] = apiKey(env); h.Origin = BASE; }
  const range = request.headers.get('range'); if (range) h.Range = range;

  let res;
  try { res = await fetch(t.href, { headers: h, redirect: 'follow' }); }
  catch (e) { return new Response('Gagal ambil video: ' + e.message, { status: 502 }); }

  const ct = res.headers.get('content-type') || '';
  const looksPlaylist = /mpegurl/i.test(ct) || /\.m3u8(\?|$)/i.test(t.pathname + t.search);
  if (looksPlaylist) {
    const body = await res.text();
    if (body.trimStart().startsWith('#EXTM3U')) {
      return new Response(rewritePlaylist(body, res.url || t.href), {
        status: res.status, headers: { 'content-type': 'application/vnd.apple.mpegurl', 'cache-control': 'no-store' },
      });
    }
    return new Response(body, { status: res.status, headers: { 'content-type': ct || 'text/plain' } });
  }

  const out = new Headers({ 'cache-control': 'public, max-age=3600' });
  for (const k of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
    const v = res.headers.get(k); if (v) out.set(k, v);
  }
  return new Response(res.body, { status: res.status, headers: out });
}

// ---------------------------------------------------------------- router
async function api_debug({ env }) {
  const out = {};
  for (const [k, u] of [['apex', 'https://dracinema.com/'], ['www', 'https://www.dracinema.com/'], ['search_api', 'https://dracinema.com/api/search?keyword=cinta']]) {
    try {
      const r = await fetch(u, { headers: { 'User-Agent': UA, 'X-API-Key': apiKey(env), Referer: BASE + '/' }, redirect: 'follow' });
      const b = await r.text();
      out[k] = { status: r.status, server: r.headers.get('server'), cfMitigated: r.headers.get('cf-mitigated'), finalUrl: r.url, snippet: b.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160) };
    } catch (e) { out[k] = { error: String(e && e.message || e) }; }
  }
  return json(out);
}

const ROUTES = { debug: api_debug, catalog: api_catalog, detail: api_detail, search: api_search, stream: api_stream, img: api_img, hls: api_hls };

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    const m = /^\/api\/([a-z]+)\/?$/.exec(pathname);
    if (!m) return env.ASSETS.fetch(request);
    const handler = ROUTES[m[1]];
    if (!handler) return json({ error: 'Endpoint tidak ada' }, 404);
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method Not Allowed', { status: 405 });
    return handler({ request, env, ctx });
  },
};
