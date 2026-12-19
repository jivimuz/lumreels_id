// Dipakai bersama oleh preview.mjs / render.mjs. Engine: HyperFrames (npm "hyperframes") via CLI lokal.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { stripSecrets } from './sandbox.mjs';

export const ENGINE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.dirname(ENGINE);
const HF_BIN = path.join(ROOT, 'node_modules', 'hyperframes', 'bin', 'hyperframes.mjs');

// Tanpa telemetry, tanpa cek pembaruan otomatis saat render.
// Khoá render toàn máy của HyperFrames (HYPERFRAMES_RENDER_LOCK) bị kẹt trên Windows khi nhiều proses jalankan bersamaan
// (2026-11-27: 14 proses snapshot tunggu mãi, folder khoá trống) → matikan nó, thay bằng hàng tunggu riêng (acquireSlot) batas
// số HyperFrames jalankan song song (LUMREELS_HF_SLOTS, default 3).
export function hfEnv() {
  const env = stripSecrets(process.env); // HyperFrames tidak memerlukan kunci apa pun (L2)
  return {
    ...env,
    HYPERFRAMES_NO_TELEMETRY: '1',
    HYPERFRAMES_NO_UPDATE_CHECK: '1',
    HYPERFRAMES_SKIP_SKILLS: '1',
    HYPERFRAMES_RENDER_LOCK: 'off',
    DO_NOT_TRACK: '1',
  };
}
export const HF_ENV = hfEnv();

const SLOT_DIR = path.join(os.tmpdir(), 'lumreels-hf-slots');
const pidAlive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
function abortError(signal) {
  if (signal?.reason instanceof Error) return signal.reason;
  const error = new Error('The operation was aborted');
  error.name = 'AbortError';
  return error;
}
function throwIfAborted(signal) {
  if (signal?.aborted) throw abortError(signal);
}
function delay(ms, signal) {
  return new Promise((resolve, reject) => {
    const cleanup = () => signal?.removeEventListener('abort', onAbort);
    const timer = setTimeout(() => { cleanup(); resolve(); }, ms);
    const onAbort = () => { clearTimeout(timer); cleanup(); reject(abortError(signal)); };
    if (signal?.aborted) onAbort();
    else signal?.addEventListener('abort', onAbort, { once: true });
  });
}
/** Ambil 1 slot eksekusi HyperFrames (dipakai bersama antar proses). Kembalikan fungsi pelepas. */
export async function acquireSlot({ max = Number(process.env.LUMREELS_HF_SLOTS) || 3, onWait, signal } = {}) {
  throwIfAborted(signal);
  fs.mkdirSync(SLOT_DIR, { recursive: true });
  let warned = false;
  for (;;) {
    throwIfAborted(signal);
    for (let i = 0; i < max; i++) {
      const f = path.join(SLOT_DIR, `slot-${i}`);
      try {
        fs.writeFileSync(f, String(process.pid), { flag: 'wx' });
        return () => { try { if (fs.readFileSync(f, 'utf8') === String(process.pid)) fs.rmSync(f); } catch { /* sudah dilepas */ } };
      } catch {
        try {
          const pid = Number(fs.readFileSync(f, 'utf8'));
          const age = Date.now() - fs.statSync(f).mtimeMs;
          if (!pid || !pidAlive(pid) || age > hfTimeoutMs(600) + 60 * 1000) fs.rmSync(f, { force: true }); // slot milik proses yang sudah mati / kẹt quá trần render terpanjang
        } catch { /* file baru saja dilepas */ }
      }
    }
    if (!warned && onWait) { onWait(); warned = true; }
    await delay(500, signal);
  }
}

/** Salin engine/{vendor,fonts,runtime} ke <scene>/lib agar adegan dapat mengimpor secara offline via ./lib/... */
export function syncLib(sceneDir) {
  const lib = path.join(sceneDir, 'lib');
  for (const sub of ['vendor', 'fonts', 'runtime']) {
    fs.cpSync(path.join(ENGINE, sub), path.join(lib, sub), { recursive: true, force: true });
  }
  return lib;
}

// L4: cảnh của mẫu mode terkunci tambah các galat này (lớp phụ; lớp chính là CSP + Chromium không mạng, engine/sandbox.mjs).
const RESTRICTED_PATTERNS = [
  [/\bWebSocket\b/, 'WebSocket'], [/\bEventSource\b/, 'EventSource'], [/\bsendBeacon\b/, 'navigator.sendBeacon'],
  [/\bXMLHttpRequest\b/, 'XMLHttpRequest'], [/\bRTCPeerConnection\b/, 'RTCPeerConnection'],
  [/\blocation\s*(?:\.\s*href\s*)?=(?!=)|\blocation\s*\.\s*(?:assign|replace)\s*\(/, 'ubah location'],
  [/\bwindow\s*\.\s*open\s*\(|\bopen\s*\(\s*["'`]/, 'window.open'],
  [/<iframe\b/i, '<iframe'], [/<object\b/i, '<object'], [/<embed\b/i, '<embed'], [/<form\b/i, '<form'],
  [/\bfile:/i, 'file:'], [/\bimportScripts\b/, 'importScripts'], [/\beval\s*\(/, 'eval('], [/\bnew\s+Function\b/, 'new Function'],
  [/\batob\s*\(/, 'atob('], [/\bimport\s*\(/, 'import() dinamis'], [/\bnew\s+(?:Shared)?Worker\b/, 'Worker'],
  [/<meta[^>]+http-equiv\s*=\s*["']?refresh/i, '<meta refresh'], [/<base\b/i, '<base'],
  [/\biframe\b|\bframes\s*\[|\b(?:window|self|top|parent|globalThis)\s*\[\s*\d/i, 'iframe / frames[…]'], [/\bString\s*\.\s*fromCharCode\b/, 'String.fromCharCode'],
  [/\b(?:top|parent|opener)\s*\.\s*location\b/, 'top/parent.location'],
];
/** fetch( dengan argumen selain string './lib/…' → galat (adegan terkunci hanya boleh membaca aset engine). */
function badFetches(html) {
  const out = [];
  for (const m of html.matchAll(/\bfetch\s*\(\s*([^)]{0,80})/g)) {
    if (!/^["'`]\.\/lib\/[\w./-]+["'`]/.test(m[1].trim())) out.push(m[0].slice(0, 60));
  }
  return out;
}

/** Validasi cepat index.html sesuai AUTHORING.md. Kembalikan {errors, warnings, meta}. */
/** expect: {width, height} dari job → #root harus tepat berukuran tersebut. */
export function lintScene(sceneDir, { restricted = false, expect = null } = {}) {
  const errors = [];
  const warnings = [];
  const file = path.join(sceneDir, 'index.html');
  if (!fs.existsSync(file)) return { errors: [`Tidak ditemukan ${file}`], warnings, meta: null };
  const html = fs.readFileSync(file, 'utf8');
  const remote = html.match(/(?:src|href)\s*=\s*["']\s*(?:https?:)?\/\/[^"']+/gi) || [];
  const remoteCss = html.match(/@import\s+url\(\s*["']?(?:https?:)?\/\//gi) || [];
  const fetches = html.match(/\bfetch\s*\(\s*["'`]https?:/gi) || [];
  for (const r of [...remote, ...remoteCss, ...fetches]) errors.push(`Panggilan jaringan saat render dilarang: ${r.slice(0, 80)}`);
  if (/Math\.random\s*\(/.test(html)) errors.push('Memakai Math.random() → tidak deterministik. Gunakan VideoScene.rng(seed).');
  if (/Date\.now\s*\(|performance\.now\s*\(|new Date\s*\(\s*\)/.test(html)) errors.push('Dùng đồng hồ thật (Date.now/performance.now) → không seek được. Mọi thứ phải là hàm của t.');
  if (/requestAnimationFrame\s*\(/.test(html)) warnings.push('Ada requestAnimationFrame: jangan jalankan loop animasi sendiri, gambar hanya di render(t).');
  if (!/VideoScene\.define\s*\(/.test(html)) errors.push('Kurang VideoScene.define({ duration, fps, render(t) }).');
  if (!/lib\/runtime\/scene\.js/.test(html)) errors.push('Kurang <script src="./lib/runtime/scene.js">.');
  if (!/lib\/vendor\/gsap\.min\.js/.test(html)) errors.push('Thiếu <script src="./lib/vendor/gsap.min.js"> (cầu hubungkan HyperFrames cần GSAP).');
  const rootTag = html.match(/<div[^>]*id=["']root["'][^>]*>/i);
  let meta = null;
  if (!rootTag) errors.push('Kurang <div id="root" ...> dengan data-duration/data-width/data-height.');
  else {
    const attr = (n) => (rootTag[0].match(new RegExp(`data-${n}=["']([^"']+)["']`)) || [])[1];
    meta = { duration: Number(attr('duration')), width: Number(attr('width')), height: Number(attr('height')), fps: Number(attr('fps') || 30) };
    if (!(meta.duration > 0)) errors.push('#root kurang data-duration (detik).');
    if (!meta.width || !meta.height) errors.push('#root kurang data-width / data-height.');
    if (!rootTag[0].includes('data-composition-id')) errors.push('#root kurang data-composition-id="main".');
    if (expect && meta.width && meta.height && (meta.width !== expect.width || meta.height !== expect.height)) {
      errors.push(`Khung ${meta.width}×${meta.height} salah: job này pilih khung ${expect.width}×${expect.height}. Sửa data-width/data-height của #root, ukuran html/body/#root và width/height trong VideoScene.define.`);
    }
    const def = html.match(/VideoScene\.define\s*\(\s*\{[^]*?\bwidth\s*:\s*(\d+)\s*,\s*height\s*:\s*(\d+)/);
    if (def && meta.width && meta.height && (Number(def[1]) !== meta.width || Number(def[2]) !== meta.height)) {
      errors.push(`VideoScene.define width/height (${def[1]}×${def[2]}) tidak cocok dengan #root (${meta.width}×${meta.height}).`);
    }
  }
  if (restricted) {
    for (const [re, name] of RESTRICTED_PATTERNS) if (re.test(html)) errors.push(`Cảnh mode terkunci tidak boleh pakai ${name} (chỉ pakai ./lib, không panggil mạng, không buka trang khác).`);
    for (const f of badFetches(html)) errors.push(`Adegan terkunci hanya boleh fetch('./lib/…'): ${f}`);
  }
  const fonts = lintFonts(html);
  errors.push(...fonts.errors);
  warnings.push(...fonts.warnings);
  return { errors, warnings, meta };
}

// ---------- font ----------
const GENERIC_FAMILIES = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-sans-serif', 'ui-serif', 'ui-monospace', 'emoji', 'math', 'inherit', 'initial', 'unset', 'revert']);
/** Daftar font yang tersedia (engine/fonts/fonts.json dari setup.mjs). */
export function availableFonts() {
  try { return JSON.parse(fs.readFileSync(path.join(ENGINE, 'fonts', 'fonts.json'), 'utf8')); } catch { return []; }
}
function splitFamilies(list) {
  return list.split(',').map((s) => s.trim().replace(/^["']|["']$/g, '').trim()).filter(Boolean);
}
/** Kiểm tĩnh: mọi font-family khai báo (CSS, style inline, ctx.font, fontFamily trong JS, biến CSS) phải có trong fonts.css. */
export function lintFonts(html) {
  const errors = [];
  const warnings = [];
  const have = new Set(availableFonts().map((f) => f.family.toLowerCase()));
  if (!have.size) return { errors, warnings: ['engine/fonts/fonts.json belum ada (jalankan npm install) — validasi font dilewati'] };
  const used = new Set();
  const add = (list) => { for (const f of splitFamilies(list)) if (!/^var\(/.test(f) && !/[${}]/.test(f)) used.add(f); };
  // CSS: font-family: …; và JS: fontFamily = '…' / style.fontFamily
  for (const m of html.matchAll(/font-family\s*:\s*([^;}{<>\n]+)/gi)) add(m[1]);
  for (const m of html.matchAll(/fontFamily\s*[:=]\s*(["'`])([^"'`]+)\1/g)) add(m[2]);
  // Shorthand / ctx.font: lấy các tên có ngoặc kép, hoặc cụm sau cỡ teks (… 120px Oswald, sans-serif)
  for (const m of html.matchAll(/(?:\bfont\s*:|\.font\s*=)\s*([^;\n]+)/g)) {
    const v = m[1];
    for (const q of v.matchAll(/(["'])([A-Za-z][A-Za-z0-9 ]*[A-Za-z0-9])\1/g)) {
      if (/\d|\b(px|em)\b/.test(v) && !/^(px|em|rem|pt|bold|normal|italic)$/i.test(q[2])) used.add(q[2].trim());
    }
    const after = v.match(/\d(?:px|em|rem|pt|%)(?:\s*\/\s*[\d.]+\w*)?\s+([A-Za-z][^"'`;]*?)(?:["'`;]|$)/);
    if (after && !/var\(/.test(after[1])) add(after[1]);
  }
  // Biến CSS chứa danh sách font (vd --display: 'Oswald', sans-serif)
  for (const m of html.matchAll(/--[\w-]+\s*:\s*([^;}{]+)/g)) {
    if (/\b(serif|sans-serif|monospace|cursive)\b/.test(m[1]) || /^\s*["'][A-Z]/.test(m[1])) add(m[1]);
  }
  const bad = [...used].filter((f) => !GENERIC_FAMILIES.has(f.toLowerCase()) && !have.has(f.toLowerCase()));
  for (const f of bad) errors.push(`Font ngoài danh sách: "${f}" — tidak ada trong engine/fonts (sẽ rơi về font hệ thống). Xem bảng ánh xạ AUTHORING §4.`);
  if (/₫|&#8363;|&#x20ab;|\\u20ab/i.test(html)) {
    warnings.push('Memuat simbol "₫": banyak font menggambarnya meleset → tulis "đ" atau "VNĐ" (AUTHORING §5).');
  }
  for (const m of html.matchAll(/font-size\s*:\s*(\d+(?:\.\d+)?)px/g)) {
    if (Number(m[1]) < 28) { warnings.push(`Có font-size ${m[1]}px < 28px: teks quá nhỏ trên cạnh pendek 1080 (minimal 28px, teks chính ≥ 40px).`); break; }
  }
  if (/-webkit-text-stroke/.test(html) && !/paint-order\s*:\s*stroke/.test(html)) {
    warnings.push('Có -webkit-text-stroke mà tidak ada paint-order: stroke fill → viền ăn vào trong nét teks. Thêm paint-order: stroke fill (AUTHORING §5).');
  }
  return { errors, warnings, used: [...used] };
}

/** Giới hạn 1 lượt HyperFrames theo durasi cảnh: 10 menit + 2 menit cho mỗi 8 detik video, trần 3 giờ. */
export function hfTimeoutMs(durationS = 8) {
  return Math.min(180, 10 + 2 * Math.ceil(Math.max(0, Number(durationS) || 8) / 8)) * 60 * 1000;
}
/** data-duration của <sceneDir>/index.html (args[1] của snapshot/render); không baca được → 8. */
function sceneDuration(sceneDir) {
  try { return Number(/data-duration=["']([\d.]+)["']/.exec(fs.readFileSync(path.join(sceneDir, 'index.html'), 'utf8'))?.[1]) || 8; } catch { return 8; }
}

/** Chạy CLI HyperFrames: tunggu chỗ trống (acquireSlot), có batas thời gian (theo durasi cảnh, hfTimeoutMs) để không treo vô hạn. */
export async function runHF(args, { cwd, onLine, env, signal, timeoutMs = hfTimeoutMs(sceneDuration(args[1] || cwd || '.')) } = {}) {
  const release = await acquireSlot({ onWait: () => onLine?.('menunggu slot HyperFrames (beberapa render sedang berjalan)…'), signal });
  try {
    throwIfAborted(signal);
    return await new Promise((resolve, reject) => {
      const p = spawn(process.execPath, [HF_BIN, ...args], { cwd, env: { ...hfEnv(), ...(env || {}) }, windowsHide: true });
      let out = '';
      const timer = setTimeout(() => { out += `\n[lumreels] HyperFrames melebihi ${Math.round(timeoutMs / 1000)}dtk, dihentikan\n`; p.kill(); }, timeoutMs);
      const cleanup = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
      };
      const onAbort = () => p.kill();
      signal?.addEventListener('abort', onAbort, { once: true });
      if (signal?.aborted) onAbort();
      const feed = (d) => {
        const s = d.toString();
        out += s;
        if (onLine) for (const l of s.split(/\r?\n/)) if (l.trim()) onLine(l);
      };
      p.stdout.on('data', feed);
      p.stderr.on('data', feed);
      p.on('error', (e) => {
        cleanup();
        if (signal?.aborted) return reject(abortError(signal));
        resolve({ code: -1, out: out + String(e) });
      });
      p.on('close', (code) => {
        cleanup();
        if (signal?.aborted) return reject(abortError(signal));
        resolve({ code, out });
      });
    });
  } finally {
    release();
  }
}

export function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const { timeoutMs, signal, ...rest } = opts;
    if (signal?.aborted) return reject(abortError(signal));
    const p = spawn(cmd, args, { windowsHide: true, ...rest });
    let out = '';
    let timer = null;
    const cleanup = () => {
      if (timer) clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };
    const onAbort = () => p.kill();
    timer = timeoutMs ? setTimeout(() => { out += `
[melebihi ${timeoutMs / 1000}dtk, dihentikan]`; p.kill('SIGKILL'); }, timeoutMs) : null;
    signal?.addEventListener('abort', onAbort, { once: true });
    if (signal?.aborted) onAbort();
    p.stdout?.on('data', (d) => (out += d));
    p.stderr?.on('data', (d) => (out += d));
    p.on('error', (e) => {
      cleanup();
      if (signal?.aborted) return reject(abortError(signal));
      resolve({ code: -1, out: String(e) });
    });
    p.on('close', (code) => {
      cleanup();
      if (signal?.aborted) return reject(abortError(signal));
      resolve({ code, out });
    });
  });
}

export function parseArgs(argv) {
  const pos = [];
  const opt = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('-')) {
      const k = a.replace(/^-+/, '');
      const v = argv[i + 1] && !argv[i + 1].startsWith('-') ? argv[++i] : true;
      opt[k] = v;
    } else pos.push(a);
  }
  return { pos, opt };
}

export async function probe(file, { signal } = {}) {
  const r = await run('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,width,height,r_frame_rate,nb_frames,pix_fmt:format=duration', '-of', 'json', file], { signal });
  try { return JSON.parse(r.out); } catch { return null; }
}
