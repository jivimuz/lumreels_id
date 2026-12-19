// Cảnh miễn phí cho b-roll: Pexels Videos + Pixabay Videos (khoá của pengguna, generator/user-key.mjs).
// Tài liệu (baca 12/2026):
//   Pexels  GET https://api.pexels.com/v1/videos/search?query=&orientation=portrait|landscape|square&size=&locale=vi-VN&per_page≤80
//           header "Authorization: <khoá>"; 200 lượt/giờ, 20.000/tháng; tulis "Video từ Pexels" + tên penulis, link trang.
//   Pixabay GET https://pixabay.com/api/videos/?key=&q=(≤100 karakter)&lang=vi&per_page=3–200&safesearch=true
//           100 lượt/60 s; PHẢI cache hasil 24 giờ; không hotlink lâu panjang (unduh máy); tampilkan nguồn khi tampilkan hasil.
// An toàn tải file: chỉ https, chỉ host CDN chính thức (danh sách dưới), mỗi lần chuyển hướng periksa lại host, blokir IP nội bộ
// ngay lúc phân giải DNS (lookup riêng cho socket), batas ukuran + thời gian; tên file tự sinh, periksa ffprobe.
// Khoá: chỉ kirim tới benar origin đã gắn lúc simpan; không tulis ra log/galat/variabel lingkungan proses con.
// Giả lập (không mạng/khoá): LUMREELS_BROLL_FIXTURE=1 → hasil mẫu từ clip ffmpeg tự buat trong <kho>/.cache/fixture/.
import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import dns from 'node:dns';
import net from 'node:net';
import crypto from 'node:crypto';
import { run } from '../engine/lib.mjs';
import { readBrollKey, BROLL_PROVIDERS } from '../generator/user-key.mjs';
import { cacheDir, probeMedia, makeThumb, STOCK_NAME_RE } from './broll.mjs';

export const PROVIDERS = ['pexels', 'pixabay'];
export const MEDIA_HOSTS = new Set(['videos.pexels.com', 'images.pexels.com', 'cdn.pixabay.com']);
export const MAX_VIDEO_BYTES = 150 * 1024 ** 2;
export const MAX_THUMB_BYTES = 3 * 1024 ** 2;
const SEARCH_TTL = 24 * 3600e3; // Pixabay permintaan cache 24 giờ (pakai chung cho cả 2)
const LICENSE = { pexels: 'Pexels License (pakai miễn phí, không wajib tulis nguồn)', pixabay: 'Pixabay Content License (pakai miễn phí)' };
const httpErr = (code, msg) => Object.assign(new Error(msg), { code });
export const fixtureOn = () => process.env.LUMREELS_BROLL_FIXTURE === '1';
const readJson = (f, d = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };

/** Nguồn nào pakai được (có khoá, hoặc đang giả lập). */
export function providersReady() { return PROVIDERS.filter((p) => fixtureOn() || !!readBrollKey(p)); }

// ---- periksa địa chỉ ----------------------------------------------------------------------------------------------------
/** IP thuộc mạng nội bộ / loopback / link-local / đa hướng / dành riêng? (cả IPv4 ánh xạ trong IPv6) */
export function isPrivateIp(ip) {
  let s = String(ip || '').toLowerCase();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(s); if (mapped) s = mapped[1];
  if (net.isIPv4(s)) {
    const [a, b] = s.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19));
  }
  if (net.isIPv6(s)) {
    // ::a.b.c.d (IPv4-compatible, lama) và dạng hex ::7f00:1 → mạng nào lamang blokir; 2002::/16 = 6to4 (gói IPv4 di dalam); fec0::/10 site-local
    return s === '::' || s === '::1' || /^::(\d+\.\d+\.\d+\.\d+|[0-9a-f]{1,4}:[0-9a-f]{1,4})$/.test(s) || /^f[cd]/.test(s) || /^fe[89ab]/.test(s) || /^fe[c-f]/.test(s)
      || /^ff/.test(s) || /^::ffff:/.test(s) || /^64:ff9b:/.test(s) || /^2002:/.test(s);
  }
  return true; // không phải IP: coi như không aman
}
/** URL tải cảnh hợp lệ: https, cổng default, không user:pass, host trong danh sách CDN. Trả URL | throw 400. */
export function checkMediaUrl(u, hosts = MEDIA_HOSTS) {
  let x; try { x = new URL(String(u)); } catch { throw httpErr(400, 'địa chỉ cảnh tidak valid'); }
  if (x.protocol !== 'https:' || x.username || x.password || (x.port && x.port !== '443')) throw httpErr(400, 'địa chỉ cảnh phải là https của Pexels/Pixabay');
  if (!hosts.has(x.hostname.toLowerCase())) throw httpErr(400, `không tải từ server lạ (${x.hostname})`);
  return x;
}
/** Bước chuyển hướng: kembalikan URL kế tiếp (đã periksa lại host) hoặc throw. hops: số lần đã chuyển. */
export function nextHop(cur, status, location, hops, max = 3, hosts = MEDIA_HOSTS) {
  if (![301, 302, 303, 307, 308].includes(status)) return null;
  if (hops >= max) throw httpErr(502, 'chuyển hướng quá nhiều lần');
  if (!location) throw httpErr(502, 'chuyển hướng tidak ada địa chỉ');
  return checkMediaUrl(new URL(location, cur).href, hosts);
}
/** dns.lookup chỉ kembalikan địa chỉ publik (blokir host CDN bị trỏ về mạng nội bộ). */
function safeLookup(host, opts, cb) {
  dns.lookup(host, { ...opts, all: true }, (err, addrs) => {
    if (err) return cb(err);
    const ok = (addrs || []).filter((a) => !isPrivateIp(a.address));
    if (!ok.length || ok.length !== addrs.length) return cb(httpErr(400, `server ${host} trỏ về địa chỉ nội bộ, blokir`));
    if (opts && opts.all) return cb(null, ok);
    return cb(null, ok[0].address, ok[0].family);
  });
}

/**
 * Tải 1 file từ CDN về out (tulis tạm .part rồi đổi tên). Kiểm host mỗi langkah, IP lúc kết hubungkan, ukuran, thời gian.
 * request: hàm thay https.get (cho periksa thử). Trả {bytes, type}.
 */
export async function safeDownload(url, out, { maxBytes = MAX_VIDEO_BYTES, timeoutMs = 90e3, accept = /^(video|image)\//, request = https.get, hosts = MEDIA_HOSTS } = {}) {
  let cur = checkMediaUrl(url, hosts);
  const deadline = Date.now() + timeoutMs;
  for (let hops = 0; ; hops++) {
    const r = await new Promise((resolve, reject) => {
      const left = deadline - Date.now();
      if (left <= 0) return reject(httpErr(504, 'tải cảnh waktu habis'));
      const req = request(cur, { lookup: safeLookup, timeout: Math.min(left, 30e3), headers: { 'User-Agent': 'LumReels/1 (b-roll)', Accept: '*/*' } }, (res) => resolve({ res, req }));
      req.on('timeout', () => req.destroy(httpErr(504, 'tải cảnh waktu habis')));
      req.on('error', reject);
    });
    const { res } = r;
    const nxt = nextHop(cur, res.statusCode, res.headers.location, hops, 3, hosts);
    if (nxt) { res.resume(); cur = nxt; continue; }
    if (res.statusCode !== 200) { res.resume(); throw httpErr(502, `server cảnh kembalikan galat ${res.statusCode}`); }
    const type = String(res.headers['content-type'] || '');
    if (!accept.test(type)) { res.resume(); throw httpErr(502, `file unduh không phải video/ảnh (${type.slice(0, 40) || '?'})`); }
    const len = Number(res.headers['content-length']);
    if (Number.isFinite(len) && len > maxBytes) { res.resume(); throw httpErr(413, `cảnh terlalu besar (${Math.round(len / 1e6)} MB, maksimal ${Math.round(maxBytes / 1e6)} MB)`); }
    const tmp = out + '.part';
    let bytes = 0;
    await new Promise((resolve, reject) => {
      const ws = fs.createWriteStream(tmp);
      const timer = setTimeout(() => { res.destroy(httpErr(504, 'tải cảnh waktu habis')); }, Math.max(1000, deadline - Date.now()));
      const fail = (e) => { clearTimeout(timer); ws.destroy(); fs.rmSync(tmp, { force: true }); reject(e); };
      res.on('data', (c) => { bytes += c.length; if (bytes > maxBytes) res.destroy(httpErr(413, `cảnh terlalu besar (maksimal ${Math.round(maxBytes / 1e6)} MB)`)); });
      res.on('error', fail); ws.on('error', fail);
      res.on('aborted', () => fail(httpErr(502, 'tải cảnh bị ngắt')));
      ws.on('finish', () => { clearTimeout(timer); resolve(); });
      res.pipe(ws);
    });
    fs.renameSync(tmp, out);
    return { bytes, type };
  }
}

// ---- panggil API cari (khoá chỉ nằm ở header/tham số của benar origin) ----------------------------------------------------
async function apiGet(provider, url, headers) {
  if (new URL(url).origin !== BROLL_PROVIDERS[provider]) throw new Error('origin API salah');
  let r;
  try { r = await fetch(url, { headers, redirect: 'manual', signal: AbortSignal.timeout(15e3) }); } catch { throw httpErr(503, `không kết hubungkan được ${provider === 'pexels' ? 'Pexels' : 'Pixabay'} (pemeriksaan mạng)`); }
  if (r.status === 401 || r.status === 403) throw httpErr(401, `khoá ${provider === 'pexels' ? 'Pexels' : 'Pixabay'} ditolak: pemeriksaan lại khoá trong "Cảnh miễn phí"`);
  if (r.status === 429) throw httpErr(429, `${provider === 'pexels' ? 'Pexels' : 'Pixabay'} đang batas lượt cari, coba lagi sau ít menit`);
  if (!r.ok) throw httpErr(502, `${provider === 'pexels' ? 'Pexels' : 'Pixabay'} kembalikan galat ${r.status}`);
  return r.json();
}
const pickFiles = (files) => files.filter((f) => f && f.link && f.width > 0 && f.height > 0);
function normPexels(v) {
  const files = pickFiles((v.video_files || []).map((f) => ({ w: f.width, h: f.height, link: f.link, type: f.file_type })))
    .filter((f) => /mp4/.test(f.type || 'video/mp4'));
  return { provider: 'pexels', id: String(v.id), w: v.width, h: v.height, duration: v.duration, page: v.url, author: v.user?.name || '', authorUrl: v.user?.url || '', thumbRemote: v.image || v.video_pictures?.[0]?.picture || null, files };
}
function normPixabay(h) {
  const files = pickFiles(['large', 'medium', 'small', 'tiny'].map((k) => h.videos?.[k]).filter(Boolean).map((f) => ({ w: f.width, h: f.height, link: f.url, type: 'video/mp4' })));
  const th = ['medium', 'small', 'large', 'tiny'].map((k) => h.videos?.[k]?.thumbnail).find(Boolean) || null;
  return { provider: 'pixabay', id: String(h.id), w: files[0]?.w || 0, h: files[0]?.h || 0, duration: h.duration, page: h.pageURL, author: h.user || '', authorUrl: h.user && h.user_id ? `https://pixabay.com/users/${encodeURIComponent(h.user)}-${h.user_id}/` : '', thumbRemote: th, files };
}

const searchDir = () => path.join(cacheDir(), 'search');
const itemsFile = () => path.join(cacheDir(), 'items.json');
/** Ghi nhớ hasil theo provider:id (để client chỉ kirim id, không kirim URL). Giữ maksimal 3000 mục terbaru. */
function remember(list) {
  const all = readJson(itemsFile(), {}) || {};
  for (const it of list) all[`${it.provider}:${it.id}`] = { ...it, at: Date.now() };
  const keys = Object.keys(all);
  if (keys.length > 3000) for (const k of keys.sort((a, b) => all[a].at - all[b].at).slice(0, keys.length - 3000)) delete all[k];
  fs.mkdirSync(cacheDir(), { recursive: true });
  const tmp = `${itemsFile()}.${process.pid}-${crypto.randomBytes(4).toString('hex')}.tmp`; fs.writeFileSync(tmp, JSON.stringify(all)); fs.renameSync(tmp, itemsFile());
}
export function knownItem(provider, id) {
  if (!PROVIDERS.includes(provider) || !/^\d{1,14}$/.test(String(id))) return null;
  return (readJson(itemsFile(), {}) || {})[`${provider}:${id}`] || null;
}
/** Hình hợp khung: dọc cho 9:16/3:4, ngang cho 16:9/4:3. */
const orientOk = (it, o) => (o === 'portrait' ? it.h > it.w : o === 'landscape' ? it.w > it.h : true);

/**
 * Tìm cảnh: query (≤ 100 karakter), orientation, locale. Trả [{provider, id, w, h, duration, page, author, authorUrl, thumb}]
 * (thumb là path cục bộ /api/broll/thumb/…). Cache 24 giờ trên đĩa.
 */
export async function searchStock(query, { orientation = 'portrait', providers = providersReady(), perProvider = 6, lang = 'vi' } = {}) {
  const q = String(query || '').replace(/\s+/g, ' ').trim().slice(0, 100);
  if (!q) throw httpErr(400, 'cần kata kunci để cari cảnh');
  const out = [];
  const errors = [];
  for (const p of providers) {
    try {
      const key = crypto.createHash('sha1').update(JSON.stringify([p, q.toLowerCase(), orientation, lang, fixtureOn()])).digest('hex');
      const f = path.join(searchDir(), `${key}.json`);
      let list = null;
      const c = readJson(f);
      if (c && Date.now() - c.at < SEARCH_TTL) list = c.list;
      if (!list) {
        list = fixtureOn() ? await fixtureSearch(p, q, orientation) : await liveSearch(p, q, orientation, lang, perProvider);
        fs.mkdirSync(searchDir(), { recursive: true });
        const tmp = `${f}.${crypto.randomBytes(4).toString('hex')}.tmp`; fs.writeFileSync(tmp, JSON.stringify({ at: Date.now(), list })); fs.renameSync(tmp, f);
      }
      remember(list);
      out.push(...list.filter((it) => it.files.length).sort((a, b) => Number(orientOk(b, orientation)) - Number(orientOk(a, orientation))).slice(0, perProvider));
    } catch (e) { errors.push(e); }
  }
  if (!out.length && errors.length) throw errors[0];
  return out.map(publicItem);
}
async function liveSearch(p, q, orientation, lang, n) {
  if (p === 'pexels') {
    const k = readBrollKey('pexels'); if (!k) throw httpErr(401, 'belum ada khoá Pexels');
    const u = new URL('/v1/videos/search', k.origin);
    u.search = new URLSearchParams({ query: q, orientation, size: 'medium', per_page: String(Math.max(n * 2, 8)), locale: lang === 'vi' ? 'vi-VN' : 'en-US' }).toString();
    const j = await apiGet('pexels', u.href, { Authorization: k.key });
    return (j.videos || []).map(normPexels);
  }
  const k = readBrollKey('pixabay'); if (!k) throw httpErr(401, 'belum ada khoá Pixabay');
  const u = new URL('/api/videos/', k.origin);
  u.search = new URLSearchParams({ key: k.key, q, lang: lang === 'vi' ? 'vi' : 'en', safesearch: 'true', per_page: String(Math.max(n * 2, 8)), video_type: 'film' }).toString();
  const j = await apiGet('pixabay', u.href, {});
  return (j.hits || []).map(normPixabay);
}
export const publicItem = (it) => ({
  provider: it.provider, id: it.id, w: it.w, h: it.h, duration: it.duration, page: safeLink(it.page), author: String(it.author || '').slice(0, 80), authorUrl: safeLink(it.authorUrl),
  thumb: `/api/broll/thumb/${it.provider}/${it.id}.jpg`, providerName: it.provider === 'pexels' ? 'Pexels' : 'Pixabay',
});
const safeLink = (u) => { try { const x = new URL(String(u)); return x.protocol === 'https:' && /(^|\.)(pexels|pixabay)\.com$/.test(x.hostname) ? x.href : null; } catch { return null; } };

/** File tốt nhất của 1 hasil: benar hướng khung, 720p–1080p (cạnh pendek), không thì terbaru. */
export function bestFile(it, orientation = 'portrait') {
  const score = (f) => {
    const short = Math.min(f.w, f.h);
    const inRange = short >= 700 && short <= 1100 ? 0 : short < 700 ? (700 - short) / 100 : (short - 1100) / 300;
    return (orientOk(f, orientation) ? 0 : 5) + inRange;
  };
  return [...it.files].sort((a, b) => score(a) - score(b))[0] || null;
}

/** Một việc cho mỗi khoá bersamaan (nhiều permintaan cùng ảnh/clip mẫu → tunggu chung, không tulis chồng file tạm). */
const inflight = new Map();
function once(key, fn) {
  if (inflight.has(key)) return inflight.get(key);
  const p = (async () => fn())().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

/** Ảnh pratinjau (unduh cache, phục vụ từ máy — không hotlink). Trả path file. */
export function thumbFile(provider, id) { return once(`thumb:${provider}:${id}`, () => thumbFileIn(provider, id)); }
async function thumbFileIn(provider, id) {
  const it = knownItem(provider, id);
  if (!it) throw httpErr(404, 'tidak ada hasil này (cari lại)');
  const f = path.join(cacheDir(), 'thumbs', `${provider}-${id}.jpg`);
  if (fs.existsSync(f)) return f;
  fs.mkdirSync(path.dirname(f), { recursive: true });
  if (it.fixture) { await makeThumb(it.fixture, f, 1); return f; }
  if (!it.thumbRemote) throw httpErr(404, 'hasil tidak ada ảnh pratinjau');
  await safeDownload(it.thumbRemote, f, { maxBytes: MAX_THUMB_BYTES, accept: /^image\//, timeoutMs: 20e3 });
  return f;
}

/**
 * Tải 1 hasil về edits/<id>/broll/<provider>-<id>-<6 hex>.mp4 + .json (nguồn, penulis, link, lisensi) + .jpg.
 * Kiểm ffprobe (có hình, đủ panjang). Trả {file, name, source, credit, duration}.
 */
export async function fetchStock(editDir, provider, id, { orientation = 'portrait', query = '' } = {}) {
  const it = knownItem(provider, id);
  if (!it) throw httpErr(404, 'tidak ada hasil này (cari lại cảnh rồi klik Dùng)');
  const dir = path.join(editDir, 'broll'); fs.mkdirSync(dir, { recursive: true });
  // đã tải cảnh này cho bản edit này → pakai lại
  // (lewati đoạn đã cắt cho "AI pilih đoạn": .json có "cut")
  const had = fs.readdirSync(dir).find((f) => f.startsWith(`${provider}-${it.id}-`) && STOCK_NAME_RE.test(f) && !readJson(path.join(dir, f.replace(/\.mp4$/, '.json')), {})?.cut);
  if (had) {
    const file = path.join(dir, had); const j = readJson(file.replace(/\.mp4$/, '.json'), {});
    return { file, name: had, source: provider, credit: creditFrom(it), duration: j.duration ?? null };
  }
  const name = `${provider}-${it.id}-${crypto.randomBytes(3).toString('hex')}.mp4`;
  if (!STOCK_NAME_RE.test(name)) throw httpErr(400, 'tên cảnh tidak valid');
  const file = path.join(dir, name);
  try {
    if (it.fixture) fs.copyFileSync(it.fixture, file);
    else {
      const best = bestFile(it, orientation);
      if (!best) throw httpErr(404, 'hasil tidak ada file video pakai được');
      await safeDownload(best.link, file, { maxBytes: MAX_VIDEO_BYTES, accept: /^(video\/|application\/octet-stream)/ });
    }
    const info = await probeMedia(file);
    if (info.kind !== 'video') throw httpErr(422, 'file unduh không phải video');
    try { await makeThumb(file, file.replace(/\.mp4$/, '.jpg'), info.duration); } catch { /* tidak ada ảnh nhỏ */ }
    const credit = creditFrom(it);
    fs.writeFileSync(file.replace(/\.mp4$/, '.json'), JSON.stringify({
      source: provider, id: it.id, author: credit.author, authorUrl: credit.authorUrl, pageUrl: credit.page, license: credit.license,
      query: String(query).slice(0, 100), width: info.width, height: info.height, duration: info.duration, downloadedAt: new Date().toISOString(), fixture: !!it.fixture,
    }, null, 1));
    return { file, name, source: provider, credit, duration: info.duration };
  } catch (e) {
    for (const x of [file, file + '.part', file.replace(/\.mp4$/, '.jpg')]) fs.rmSync(x, { force: true });
    throw e;
  }
}
const creditFrom = (it) => ({ id: it.id, author: String(it.author || '').slice(0, 120), authorUrl: safeLink(it.authorUrl), page: safeLink(it.page), license: LICENSE[it.provider] });

/** Cho lúc dựng ("Cảnh của tôi + cảnh miễn phí"): cari rồi tải hasil tốt nhất. */
export function stockPicker() {
  return {
    available: () => providersReady().length > 0,
    async pick(query, { orientation, dir, minDur = 0 }) {
      const res = await searchStock(query, { orientation, perProvider: 4 });
      const it = res.find((x) => (x.duration || 0) >= minDur * 0.75) || res[0];
      if (!it) return null;
      const got = await fetchStock(dir, it.provider, it.id, { orientation, query });
      return { file: got.file, source: got.source, credit: got.credit };
    },
  };
}

// ---- giả lập --------------------------------------------------------------------------------------------------------
const FIX_SRC = ['testsrc2', 'smptehdbars', 'mandelbrot', 'rgbtestsrc', 'cellauto', 'life'];
/** 6 clip mẫu dọc/ngang 4 s buat bằng ffmpeg lavfi (buat 1 lần). */
function fixtureClip(k, orientation) { return once(`fix:${k}:${orientation}`, () => fixtureClipIn(k, orientation)); }
async function fixtureClipIn(k, orientation) {
  const [w, h] = orientation === 'landscape' ? [1280, 720] : [720, 1280];
  const f = path.join(cacheDir(), 'fixture', `${FIX_SRC[k]}-${w}x${h}.mp4`);
  if (fs.existsSync(f)) return f;
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const src = FIX_SRC[k] === 'cellauto' ? `cellauto=s=${w}x${h}:rule=110` : FIX_SRC[k] === 'life' ? `life=s=${w}x${h}:mold=10:ratio=0.3` : `${FIX_SRC[k]}=s=${w}x${h}`;
  const r = await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `${src}:r=30`, '-t', '4', '-vf', 'format=yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '28', f.replace(/\.mp4$/, '.part.mp4')], { timeoutMs: 60e3 });
  if (r.code !== 0) throw new Error('không buat được clip mẫu: ' + r.out.trim().split(/\r?\n/).pop());
  fs.renameSync(f.replace(/\.mp4$/, '.part.mp4'), f);
  return f;
}
async function fixtureSearch(p, q, orientation) {
  const h = parseInt(crypto.createHash('md5').update(p + q).digest('hex').slice(0, 6), 16);
  const out = [];
  for (let n = 0; n < 4; n++) {
    const k = (h + n + (p === 'pixabay' ? 3 : 0)) % FIX_SRC.length;
    const file = await fixtureClip(k, orientation);
    const [w, hh] = orientation === 'landscape' ? [1280, 720] : [720, 1280];
    out.push({ provider: p, id: String(900000 + ((h + n * 7919) % 99999)), w, h: hh, duration: 4, page: p === 'pexels' ? 'https://www.pexels.com/' : 'https://pixabay.com/',
      author: `Mẫu giả lập ${n + 1}`, authorUrl: null, thumbRemote: null, files: [{ w, h: hh, link: 'https://' + (p === 'pexels' ? 'videos.pexels.com' : 'cdn.pixabay.com') + '/fixture.mp4', type: 'video/mp4' }], fixture: file });
  }
  return out;
}
