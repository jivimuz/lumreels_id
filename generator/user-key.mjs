// Kunci Anthropic yang dimasukkan pengguna di dalam aplikasi (layar "Periksa Mesin"), disimpan di luar repo: <LUMREELS_HOME|~/.lumreels>/credentials.json.
// Urutan prioritas (config.mjs diterapkan saat startup dan setiap kali menyimpan/menghapus):
//   1. Kunci yang dimasukkan di aplikasi (file ini)  2. Variabel lingkungan ANTHROPIC_API_KEY dari proses  3. ANTHROPIC_API_KEY di .env pada root repo
// JANGAN PERNAH mencatat (log) atau mengembalikan kunci dalam response: di luar hanya menampilkan 4 karakter terakhir (keyHint).
// File: POSIX chmod 600; Windows icacls menghapus hak waris, hanya memberikan akses ke pengguna saat ini (+ SYSTEM).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';

export const userHome = () => path.resolve(process.env.LUMREELS_HOME || path.join(os.homedir(), '.lumreels'));
export const credFile = () => path.join(userHome(), 'credentials.json');

/** Kunci tampak valid dari segi bentuk (tanpa panggilan jaringan): 20–300 karakter, tanpa spasi, tanpa karakter kontrol. */
export function keyShapeOk(k) {
  return typeof k === 'string' && /^[\x21-\x7e]{20,300}$/.test(k);
}
/** Hanya 4 karakter terakhir, agar pengguna tahu kunci mana yang sedang digunakan. Kunci pendek (< 16 karakter) tidak menampilkan karakter apa pun. */
export const keyHint = (k) => (!k ? null : String(k).length < 16 ? '••••' : '…' + String(k).slice(-4));
const fp = (k) => crypto.createHash('sha256').update(String(k)).digest('hex').slice(0, 16);

/**
 * ANTHROPIC_BASE_URL (jika ada) melalui aturan yang sama dengan base URL penyedia: https://, atau http:// khusus untuk localhost;
 * tanpa user:pass, tanpa ?query/#. Mengembalikan URL (tanpa "/" di akhir), default https://api.anthropic.com; aturan salah → null (tidak mengirim kunci).
 */
export function anthropicBaseURL() {
  const raw = String(process.env.ANTHROPIC_BASE_URL || '').trim();
  if (!raw) return 'https://api.anthropic.com';
  try {
    const u = new URL(raw);
    const local = ['localhost', '127.0.0.1', '[::1]', '::1'].includes(u.hostname);
    if (!(u.protocol === 'https:' || (u.protocol === 'http:' && local)) || u.username || u.password || u.search || u.hash) return null;
    return (u.origin + u.pathname).replace(/\/+$/, '');
  } catch { return null; }
}

// File rusak (bukan JSON): ganti nama menjadi credentials.json.corrupt-<timestamp> agar tidak menimpa dan menghilangkan kunci, serta ingat untuk melaporkannya ke UI.
let corrupt = null; // { file, at }
/** File kunci rusak yang telah dipindahkan (untuk dilaporkan Periksa Mesin), atau null. */
export const credCorruption = () => corrupt;
/**
 * Membaca credentials.json. Tidak ada file → {}. JSON rusak → pindahkan file ke .corrupt-<ts>, kembalikan {}.
 * Error baca lainnya (izin, penguncian file...): forWrite → lempar error (JANGAN menimpa), baca biasa → {}.
 */
function readCred({ forWrite = false } = {}) {
  const file = credFile();
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) {
    if (e.code === 'ENOENT') return {};
    if (forWrite) throw Object.assign(new Error('Tidak dapat membaca file kunci ~/.lumreels/credentials.json (' + e.code + '), penulisan dibatalkan agar tidak menimpa.'), { code: 'cred_unreadable' });
    return {};
  }
  try {
    const j = JSON.parse(text);
    if (j && typeof j === 'object' && !Array.isArray(j)) return j;
  } catch { /* rusak → pindahkan di bawah */ }
  const moved = `${file}.corrupt-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  try { fs.renameSync(file, moved); corrupt = { file: path.basename(moved), at: new Date().toISOString() }; } catch (e) {
    throw Object.assign(new Error('File kunci ~/.lumreels/credentials.json rusak dan tidak dapat dipindahkan, penulisan dibatalkan.'), { code: 'cred_corrupt' });
  }
  return {};
}

/** Perketat izin file agar hanya pemilik yang dapat membaca/menulis. Mengembalikan true jika berhasil. */
function restrict(file) {
  if (process.platform !== 'win32') { try { fs.chmodSync(file, 0o600); return true; } catch { return false; } }
  const user = process.env.USERDOMAIN && process.env.USERNAME ? `${process.env.USERDOMAIN}\\${process.env.USERNAME}` : process.env.USERNAME;
  if (!user) return false;
  const r = spawnSync('icacls', [file, '/inheritance:r', '/grant:r', `${user}:(R,W,D)`, '/grant:r', '*S-1-5-18:(F)'], { windowsHide: true, encoding: 'utf8', timeout: 10000 });
  return r.status === 0;
}

/** Apakah file kunci hanya dapat dibaca oleh pengguna: true | false | null (tidak ada file / tidak dapat diperiksa). */
export function credFileRestricted() {
  const file = credFile();
  if (!fs.existsSync(file)) return null;
  if (process.platform !== 'win32') { try { return (fs.statSync(file).mode & 0o077) === 0; } catch { return null; } }
  const r = spawnSync('icacls', [file], { windowsHide: true, encoding: 'utf8', timeout: 10000 });
  if (r.status !== 0) return null;
  const out = String(r.stdout || '');
  // masih ada hak waris (I) atau diberikan ke grup luas → belum diperketat
  if (/\(I\)/.test(out) || /Everyone|\\Users:|Authenticated Users|BUILTIN\\/i.test(out) || /\*S-1-1-0|\*S-1-5-11|\*S-1-5-32-545/.test(out)) return false;
  return true;
}

/**
 * Menimpa seluruh credentials.json secara atomik (file temp dengan izin diperketat → ganti nama). Mengembalikan true jika file akhir berhasil diperketat.
 * Jika izin file temp gagal diperketat → hapus file temp, lempar error dengan kode 'restrict' (mencegah penyimpanan kunci ke file yang dapat dibaca orang lain).
 */
function writeCred(data) {
  fs.mkdirSync(userHome(), { recursive: true });
  const file = credFile();
  if (!Object.keys(data).length) { fs.rmSync(file, { force: true }); return true; }
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  if (!restrict(tmp)) {
    fs.rmSync(tmp, { force: true });
    throw Object.assign(new Error('Gagal mengamankan izin file kunci (hanya akun Anda yang boleh membaca), sehingga penyimpanan dibatalkan. Gunakan variabel lingkungan sebagai alternatif.'), { code: 'restrict' });
  }
  fs.renameSync(tmp, file);
  return restrict(file);
}

// ---- penyedia AI pihak ketiga (generator/llm.mjs): pengaturan + satu kunci per penyedia, file yang sama, pengetatan izin yang sama ----
//   credentials.json: { llm: { active, providers: { <id>: {kind, baseURL, models, price, vision, maxTokens} } },
//                       llmKeys: { <id>: { key, origin, savedAt } } }
//   origin = scheme://host:port dari base URL saat menyimpan kunci: jika base URL diubah ke host lain, kunci lama TIDAK dikirim ke host baru.
/** Kunci penyedia valid secara format: 8–500 karakter tercetak, tanpa spasi. */
export const providerKeyShapeOk = (k) => typeof k === 'string' && /^[\x21-\x7e]{8,500}$/.test(k);
/** Pengaturan penyedia (tanpa kunci). */
export function readLlmSettings() {
  const l = readCred().llm;
  return l && typeof l === 'object' ? { active: typeof l.active === 'string' ? l.active : null, providers: l.providers && typeof l.providers === 'object' ? l.providers : {} } : { active: null, providers: {} };
}
/** Menyimpan pengaturan penyedia. Mengembalikan { restricted }. */
export function saveLlmSettings(settings) {
  const data = readCred({ forWrite: true });
  data.llm = { active: settings.active || null, providers: settings.providers || {} };
  return { restricted: writeCred(data) };
}
/** { key, origin } dari 1 penyedia, atau null. */
export function readProviderKey(id) {
  const all = readCred().llmKeys;
  const e = all && typeof all === 'object' && Object.hasOwn(all, id) ? all[id] : null; // 'constructor'/'__proto__' tidak lolos
  return e && providerKeyShapeOk(e.key) ? { key: e.key, origin: typeof e.origin === 'string' ? e.origin : null } : null;
}
/** Daftar id penyedia yang memiliki kunci + 4 karakter terakhir (tidak pernah mengembalikan kunci). */
export function providerKeyHints() {
  const out = {};
  for (const [id, e] of Object.entries(readCred().llmKeys || {})) if (e && providerKeyShapeOk(e.key)) out[id] = { hint: keyHint(e.key), origin: e.origin || null };
  return out;
}
export function saveProviderKey(id, key, origin) {
  const k = String(key || '').trim();
  if (!providerKeyShapeOk(k)) throw new Error('Format kunci tidak valid (8–500 karakter, tanpa spasi)');
  const data = readCred({ forWrite: true });
  data.llmKeys = { ...(data.llmKeys || {}), [id]: { key: k, origin, savedAt: new Date().toISOString() } };
  return { hint: keyHint(k), restricted: writeCred(data) };
}
export function removeProviderKey(id) {
  const data = readCred({ forWrite: true });
  if (!data.llmKeys || !Object.hasOwn(data.llmKeys, id)) return false;
  delete data.llmKeys[id];
  if (!Object.keys(data.llmKeys).length) delete data.llmKeys;
  writeCred(data);
  return true;
}

// ---- kunci klip stok gratis (b-roll: Pexels, Pixabay — edit/broll-stock.mjs): file sama, pengetatan izin sama ----
//   credentials.json: { brollKeys: { pexels: { key, origin: 'https://api.pexels.com', savedAt }, pixabay: {…} } }
//   origin diikat saat menyimpan: hanya kirim kunci ke origin tersebut (jika alamat API berubah, kunci lama tidak ikut).
export const BROLL_PROVIDERS = Object.freeze({ pexels: 'https://api.pexels.com', pixabay: 'https://pixabay.com' });
/** Kunci stok gratis valid secara format: 10–200 karakter alfanumerik/strip, tanpa spasi. */
export const brollKeyShapeOk = (k) => typeof k === 'string' && /^[A-Za-z0-9_-]{10,200}$/.test(k);
/** { key, origin } dari 1 sumber klip, hanya jika origin tersimpan cocok dengan origin resmi; jika tidak null. */
export function readBrollKey(provider) {
  if (!Object.hasOwn(BROLL_PROVIDERS, provider)) return null;
  const all = readCred().brollKeys;
  const e = all && typeof all === 'object' && Object.hasOwn(all, provider) ? all[provider] : null;
  if (!e || !brollKeyShapeOk(e.key) || e.origin !== BROLL_PROVIDERS[provider]) return null;
  return { key: e.key, origin: e.origin };
}
/** Sumber mana yang sudah punya kunci + 4 karakter terakhir (tidak pernah mengembalikan kunci). */
export function brollKeyHints() {
  const out = {};
  for (const p of Object.keys(BROLL_PROVIDERS)) { const k = readBrollKey(p); out[p] = k ? { saved: true, hint: keyHint(k.key) } : { saved: false, hint: null }; }
  return out;
}
export function saveBrollKey(provider, key) {
  if (!Object.hasOwn(BROLL_PROVIDERS, provider)) throw new Error('sumber klip tidak valid');
  const k = String(key || '').trim();
  if (!brollKeyShapeOk(k)) throw Object.assign(new Error('Format kunci tidak valid (10–200 karakter alfanumerik, tanpa spasi)'), { code: 'shape' });
  const data = readCred({ forWrite: true });
  data.brollKeys = { ...(data.brollKeys || {}), [provider]: { key: k, origin: BROLL_PROVIDERS[provider], savedAt: new Date().toISOString() } };
  return { hint: keyHint(k), restricted: writeCred(data) };
}
export function removeBrollKey(provider) {
  const data = readCred({ forWrite: true });
  if (!data.brollKeys || !Object.hasOwn(data.brollKeys, provider)) return false;
  delete data.brollKeys[provider];
  if (!Object.keys(data.brollKeys).length) delete data.brollKeys;
  writeCred(data);
  return true;
}

/** Kunci yang tersimpan di aplikasi, atau null. */
export function readUserKey() {
  const k = readCred().anthropicApiKey;
  return keyShapeOk(k) ? k : null;
}

/** Simpan kunci (timpa). Kembalikan { hint, restricted }. */
export function saveUserKey(key) {
  const k = String(key || '').trim();
  if (!keyShapeOk(k)) throw new Error('Format kunci tidak valid (20–300 karakter, tanpa spasi)');
  const data = { ...readCred({ forWrite: true }), anthropicApiKey: k, savedAt: new Date().toISOString() };
  const restricted = writeCred(data);
  return { hint: keyHint(k), restricted };
}

/** Hapus kunci tersimpan di aplikasi (pertahankan entri lain di credentials.json; tulis atomik). */
export function removeUserKey() {
  const data = readCred({ forWrite: true });
  if (!('anthropicApiKey' in data)) return false;
  delete data.anthropicApiKey; delete data.savedAt;
  writeCred(data);
  return true;
}

// ---- uji kunci dengan API termurah: GET /v1/models?limit=1 (tanpa memakan token) ----
const cache = new Map(); // fingerprint → { at, result }
const CACHE_MS = 10 * 60 * 1000;

/**
 * Uji kunci dengan Anthropic. Mengembalikan { valid: true|false|null, status, code, checkedAt }
 *   valid null = tidak dapat disimpulkan (tanpa jaringan, galat server, kelebihan beban).
 *   code: ok | invalid (401) | forbidden (403) | rate_limited (429) | network | server | unknown
 * Tidak melempar galat, tidak memasukkan kunci ke hasil.
 */
export async function checkKey(key, { fresh = false, timeoutMs = 10000 } = {}) {
  if (!key) return { valid: false, status: null, code: 'missing', checkedAt: new Date().toISOString() };
  const f = fp(key);
  const hit = cache.get(f);
  if (!fresh && hit && Date.now() - hit.at < CACHE_MS) return hit.result;
  const base = anthropicBaseURL();
  if (!base) return { valid: null, status: null, code: 'bad_url', checkedAt: new Date().toISOString() }; // ANTHROPIC_BASE_URL tidak valid: jangan kirim kunci
  let result;
  try {
    const r = await fetch(`${base}/v1/models?limit=1`, {
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      signal: AbortSignal.timeout(timeoutMs), redirect: 'manual', // jangan ikuti redirect: kunci tidak dikirim ke host lain
    });
    const s = r.status;
    const code = s === 200 ? 'ok' : s === 401 ? 'invalid' : s === 403 ? 'forbidden' : s === 429 ? 'rate_limited' : s >= 500 ? 'server' : 'unknown';
    // 429: kunci benar tetapi kena batas laju → tetap dianggap valid
    result = { valid: s === 200 || s === 429 ? true : s === 401 || s === 403 ? false : null, status: s, code, checkedAt: new Date().toISOString() };
    try { await r.body?.cancel(); } catch { /* abaikan */ }
  } catch {
    result = { valid: null, status: null, code: 'network', checkedAt: new Date().toISOString() };
  }
  if (result.valid !== null) cache.set(f, { at: Date.now(), result });
  return result;
}
/** Hasil uji terakhir dari 1 kunci (tanpa panggilan jaringan), atau null. */
export function cachedCheck(key) {
  const hit = key && cache.get(fp(key));
  return hit && Date.now() - hit.at < CACHE_MS ? hit.result : null;
}
/** Catat kunci yang baru ditolak API 401/403 saat render (agar Pemeriksaan mesin melaporkannya tanpa panggil ulang). */
export function markKeyRejected(key, status) {
  if (key) cache.set(fp(key), { at: Date.now(), result: { valid: false, status, code: status === 403 ? 'forbidden' : 'invalid', checkedAt: new Date().toISOString() } });
}
