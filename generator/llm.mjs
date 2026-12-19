// Penyedia AI untuk mode "api" (pembuatan adegan, tinjauan, tulis ulang naskah, narasi, draf guidance).
// 3 jenis:
//   anthropic             — default: @anthropic-ai/sdk + ANTHROPIC_API_KEY (kunci di aplikasi > env > .env, lihat config.mjs).
//   anthropic-compatible  — @anthropic-ai/sdk dengan baseURL kustom (SDK mengirim kunci di Authorization: Bearer).
//   openai-compatible     — POST <baseURL>/chat/completions memakai node:http(s) (tanpa dependensi tambahan, tanpa stream,
//                            bebas headersTimeout 300 dtk dari fetch). Konversi pesan teks+gambar ke format OpenAI dan
//                            kembalikan format standar: { content:[{type:'text',text}], usage:{input_tokens,output_tokens}, stop_reason }.
// Pengaturan: layar "Pemeriksaan mesin" (~/.lumreels/credentials.json, lihat user-key.mjs) menimpa variabel env LLM_* (.env.example).
// Keamanan:
//   - base URL hanya http(s), http hanya untuk localhost/127.0.0.1/[::1]; jangan ikuti redirect 3xx (kunci tidak dikirim ke host lain);
//   - tiap penyedia 1 kunci, diikat ke origin saat disimpan (kunci aplikasi) atau origin LLM_BASE_URL/preset (kunci .env):
//     jika base URL berbeda origin, JANGAN kirim kunci;
//   - kunci tidak pernah masuk log / respons / pesan galat; ANTHROPIC_CUSTOM_HEADERS / ANTHROPIC_AUTH_TOKEN tidak dikirim ke host kustom.
import http from 'node:http';
import https from 'node:https';
import crypto from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';
import { config, costOf } from './config.mjs';
import {
  readLlmSettings, saveLlmSettings, readProviderKey, providerKeyHints, saveProviderKey, removeProviderKey,
  providerKeyShapeOk, keyHint, markKeyRejected, cachedCheck, anthropicBaseURL, credCorruption,
} from './user-key.mjs';

// Kunci LLM_API_KEY (env/.env): simpan di memori lalu hapus dari process.env agar tidak bocor ke proses anak (Claude Code, python…).
const ENV_KEY = String(process.env.LLM_API_KEY || '').trim();
delete process.env.LLM_API_KEY;

export const KINDS = ['anthropic', 'anthropic-compatible', 'openai-compatible'];

// Preset siap pakai (base URL, model, harga dapat diubah pengguna). URL dari dokumentasi resmi (2026-12).
// maxTokens = batas token keluaran default per panggilan (pembuatan adegan meminta 64000; banyak server OpenAI-compatible menolaknya).
// Jika server tetap menolak karena melewati batas, llm.mjs otomatis menurunkan dan mencoba ulang.
export const PRESETS = {
  anthropic: { label: 'Anthropic', kind: 'anthropic', baseURL: 'https://api.anthropic.com', docs: 'https://console.anthropic.com/settings/keys' },
  // https://openrouter.ai/docs/quickstart + /docs/api/reference/overview: baseURL https://openrouter.ai/api/v1, POST /api/v1/chat/completions
  openrouter: { label: 'OpenRouter', kind: 'openai-compatible', baseURL: 'https://openrouter.ai/api/v1', vision: true, maxTokens: 32000, docs: 'https://openrouter.ai/keys' },
  // https://api-docs.deepseek.com/: base_url https://api.deepseek.com (OpenAI). Model saat ini: deepseek-v4-pro, deepseek-flash (tanpa gambar).
  deepseek: { label: 'DeepSeek', kind: 'openai-compatible', baseURL: 'https://api.deepseek.com', vision: false, maxTokens: 8192, modelHint: 'deepseek-v4-pro', docs: 'https://platform.deepseek.com/api_keys' },
  // https://ai.google.dev/gemini-api/docs/openai (→ aistudio.google.com/docs/openai): base_url https://generativelanguage.googleapis.com/v1beta/openai/
  gemini: { label: 'Gemini', kind: 'openai-compatible', baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai', vision: true, maxTokens: 32000, modelHint: 'gemini-3.8-flash', docs: 'https://aistudio.google.com/apikey' },
  // https://docs.ollama.com/api/openai-compatibility: base_url http://localhost:11434/v1/ (mesin lokal mengabaikan kunci)
  ollama: { label: 'Ollama', kind: 'openai-compatible', baseURL: 'http://localhost:11434/v1', vision: false, maxTokens: 16384, local: true, docs: 'https://docs.ollama.com/api/openai-compatibility' },
  // https://lmstudio.ai/docs/developer/openai-compat: base_url http://localhost:1234/v1
  lmstudio: { label: 'LM Studio', kind: 'openai-compatible', baseURL: 'http://localhost:1234/v1', vision: false, maxTokens: 16384, local: true, docs: 'https://lmstudio.ai/docs/developer/openai-compat' },
  custom: { label: 'Custom', kind: 'openai-compatible', baseURL: '', vision: true, maxTokens: 32000 },
};
export const PROVIDER_IDS = Object.keys(PRESETS);
/** Id penyedia valid (hanya kunci milik PRESETS). */
export const isProvider = (id) => typeof id === 'string' && Object.hasOwn(PRESETS, id);

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const MODEL_RE = /^[\w.:/@~+-]{1,200}$/;
const MAX_BODY = 32 * 1024 * 1024; // batas ukuran respons (termasuk cabang stream SDK)
const OTHER_TIMEOUT_MS = 20 * 60 * 1000; // penyedia lain: 20 menit (non-stream); Anthropic tetap default SDK (600 dtk)
const fp = (k) => crypto.createHash('sha256').update(String(k)).digest('hex').slice(0, 16);
const int0 = (n) => Math.max(0, Math.trunc(Number(n) || 0));

export class LLMError extends Error {
  constructor(message, { status = null, code = 'unknown', provider = null, detail = null } = {}) {
    super(message);
    this.name = 'LLMError';
    this.status = status;
    this.code = code;
    this.provider = provider;
    this.detail = detail; // pesan dari server (kunci sudah disaring)
  }
}

/** Validasi + normalisasi base URL. Kembalikan { url, origin, local } atau lempar LLMError kode 'bad_url'. */
export function validateBaseURL(raw) {
  const s = String(raw || '').trim();
  let u;
  try { u = new URL(s); } catch { throw new LLMError('Base URL tidak valid: harus berformat https://domain/path.', { code: 'bad_url' }); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new LLMError('Base URL hanya menerima http:// atau https://.', { code: 'bad_url' });
  const local = LOCAL_HOSTS.has(u.hostname);
  if (u.protocol === 'http:' && !local) throw new LLMError('http:// hanya untuk mesin lokal (localhost / 127.0.0.1). Server eksternal wajib https://.', { code: 'bad_url' });
  if (u.username || u.password) throw new LLMError('Base URL tidak boleh memuat username/password. Tempel kunci di kolom Kunci API.', { code: 'bad_url' });
  if (u.search || u.hash) throw new LLMError('Base URL tidak boleh memuat ?… atau #… (masukkan kunci di kolom Kunci API, bukan di URL).', { code: 'bad_url' });
  const url = (u.origin + u.pathname).replace(/\/+$/, '');
  return { url, origin: u.origin, local, host: u.host };
}
const originOf = (url) => { try { return validateBaseURL(url).origin; } catch { return null; } };
/** Alamat IP jaringan internal / link-local. */
export function isPrivateHost(hostname) {
  const h = String(hostname || '').replace(/^\[|\]$/g, '').toLowerCase();
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || a === 0;
  }
  return /^(fc|fd)[0-9a-f]{2}:/.test(h) || /^fe[89ab][0-9a-f]:/.test(h);
}

// ---------- baca pengaturan ----------
function envProviderId() {
  const e = String(process.env.LLM_PROVIDER || '').trim().toLowerCase();
  if (isProvider(e)) return e;
  if (e === 'openai-compatible' || e === 'anthropic-compatible') return 'custom';
  return null;
}
function normKind(k) { const s = String(k || '').trim().toLowerCase(); return s === 'openai-compatible' || s === 'anthropic-compatible' ? s : null; }
function numOrNull(v, max = 1e6) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) && n >= 0 && n <= max ? n : null;
}
const given = (v) => v !== undefined && v !== null && String(v).trim() !== '';

/** Id penyedia aktif: pengaturan aplikasi > LLM_PROVIDER > anthropic. */
export function activeProviderId() {
  const s = readLlmSettings();
  if (isProvider(s.active)) return s.active;
  return envProviderId() || 'anthropic';
}

/** Label untuk pengguna: Custom → host; preset yang host-nya diubah → host. */
function labelFor(id, base) {
  const p = PRESETS[id];
  if (id === 'custom') return base?.host || 'Custom';
  const presetOrigin = originOf(p.baseURL);
  return base && presetOrigin && base.origin !== presetOrigin ? base.host : p.label;
}

/**
 * Konfigurasi lengkap 1 penyedia (berisi kunci: HANYA untuk internal).
 * { id, label, kind, baseURL, origin, local, models:{gen,review,rewrite}, price:{in,out}|null, vision, maxTokens, key, keySource, keyOtherHost }
 */
export function providerConfig(id = activeProviderId()) {
  if (!isProvider(id)) id = 'anthropic';
  const p = PRESETS[id];
  if (p.kind === 'anthropic') {
    const base = anthropicBaseURL(); // ANTHROPIC_BASE_URL mengikuti aturan sama; tidak valid → null (jangan kirim kunci)
    return {
      id: 'anthropic', label: p.label, kind: 'anthropic', baseURL: base || '', origin: null, local: false, badBaseURL: !base,
      models: { gen: config.genModel(), review: config.reviewModel(), rewrite: process.env.REWRITE_MODEL || 'claude-haiku-5-5' },
      price: null, vision: true, maxTokens: null, key: process.env.ANTHROPIC_API_KEY || '', keySource: process.env.ANTHROPIC_API_KEY ? 'anthropic' : null, keyOtherHost: false,
    };
  }
  const all = readLlmSettings().providers;
  const s = Object.hasOwn(all, id) && all[id] && typeof all[id] === 'object' ? all[id] : {};
  const env = envProviderId() === id;
  const E = (k) => (env ? String(process.env[k] || '').trim() : '');
  const kind = id === 'custom' ? normKind(s.kind) || normKind(E('LLM_KIND')) || normKind(process.env.LLM_PROVIDER) || 'openai-compatible' : p.kind;
  const baseRaw = s.baseURL || E('LLM_BASE_URL') || p.baseURL;
  let base = null;
  try { base = baseRaw ? validateBaseURL(baseRaw) : null; } catch { base = null; }
  const m = s.models && typeof s.models === 'object' ? s.models : {};
  const gen = m.gen || E('LLM_GEN_MODEL') || '';
  const raw = { gen, review: m.review || E('LLM_REVIEW_MODEL') || '', rewrite: m.rewrite || E('LLM_REWRITE_MODEL') || '' };
  const models = { gen, review: raw.review || gen, rewrite: raw.rewrite || gen };
  const pIn = s.price ? numOrNull(s.price.in) : numOrNull(E('LLM_PRICE_IN'));
  const pOut = s.price ? numOrNull(s.price.out) : numOrNull(E('LLM_PRICE_OUT'));
  const price = pIn !== null && pOut !== null ? { in: pIn, out: pOut } : null;
  const vision = typeof s.vision === 'boolean' ? s.vision : E('LLM_VISION') ? !/^(0|false|no|off)$/i.test(E('LLM_VISION')) : p.vision !== false;
  const userMax = s.maxTokens ? int0(s.maxTokens) || null : int0(E('LLM_MAX_TOKENS')) || null;
  // kunci: di aplikasi (jika origin cocok) > LLM_API_KEY (hanya untuk penyedia LLM_PROVIDER dan jika
  // origin cocok dengan LLM_BASE_URL atau base preset). Beda origin → jangan kirim, keyOtherHost = true.
  let key = ''; let keySource = null; let keyOtherHost = false;
  const saved = readProviderKey(id);
  if (saved && base && saved.origin === base.origin) { key = saved.key; keySource = 'app'; }
  else {
    if (saved) keyOtherHost = true;
    if (env && ENV_KEY) {
      const envOrigin = originOf(E('LLM_BASE_URL') || p.baseURL);
      if (base && envOrigin && envOrigin === base.origin) { key = ENV_KEY; keySource = 'env'; keyOtherHost = false; } else keyOtherHost = true;
    }
  }
  return { id, label: labelFor(id, base), kind, baseURL: base?.url || '', origin: base?.origin || null, host: base?.host || null, local: !!base?.local,
    models, rawModels: raw, price, vision, maxTokens: userMax || p.maxTokens || null, userMaxTokens: userMax, key, keySource, keyOtherHost,
    badBaseURL: !!baseRaw && !base };
}

/** Apa yang kurang untuk memanggil API: [] = siap. Kode: base_url | model | key. */
export function missingFor(cfg) {
  if (cfg.kind === 'anthropic') return [...(cfg.baseURL ? [] : ['base_url']), ...(cfg.key ? [] : ['key'])];
  const miss = [];
  if (!cfg.baseURL) miss.push('base_url');
  if (!cfg.models.gen) miss.push('model');
  if (!cfg.key && !cfg.local) miss.push('key');
  return miss;
}
/** Apakah mode api siap dipakai. */
export function llmReady() { return missingFor(providerConfig()).length === 0; }

// ---------- hasil uji / kunci ditolak (memori) ----------
const lastTest = new Map(); // id → { ok, code, status, at, fp }
function noteResult(cfg, r) { lastTest.set(cfg.id, { ok: r.ok, code: r.code, status: r.status ?? null, at: new Date().toISOString(), fp: fp(`${cfg.baseURL}|${cfg.key}`) }); }
function lastFor(cfg) { const t = lastTest.get(cfg.id); return t && t.fp === fp(`${cfg.baseURL}|${cfg.key}`) ? t : null; }
/** Apakah kunci aktif sudah diketahui ditolak (401/403). */
export function llmKnownRejected() {
  const cfg = providerConfig();
  if (cfg.kind === 'anthropic') return cachedCheck(cfg.key)?.valid === false;
  const t = lastFor(cfg);
  return !!t && (t.code === 'invalid' || t.code === 'forbidden');
}
// batas token keluaran / nama parameter yang dipelajari dari galat server
const learned = new Map();

// ---------- pesan galat (tidak pernah memuat kunci) ----------
function scrub(text, key) {
  let s = String(text ?? '');
  if (key) s = s.split(key).join('***');
  s = s.replace(/\b(sk|pk|rk)-[A-Za-z0-9_-]{6,}/g, '$1-***').replace(/\bAIza[0-9A-Za-z_-]{10,}/g, 'AIza***')
    .replace(/(bearer\s+)[^\s"']+/gi, '$1***').replace(/((?:api[_-]?key|token|authorization)["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, '$1***');
  return s.replace(/\s+/g, ' ').trim().slice(0, 240);
}
/** Pesan server: HANYA ambil jika body JSON memiliki field error. */
function errDetail(j, key) {
  if (!j || typeof j !== 'object' || !j.error) return '';
  const e = j.error;
  return scrub(typeof e === 'string' ? e : e.message || e.type || '', key);
}
const MAXTOK_RE = /max_(?:completion_|output_)?tokens|maximum (?:output |completion )?tokens|output tokens|context (?:length|window)|too many tokens/i;
function classify(status, detail) {
  if (status >= 300 && status < 400) return 'redirect';
  if (status === 401) return 'invalid';
  if (status === 403) return 'forbidden';
  if (status === 429) return 'rate_limited';
  if (status >= 500) return 'server';
  if (status === 404 || status === 400 || status === 422 || status === 413) {
    if (MAXTOK_RE.test(detail || '')) return 'max_tokens'; // pisahkan dari galat model
    return /model/i.test(detail || '') ? 'model' : status === 404 ? 'not_found' : 'bad_request';
  }
  return 'unknown';
}
/** Angka batas dari pesan galat max_tokens: nilai terbesar < nilai yang diminta, ≥ 256. */
function limitFrom(detail, current) {
  const nums = (String(detail).match(/\d{3,7}/g) || []).map(Number).filter((n) => n >= 256 && n < current);
  return nums.length ? Math.max(...nums) : null;
}
/** Pesan Bahasa Indonesia yang mudah dipahami untuk 1 kode galat. */
export function friendly(code, { label = 'Penyedia AI', status, model, host, detail, timeoutS } = {}) {
  const d = detail ? ` Pesan server: "${detail}".` : '';
  switch (code) {
    case 'invalid': return `${label}: kunci tidak valid atau telah dicabut (galat 401). Buka "Pemeriksaan mesin" untuk menempel kunci yang benar.`;
    case 'forbidden': return `${label}: kunci tidak memiliki izin untuk model ini (galat 403).${d}`;
    case 'not_found': return `${label}: endpoint API tidak ditemukan (galat 404). Periksa Base URL (biasanya diakhiri /v1).${d}`;
    case 'model': return `${label}: model "${model || '?'}" tidak ada atau nama salah (galat ${status ?? '?'}). Periksa kembali nama model.${d}`;
    case 'max_tokens': return `${label}: model "${model || '?'}" menolak jumlah token keluaran yang diminta (galat ${status ?? '?'}). Turunkan "Batas token keluaran".${d}`;
    case 'bad_request': return `${label}: server menolak permintaan (galat ${status ?? '?'}).${d}`;
    case 'rate_limited': return `${label}: terkena batas laju atau kuota habis (galat 429). Coba lagi nanti.${d}`;
    case 'server': return `${label}: server sedang bermasalah (galat ${status ?? '?'}). Coba lagi nanti.`;
    case 'redirect': return `${label}: server mengalihkan ke alamat lain (galat ${status ?? '3xx'}). LumReels tidak mengikuti pengalihan agar kunci tidak bocor: isi Base URL tujuan akhir.`;
    case 'timeout': return `${label}: tidak ada respons setelah ${timeoutS ?? '?'} detik. Server lambat atau model terlalu berat.`;
    case 'network': return `${label}: tidak dapat terhubung ke ${host || 'server'}. Periksa jaringan, Base URL, atau pastikan Ollama/LM Studio berjalan.`;
    case 'bad_response': return `${label}: respons bukan format API yang valid (apakah Base URL benar?).${d}`;
    case 'missing_key': return `${label}: belum ada kunci API. Tempel kunci di "Pemeriksaan mesin".`;
    case 'missing_model': return `${label}: nama model pembuat adegan belum diisi.`;
    case 'bad_url': return `${label}: Base URL tidak valid.`;
    case 'private_host': return `${label}: tidak menguji koneksi https ke IP jaringan internal (10.x, 172.16–31.x, 192.168.x, 169.254.x).`;
    case 'refusal': return `${label}: model menolak menjawab.`;
    default: return `${label}: galat tidak diketahui${status ? ` (kode ${status})` : ''}.${d}`;
  }
}
/** Apakah galat panggilan model berupa penolakan kunci (401/403). */
export function isAuthError(e) {
  return (e instanceof Anthropic.APIError || e instanceof LLMError) && (e.status === 401 || e.status === 403);
}
/** Pesan galat singkat untuk job/log (kunci sudah disaring). */
export function errText(e) {
  if (e instanceof LLMError) return e.message;
  if (e instanceof Anthropic.APIError) return `API ${e.status ?? ''} ${e.name}: ${scrub(e.message, process.env.ANTHROPIC_API_KEY).slice(0, 300)}`;
  return String(e?.message || e);
}

// ---------- HTTP (OpenAI-compatible) ----------
function abortError(signal) {
  if (signal?.reason instanceof Error) return signal.reason;
  const error = new Error('The operation was aborted');
  error.name = 'AbortError';
  return error;
}
function abortableDelay(ms, signal) {
  return new Promise((resolve, reject) => {
    const cleanup = () => signal?.removeEventListener('abort', onAbort);
    const timer = setTimeout(() => { cleanup(); resolve(); }, ms);
    const onAbort = () => { clearTimeout(timer); cleanup(); reject(abortError(signal)); };
    if (signal?.aborted) onAbort();
    else signal?.addEventListener('abort', onAbort, { once: true });
  });
}
function postJSON(url, body, headers, timeoutMs, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError(signal));
    const u = new URL(url);
    const data = Buffer.from(JSON.stringify(body));
    const lib = u.protocol === 'https:' ? https : http;
    let timer;
    let req;
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };
    const onAbort = () => req.destroy(abortError(signal));
    // node:http(s) tidak mengikuti redirect otomatis: 3xx dikembalikan apa adanya → classify 'redirect'
    req = lib.request(u, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json', 'content-length': data.length, ...headers } }, (res) => {
      const chunks = []; let size = 0;
      res.on('data', (c) => { size += c.length; if (size > MAX_BODY) { req.destroy(Object.assign(new Error('response too large'), { llmCode: 'bad_response' })); return; } chunks.push(c); });
      res.on('end', () => { cleanup(); resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }); });
      res.on('error', (e) => { cleanup(); reject(e); });
    });
    req.on('error', (e) => { cleanup(); reject(e); });
    signal?.addEventListener('abort', onAbort, { once: true });
    if (signal?.aborted) { onAbort(); return; }
    timer = setTimeout(() => req.destroy(Object.assign(new Error('timeout'), { llmCode: 'timeout' })), timeoutMs);
    req.end(data);
  });
}

/** fetch untuk SDK: tanpa redirect + batas ukuran respons. */
const REDIRECT_MARK = 'LUMREELS_REDIRECT_BLOCKED';
async function guardedFetch(url, init) {
  const r = await fetch(url, { ...init, redirect: 'manual' });
  if (r.status >= 300 && r.status < 400) {
    try { await r.body?.cancel(); } catch { /* abaikan */ }
    return new Response(JSON.stringify({ type: 'error', error: { type: 'redirect_blocked', message: `${REDIRECT_MARK} ${r.status}` } }), { status: 400, headers: { 'content-type': 'application/json' } });
  }
  if (!r.body || [101, 204, 205, 304].includes(r.status)) return r;
  let size = 0;
  const cap = new TransformStream({ transform(chunk, ctl) { size += chunk.byteLength; if (size > MAX_BODY) ctl.error(new Error('response too large')); else ctl.enqueue(chunk); } });
  return new Response(r.body.pipeThrough(cap), { status: r.status, statusText: r.statusText, headers: r.headers });
}
/** Buat client SDK sambil menyembunyikan env sensitif agar tidak dikirim ke host kustom. */
function withEnvHidden(names, fn) {
  const saved = {};
  for (const n of names) if (n in process.env) { saved[n] = process.env[n]; delete process.env[n]; }
  try { return fn(); } finally { Object.assign(process.env, saved); }
}

/** Konversi pesan format Anthropic ke format OpenAI. */
export function toOpenAIContent(content, vision = true) {
  if (typeof content === 'string') return content;
  const parts = []; let dropped = 0;
  for (const b of content || []) {
    if (b?.type === 'text') parts.push({ type: 'text', text: b.text });
    else if (b?.type === 'image' && b.source?.type === 'base64') {
      if (vision) parts.push({ type: 'image_url', image_url: { url: `data:${b.source.media_type};base64,${b.source.data}` } });
      else dropped++;
    }
  }
  if (dropped) parts.unshift({ type: 'text', text: `(Ada ${dropped} gambar referensi tetapi model ini tidak menerima gambar: abaikan bagian gambar, ikuti teks.)` });
  // hanya teks → 1 string (banyak server OpenAI-compatible tidak menerima array)
  return parts.every((p) => p.type === 'text') ? parts.map((p) => p.text).join('\n\n') : parts;
}
function textOfOpenAI(msg) {
  const c = msg?.content;
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.map((p) => (typeof p === 'string' ? p : p?.text || '')).join('');
  return '';
}
const STOP = { stop: 'end_turn', length: 'max_tokens', content_filter: 'refusal', tool_calls: 'tool_use', function_call: 'tool_use' };
const normUsage = (u = {}) => ({ ...u, input_tokens: int0(u.input_tokens), output_tokens: int0(u.output_tokens), cache_read_input_tokens: int0(u.cache_read_input_tokens), cache_creation_input_tokens: int0(u.cache_creation_input_tokens) });

// ---------- client ----------
/**
 * Buat client sesuai penyedia aktif (atau cfg yang diberikan).
 * .message({ model, maxTokens, content, stream }) → { content:[{type:'text',text}], usage, stop_reason, stop_details, model }
 * .cost(model, usage) → USD atau null (harga tak diketahui: JANGAN menebak dengan harga Opus).
 * Galat: anthropic → Anthropic.APIError; penyedia lain → LLMError (status, code, pesan tersaring).
 * timeoutMs: kosong → Anthropic default SDK (600 dtk), penyedia lain 20 menit.
 */
export function createLLM({ timeoutMs, maxRetries = 2, cfg = providerConfig(), track = true } = {}) {
  const official = cfg.kind === 'anthropic';
  const tmo = timeoutMs ?? (official ? undefined : OTHER_TIMEOUT_MS);
  const label = cfg.label;
  const ctx = { label, host: cfg.host || null, timeoutS: tmo ? Math.round(tmo / 1000) : 600 };
  const fail = (code, extra = {}) => new LLMError(friendly(code, { ...ctx, ...extra }), { code, status: extra.status ?? null, provider: cfg.id, detail: extra.detail || null });
  const onAuth = (status) => {
    if (!track) return;
    if (official) markKeyRejected(cfg.key, status);
    else noteResult(cfg, { ok: false, code: status === 403 ? 'forbidden' : 'invalid', status });
  };

  let sdk = null;
  if (official) {
    if (cfg.baseURL) sdk = new Anthropic({ apiKey: cfg.key, baseURL: cfg.baseURL, maxRetries, fetch: guardedFetch, ...(tmo ? { timeout: tmo } : {}) });
  } else if (cfg.kind === 'anthropic-compatible') {
    // SDK mengirim kunci lewat Authorization: Bearer (v1.x).
    sdk = withEnvHidden(['ANTHROPIC_CUSTOM_HEADERS', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY', 'ANTHROPIC_BASE_URL'], () =>
      new Anthropic({ apiKey: cfg.key || 'not-needed', baseURL: cfg.baseURL, maxRetries, timeout: tmo, fetch: guardedFetch }));
  }
  const learnKey = (model) => `${cfg.id}|${cfg.baseURL}|${model}`;

  async function anthropicMessage({ model, maxTokens, content, stream, signal }) {
    if (!sdk) throw fail('bad_url', { detail: 'ANTHROPIC_BASE_URL' });
    if (signal?.aborted) throw abortError(signal);
    let mt = Math.min(maxTokens, cfg.maxTokens || Infinity, learned.get(learnKey(model))?.max || Infinity);
    for (let fix = 0; ; fix++) {
      const req = { model, max_tokens: mt, messages: [{ role: 'user', content }] };
      try {
        const options = signal ? { signal } : undefined;
        const msg = stream ? await sdk.messages.stream(req, options).finalMessage() : await sdk.messages.create(req, options);
        return { ...msg, usage: normUsage(msg.usage) };
      } catch (e) {
        if (signal?.aborted) throw abortError(signal);
        if (isAuthError(e)) onAuth(e.status);
        if (!(e instanceof Anthropic.APIError)) throw e;
        const detail = scrub(e.error?.error?.message || e.error?.message || e.message, cfg.key);
        if (detail.includes(REDIRECT_MARK)) throw fail('redirect', { status: Number(detail.split(' ').pop()) || null });
        // penyedia kompatibel: jika melebihi batas token → turunkan lalu coba ulang (maks 3 kali)
        if (!official && [400, 413, 422].includes(e.status) && MAXTOK_RE.test(detail) && fix < 3 && mt > 1024) {
          mt = limitFrom(detail, mt) || Math.max(1024, Math.floor(mt / 2));
          learned.set(learnKey(model), { max: mt });
          continue;
        }
        if (official) throw e;
        if (e instanceof Anthropic.APIConnectionTimeoutError) throw fail('timeout');
        if (e instanceof Anthropic.APIConnectionError) throw fail('network');
        throw fail(classify(e.status, detail), { status: e.status, model, detail });
      }
    }
  }

  // kirim 1 body, coba ulang saat jaringan putus / 429 / 5xx / 200 dengan {error:{code:429|5xx}}
  async function send(body, signal) {
    const headers = cfg.key ? { authorization: `Bearer ${cfg.key}` } : {};
    for (let attempt = 0; ; attempt++) {
      let err = null; let res = null; let j = null;
      try { res = await postJSON(`${cfg.baseURL}/chat/completions`, body, headers, tmo, signal); } catch (e) { err = e; }
      if (signal?.aborted) throw abortError(signal);
      if (res) { try { j = JSON.parse(res.text); } catch { j = null; } }
      const bodyCode = res?.status === 200 && j?.error && !j.choices ? Number(j.error.code) || 0 : 0;
      const retryable = err ? err.name !== 'AbortError' && err.llmCode !== 'timeout' && err.llmCode !== 'bad_response'
        : res.status === 429 || res.status >= 500 || bodyCode === 429 || bodyCode >= 500;
      if (retryable && attempt < maxRetries) { await abortableDelay(1000 * 2 ** attempt, signal); continue; }
      if (err) throw fail(err.llmCode || 'network');
      return { res, j };
    }
  }

  async function openaiMessage({ model, maxTokens, content, signal }) {
    if (signal?.aborted) throw abortError(signal);
    const lk = learnKey(model);
    const L = learned.get(lk) || {};
    let param = L.param || 'max_tokens';
    let mt = Math.min(maxTokens, cfg.maxTokens || Infinity, L.max || Infinity);
    const messages = [{ role: 'user', content: toOpenAIContent(content, cfg.vision) }];
    let res; let j;
    for (let fix = 0; ; fix++) {
      ({ res, j } = await send({ model, [param]: mt, messages }, signal));
      if (res.status >= 200 && res.status < 300) break;
      const detail = errDetail(j, cfg.key);
      if ([400, 413, 422].includes(res.status) && fix < 4) {
        // server meminta max_completion_tokens (model OpenAI baru) → ganti nama parameter
        if (param === 'max_tokens' && /max_completion_tokens/i.test(detail)) { param = 'max_completion_tokens'; learned.set(lk, { max: mt, param }); continue; }
        // melebihi batas token keluaran → turunkan lalu coba ulang
        if (MAXTOK_RE.test(detail) && mt > 1024) { mt = limitFrom(detail, mt) || Math.max(1024, Math.floor(mt / 2)); learned.set(lk, { max: mt, param }); continue; }
      }
      break;
    }
    if (res.status < 200 || res.status >= 300) {
      if (res.status === 401 || res.status === 403) onAuth(res.status);
      const detail = errDetail(j, cfg.key);
      throw fail(classify(res.status, detail), { status: res.status, model, detail });
    }
    // beberapa server mengembalikan 200 berisi { error }
    if (j?.error && !j?.choices) {
      const detail = errDetail(j, cfg.key);
      const st = Number(j.error.code) || null;
      throw fail(st ? classify(st, detail) : MAXTOK_RE.test(detail) ? 'max_tokens' : /model/i.test(detail) ? 'model' : 'bad_response', { status: st, model, detail });
    }
    const choice = j?.choices?.[0];
    if (!choice) throw fail('bad_response');
    const text = textOfOpenAI(choice.message);
    const refused = !!choice.message?.refusal;
    const u = j.usage || {};
    return {
      model: typeof j.model === 'string' ? j.model : model,
      content: [{ type: 'text', text }],
      usage: normUsage({ input_tokens: u.prompt_tokens, output_tokens: u.completion_tokens }),
      stop_reason: refused ? 'refusal' : STOP[choice.finish_reason] || choice.finish_reason || 'end_turn',
      stop_details: refused ? { category: scrub(choice.message.refusal, cfg.key).slice(0, 80) } : null,
    };
  }

  return {
    id: cfg.id, kind: cfg.kind, label, models: cfg.models, official,
    async message(opts) {
      if (opts.signal?.aborted) throw abortError(opts.signal);
      const r = cfg.kind === 'openai-compatible' ? await openaiMessage(opts) : await anthropicMessage(opts);
      if (track && !official) noteResult(cfg, { ok: true, code: 'ok' });
      return r;
    },
    cost(model, usage) {
      const u = normUsage(usage);
      if (official) return costOf(model, u);
      if (!cfg.price) return null;
      return ((u.input_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens) * cfg.price.in + u.output_tokens * cfg.price.out) / 1e6;
    },
  };
}
/** Teks dari 1 pesan (format Anthropic). */
export const textOf = (msg) => (msg.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n');

// ---------- pengaturan dari layar "Pemeriksaan mesin" ----------
function cleanModel(v, field) {
  const s = String(v ?? '').trim();
  if (!s) return '';
  if (!MODEL_RE.test(s)) throw new LLMError(`Nama model (${field}) hanya boleh huruf, angka, dan . : / @ ~ + - _ (maks 200 karakter).`, { code: 'bad_model' });
  return s;
}
/**
 * Simpan pengaturan 1 penyedia (+ kunci jika ada) dan aktifkan secara default.
 * input: { provider, kind?, baseURL?, models?:{gen,review,rewrite}, price?:{in,out}, vision?, maxTokens?, key?, activate? }
 * Jika base URL berubah ke origin lain tanpa kunci baru → hapus kunci lama.
 * Mengembalikan { provider, keyCleared, keySaved, restricted }.
 */
export function saveProvider(input = {}) {
  const id = String(input.provider || '').trim();
  if (!isProvider(id)) throw new LLMError('Penyedia tidak valid.', { code: 'bad_provider' });
  const all = readLlmSettings();
  if (id === 'anthropic') {
    const r = saveLlmSettings({ ...all, active: 'anthropic' });
    return { provider: id, keyCleared: false, keySaved: false, restricted: r.restricted };
  }
  const p = PRESETS[id];
  const kind = id === 'custom' ? normKind(input.kind) || 'openai-compatible' : p.kind;
  const baseRaw = String(input.baseURL ?? '').trim() || p.baseURL;
  if (!baseRaw) throw new LLMError('Isi Base URL API.', { code: 'bad_url' });
  const base = validateBaseURL(baseRaw);
  const models = { gen: cleanModel(input.models?.gen, 'buat adegan'), review: cleanModel(input.models?.review, 'tinjauan'), rewrite: cleanModel(input.models?.rewrite, 'tulis ulang') };
  const hasIn = given(input.price?.in); const hasOut = given(input.price?.out);
  if (hasIn !== hasOut) throw new LLMError('Isi keduanya: harga input dan harga output (atau kosongkan keduanya).', { code: 'bad_price' });
  const pin = numOrNull(input.price?.in, 10000); const pout = numOrNull(input.price?.out, 10000);
  if ((hasIn && pin === null) || (hasOut && pout === null)) throw new LLMError('Harga harus berupa angka ≥ 0 (USD / 1 juta token).', { code: 'bad_price' });
  let maxTokens = null;
  if (given(input.maxTokens)) {
    maxTokens = Math.trunc(Number(input.maxTokens));
    if (!Number.isFinite(maxTokens) || maxTokens < 256 || maxTokens > 1_000_000) throw new LLMError('Batas token keluaran harus antara 256 dan 1.000.000.', { code: 'bad_max' });
  }
  const key = typeof input.key === 'string' ? input.key.trim() : '';
  if (key && !providerKeyShapeOk(key)) throw new LLMError('Format kunci tidak valid (8–500 karakter, tanpa spasi).', { code: 'shape' });

  const providers = { ...all.providers, [id]: {
    kind, baseURL: base.url, models,
    price: hasIn ? { in: pin, out: pout } : null,
    vision: typeof input.vision === 'boolean' ? input.vision : p.vision !== false, maxTokens,
  } };
  let restricted = saveLlmSettings({ active: input.activate === false ? all.active : id, providers }).restricted;
  let keyCleared = false; let keySaved = false;
  const old = readProviderKey(id);
  if (key) { restricted = saveProviderKey(id, key, base.origin).restricted; keySaved = true; }
  else if (old && old.origin !== base.origin) { removeProviderKey(id); keyCleared = true; }
  return { provider: id, keyCleared, keySaved, restricted };
}
export { removeProviderKey };

/** Pengaturan untuk antarmuka: TANPA kunci, hanya hasKey + 4 karakter terakhir. */
export function publicLlm() {
  const active = activeProviderId();
  const hints = providerKeyHints();
  const providers = PROVIDER_IDS.map((id) => {
    const p = PRESETS[id];
    const c = providerConfig(id);
    const t = lastFor(c);
    return {
      id, label: c.label, kind: c.kind, presetBaseURL: p.baseURL, baseURL: c.baseURL, local: c.local, docs: p.docs || null, modelHint: p.modelHint || '',
      models: c.rawModels || c.models, price: c.price, vision: c.vision, maxTokens: c.userMaxTokens ?? null, defaultMaxTokens: p.maxTokens || null,
      hasKey: !!c.key, keySource: c.keySource, hint: c.key ? keyHint(c.key) : null,
      keyOtherHost: !!c.keyOtherHost, // kunci milik host lain → jangan digunakan
      appKey: !!hints[id] && c.keySource === 'app',
      missing: missingFor(c), badBaseURL: !!c.badBaseURL,
      lastTest: t ? { ok: t.ok, code: t.code, status: t.status, at: t.at } : null,
    };
  });
  const cur = providers.find((x) => x.id === active);
  return { active, kind: cur.kind, label: cur.label, ready: cur.missing.length === 0, providers, envProvider: envProviderId(), credCorrupt: credCorruption() };
}

/**
 * "Uji koneksi": kirim 1 permintaan sangat singkat (max_tokens 16) untuk tiap model berbeda.
 * override = nilai sementara pada formulir (belum disimpan).
 * Tanpa kunci baru → pakai kunci tersimpan hanya jika origin sama. https ke IP internal diblokir.
 * Mengembalikan { ok, code, status, ms, model, models, detail, message } — tanpa melempar galat atau memuat kunci.
 */
export async function testConnection(override = {}, { timeoutMs = 25_000 } = {}) {
  const id = isProvider(override.provider) ? override.provider : activeProviderId();
  const saved = providerConfig(id);
  const cfg = { ...saved };
  const out = (code, extra = {}) => ({ ok: code === 'ok', code, status: extra.status ?? null, ms: extra.ms ?? null, model: extra.model || null, models: extra.models || null,
    detail: extra.detail || null, message: code === 'ok' ? null : extra.message || friendly(code, { label: cfg.label, host: cfg.host, ...extra }) });
  if (cfg.kind !== 'anthropic') {
    if (id === 'custom' && normKind(override.kind)) cfg.kind = normKind(override.kind);
    if (given(override.baseURL)) {
      let b;
      try { b = validateBaseURL(override.baseURL); } catch (e) { return out('bad_url', { message: e.message }); }
      if (b.origin !== cfg.origin) { cfg.key = ''; cfg.keySource = null; } // kunci tersimpan TIDAK dikirim ke host lain
      Object.assign(cfg, { baseURL: b.url, origin: b.origin, host: b.host, local: b.local, label: labelFor(id, b) });
    }
    if (!cfg.baseURL) return out('bad_url', { message: cfg.badBaseURL ? 'Base URL tersimpan tidak valid.' : 'Base URL belum diisi.' });
  } else if (!cfg.baseURL) return out('bad_url', { message: 'ANTHROPIC_BASE_URL tidak valid (wajib https://, atau http:// untuk localhost).' });
  try { const u = new URL(cfg.baseURL); if (u.protocol === 'https:' && isPrivateHost(u.hostname)) return out('private_host'); } catch { return out('bad_url'); }
  if (given(override.key)) {
    if (!providerKeyShapeOk(String(override.key).trim())) return out('shape', { message: 'Format kunci tidak valid (8–500 karakter, tanpa spasi).' });
    cfg.key = String(override.key).trim();
  }
  const gen = String(override.model || '').trim() || cfg.models.gen;
  if (!gen) return out('missing_model');
  const pick = (k) => (override.models && given(override.models[k]) ? String(override.models[k]).trim() : override.models && k in override.models ? gen : cfg.models[k] === cfg.models.gen ? gen : cfg.models[k]);
  const models = [...new Set([gen, pick('review'), pick('rewrite')].filter(Boolean))];
  for (const m of models) if (!MODEL_RE.test(m)) return out('model', { model: m, message: `Nama model "${m.slice(0, 60)}" mengandung karakter tidak valid.` });
  if (!cfg.key && !cfg.local) return out('missing_key');
  const llm = createLLM({ cfg, timeoutMs, maxRetries: 0, track: false });
  // hanya catat hasil uji terakhir jika menguji konfigurasi tersimpan
  const savedModels = [...new Set([saved.models.gen, saved.models.review, saved.models.rewrite].filter(Boolean))];
  const same = cfg.kind === saved.kind && cfg.baseURL === saved.baseURL && cfg.key === saved.key && models.join('|') === savedModels.join('|');
  const note = (r) => {
    if (!same) return;
    if (cfg.kind !== 'anthropic') noteResult(cfg, r);
    else if (r.code === 'invalid' || r.code === 'forbidden') markKeyRejected(cfg.key, r.status);
  };
  const t0 = Date.now();
  for (const model of models) {
    try {
      await llm.message({ model, maxTokens: 16, content: [{ type: 'text', text: 'Reply with just: OK' }] });
    } catch (e) {
      let r;
      if (e instanceof LLMError) r = out(e.code, { status: e.status, model, ms: Date.now() - t0, message: e.message, detail: e.detail });
      else if (e instanceof Anthropic.APIConnectionTimeoutError) r = out('timeout', { model, timeoutS: Math.round(timeoutMs / 1000) });
      else if (e instanceof Anthropic.APIConnectionError) r = out('network', { model });
      else if (e instanceof Anthropic.APIError) {
        const detail = scrub(e.error?.error?.message || '', cfg.key);
        r = detail.includes(REDIRECT_MARK) ? out('redirect', { model }) : out(classify(e.status, detail), { status: e.status, model, detail });
      } else r = out('unknown');
      note(r);
      return r;
    }
  }
  const r = out('ok', { ms: Date.now() - t0, model: models.join(', '), models });
  note(r);
  return r;
}

/** Ambil daftar model dari endpoint /models penyedia (OpenAI-compatible / Anthropic-compatible). */
export async function fetchModels(override = {}, { timeoutMs = 15_000 } = {}) {
  const id = isProvider(override.provider) ? override.provider : activeProviderId();
  const saved = providerConfig(id);
  const cfg = { ...saved };
  if (cfg.kind !== 'anthropic') {
    if (id === 'custom' && normKind(override.kind)) cfg.kind = normKind(override.kind);
    if (given(override.baseURL)) {
      let b;
      try { b = validateBaseURL(override.baseURL); } catch (e) { return { models: [], error: e.message }; }
      if (b.origin !== cfg.origin) { cfg.key = ''; }
      Object.assign(cfg, { baseURL: b.url, origin: b.origin, host: b.host, local: b.local });
    }
  }
  if (!cfg.baseURL) return { models: [], error: 'Base URL belum diisi.' };
  if (given(override.key)) {
    cfg.key = String(override.key).trim();
  } else if (!cfg.key) {
    cfg.key = saved.key || '';
  }
  if (!cfg.key && !cfg.local) return { models: [], error: 'Kunci API diperlukan untuk memuat model.' };

  const headers = cfg.key ? { authorization: `Bearer ${cfg.key}` } : {};
  const urls = [
    `${cfg.baseURL}/models`,
    `${cfg.baseURL.replace(/\/v1$/, '')}/v1/models`,
  ];
  if (cfg.baseURL.includes('/v1')) {
    urls.push(`${cfg.baseURL.split('/v1')[0]}/models`);
  }

  for (const u of [...new Set(urls)]) {
    try {
      const res = await new Promise((resolve, reject) => {
        const urlObj = new URL(u);
        const lib = urlObj.protocol === 'https:' ? https : http;
        let timer;
        const req = lib.request(urlObj, { method: 'GET', headers: { accept: 'application/json', ...headers } }, (res) => {
          const chunks = []; let size = 0;
          res.on('data', (c) => { size += c.length; if (size > MAX_BODY) { res.destroy(); reject(new Error('too large')); } chunks.push(c); });
          res.on('end', () => { clearTimeout(timer); resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }); });
          res.on('error', (e) => { clearTimeout(timer); reject(e); });
        });
        req.on('error', (e) => { clearTimeout(timer); reject(e); });
        timer = setTimeout(() => { req.destroy(); reject(new Error('timeout')); }, timeoutMs);
        req.end();
      });

      if (res.status >= 200 && res.status < 300) {
        const j = JSON.parse(res.text);
        const list = Array.isArray(j) ? j : (j.data || j.models || j.results || []);
        const models = list.map((m) => (typeof m === 'string' ? m : m.id || m.name)).filter(Boolean);
        if (models.length) return { models: [...new Set(models)].sort() };
      }
    } catch {
      // coba URL berikutnya
    }
  }
  return { models: [], error: 'Tidak dapat mengambil daftar model dari endpoint /models.' };
}

