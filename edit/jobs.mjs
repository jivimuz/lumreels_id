// Việc Edit video pakai chung cho REST (server), MCP và CLI: hồ sơ edits/<id>/job.json, tiến độ, hàng tunggu, dọn đĩa.
// Mỗi lúc chỉ 1 edit jalankan trên cả máy (khoá file edits/.edit.lock buat độc quyền "wx", có pid; khoá của proses
// đã chết được hapus dưới một khoá phụ lamang "wx" nên hai proses tidak dapat cùng hapus/cùng giữ).
import fs from 'node:fs';
import path from 'node:path';
import { EDITS, editDir, newEditId, editVideo, reviseEdit, manualEdit, STEPS, baseSig, cleanSig, CLEAN, manualStartStep } from './pipeline.mjs';
import { parseManual, manualView, applyPatch } from './manual.mjs';
import { isMusicName } from './studio-media.mjs';
import { LAYER, lookOf } from './captions-hf.mjs';
import { listStyles, loadStyle, parseNames, STYLES_DIR } from './planner.mjs';
import { setupStatus } from './env.mjs';
import { resolveEditStyle } from '../packs/registry.mjs';
import { probeSource } from './ingest.mjs';
import { redact } from '../server/logs.mjs';
import { withFrame, frameOf } from './edl.mjs';
import { normRatio } from '../engine/ratio.mjs';
import { brollView, BROLL_MODES } from './broll.mjs';

export { STEPS, EDITS, newEditId, editDir };
export const ID_RE = /^[\w-]{1,80}$/;
const LOCK = path.join(EDITS, '.edit.lock');
const BREAKER = path.join(EDITS, '.edit.lock.break');
const readJson = (f, d = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
export const pidAlive = (pid) => { if (!Number.isInteger(pid) || pid <= 0) return false; try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const jobFile = (id) => path.join(editDir(id), 'job.json');

/** Tên file MP4 terbaru (out.mp4 hoặc out-r<n>.mp4 sau mỗi lần ubah), null nếu belum ada. */
export function currentOut(id) {
  const st = readJson(path.join(editDir(id), 'state.json'), {});
  for (const f of [st.out, 'out.mp4']) if (f && /^out(-r\d{1,4})?\.mp4$/.test(f) && fs.existsSync(path.join(editDir(id), f))) return f;
  return null;
}

function writeJob(id, patch) {
  const cur = readJson(jobFile(id), {});
  const next = { ...cur, ...patch, id, updatedAt: new Date().toISOString() };
  fs.mkdirSync(editDir(id), { recursive: true });
  const tmp = jobFile(id) + `.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 1));
  fs.renameSync(tmp, jobFile(id));
  return next;
}

/**
 * Job "queued"/"running" mà proses giữ nó đã chết (CLI/MCP bị matikan, máy dimulai ulang) → tự chuyển sang
 * error (dựng pertama kali) hoặc done + reviseError (ubah, versi lama vẫn còn), kèm lý do. Gọi ở mọi lần baca.
 */
function reapIfDead(job) {
  if (!job || !['queued', 'running'].includes(job.status) || pidAlive(job.pid)) return job;
  const why = `bị ngắt giữa chừng (proses ${job.pid || '?'} đã matikan lúc "${job.step || 'tunggu lượt'}")`;
  if (['revise', 'manual'].includes(job.action) && currentOut(job.id)) return writeJob(job.id, { status: 'done', reviseError: why + ' — klik Render lại' });
  return writeJob(job.id, { status: 'error', error: why + ' — klik Dựng lại' });
}

export function readEditJob(id) {
  if (!ID_RE.test(String(id))) return null;
  return reapIfDead(readJson(jobFile(id)));
}

/** Ảnh minh hoạ dọc của từng kiểu (khung từ bản demo), server phục vụ ở /edit-styles/thumbs/<id>.webp. */
export const STYLE_THUMBS = path.join(STYLES_DIR, 'thumbs');
/** Clip demo pendek (5 s, không tiếng) cắt từ bản đã dựng (scripts/make-edit-style-demos.mjs), phục vụ ở /edit-styles/demos/<id>.mp4. */
export const STYLE_DEMOS = path.join(STYLES_DIR, 'demos');

/** Đoạn văn đầu của phần panduan (bỏ judul #): mô tả "kiểu này cho clip nào" tampilkan ở thư viện. */
const firstPara = (guide) => String(guide || '').replace(/\r\n/g, '\n').split(/\n\s*\n/).map((x) => x.trim()).find((x) => x && !x.startsWith('#')) || '';

/** Đặc điểm baca từ preset cho thẻ/detail ở thư viện (UI tự dịch nhãn): nhịp cắt, subtitle, zoom, đồ hoạ, panjang gợi ý, musik. */
export function styleTraits(s, about = '') {
  const c = s.captions || {}; const l = { ...lookOf(c.style), ...(s.look || {}) }; const z = s.zoom || {}; const g = s.graphics;
  const pause = Number(s.pause); const pm = (r) => (Array.isArray(r) && r.length === 2 ? r.map(Number) : null);
  // panjang gợi ý: "30–45 detik" trong đoạn mô tả, tidak ada thì theo target/maxSec của preset
  const m = /(\d{1,3})\s*[–-]\s*(\d{1,3})\s*detik/.exec(about);
  const len = m && Number(m[2]) >= 8 ? [Number(m[1]), Number(m[2])] : s.target || s.maxSec ? [Number(s.target || s.maxSec), Number(s.maxSec || s.target)] : null;
  return {
    pace: !Number.isFinite(pause) ? null : pause <= 0.25 ? 'fast' : pause <= 0.5 ? 'tidy' : 'slow',
    keepPauses: s.pauseKeep != null,
    capWords: Number.isInteger(c.maxWords) ? c.maxWords : null, capPos: ['lower', 'middle', 'upper'].includes(c.position) ? c.position : 'lower',
    capUpper: !!l.upper, karaoke: !!l.karaoke, ticker: !!l.box, quote: !!l.quote,
    zoomKind: ['punch', 'push'].includes(z.kind) ? z.kind : null, zoomPerMin: pm(z.perMinute),
    gfx: g ? (Array.isArray(g.types) && g.types.length ? g.types.map(String) : ['all']) : [], gfxPerMin: g ? pm(g.perMinute) : null,
    hook: !!s.hook?.pullToFront, len, music: typeof s.music?.default === 'string' ? s.music.default : null,
  };
}

/** Kiểu edit tersedia (cho UI/MCP): tên + tóm matikan VI/EN, ảnh minh hoạ (nếu có), màu nhấn, panjang default. */
export function editStyles() {
  return listStyles().map((id) => {
    const s = loadStyle(id);
    const builtin = (s.source || 'builtin') === 'builtin';
    // ảnh của gaya edit trong gói: packs/http.mjs phục vụ ở /pack-thumbs/<packId>/edit-style-<slug>.webp
    const r = builtin ? null : resolveEditStyle(id);
    const thumb = builtin ? (fs.existsSync(path.join(STYLE_THUMBS, `${id}.webp`)) ? `/edit-styles/thumbs/${id}.webp` : null)
      : r?.thumbFile ? `/pack-thumbs/${r.packId}/edit-style-${r.slug}.webp` : null;
    const demo = builtin && fs.existsSync(path.join(STYLE_DEMOS, `${id}.mp4`)) ? `/edit-styles/demos/${id}.mp4` : null;
    // gaya edit của gói: phần panduan đã bọc như data người lạ → chỉ pakai "about" trong preset (đã qua lint)
    const about = builtin ? firstPara(s.guide) : String(s.about || '');
    return {
      id, source: s.source || 'builtin', ...(r ? { packId: r.packId, restricted: true } : {}), order: builtin ? (s.order ?? 99) : 200 + (Number(s.order) || 0), name: s.name, nameEn: s.nameEn || s.name,
      summary: s.summary || s.guide.split('\n').find((l) => l.trim() && !l.startsWith('#')) || '', summaryEn: s.summaryEn || '',
      thumb, accent: s.graphics?.accent || s.look?.hi || null, target: s.target ?? null,
      fit: s.fit || '', fitEn: s.fitEn || '', about, aboutEn: s.aboutEn || '', demo, traits: styleTraits(s, about),
    };
  }).sort((a, b) => a.order - b.order);
}

/** Đã pasang đủ chưa (python, gói, model whisper, model mặt/người, font). UI tampilkan panduan pasang nếu chưa. */
export function editReady() {
  const st = setupStatus();
  return {
    ready: st.ready, missing: st.missing, setup: 'node edit/setup.mjs',
    note: st.ready ? '' : `Chưa pasang đủ phần Edit video (kurang: ${st.missing.join(', ')}). Cần Python 3.10–3.12, ~6 GB gồm whisper large-v3. Chạy trong folder LumReels: node edit/setup.mjs`,
  };
}

/** ffprobe ngay khi buat: video phải có hình + panjang > 0; musik phải có tiếng. Galat → throw (chưa jalankan whisper/LLM). */
export async function checkMedia(video, music) {
  let info;
  try { info = await probeSource(video); } catch (e) { throw new Error(`không baca được video (${path.basename(video)}): ${e.message}`); }
  if (!Number.isFinite(info.duration) || info.duration < 1) throw new Error('video terlalu pendek hoặc hỏng (dưới 1 detik)');
  if (!info.hasAudio) throw new Error('video tidak ada tiếng: cần tiếng nói để cắt và làm subtitle');
  if (info.duration > 30 * 60) throw new Error(`video panjang ${Math.round(info.duration / 60)} menit; maksimal 30 menit — video panjang hơn pakai tab "Cắt clip panjang" (cắt thành nhiều reel)`);
  if (music) await checkMusic(music);
  return info;
}

/** File musik phải có luồng tiếng baca được (ffprobe). Galat → throw. */
export async function checkMusic(music) {
  const { run } = await import('../engine/lib.mjs');
  const r = await run('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=codec_type:format=duration', '-of', 'json', music]);
  let j = null; try { j = JSON.parse(r.out); } catch { /* lewati */ }
  if (!j?.streams?.length) throw new Error(`file musik ${path.basename(music)} tidak ada tiếng hoặc hỏng`);
}

/**
 * Tạo hồ sơ edit (chưa jalankan). input: {id?, video, style, ratio? (9:16 · 16:9 · 4:3 · 3:4), music?, musicName?, content?, names?, draft?, llm?, sourceName?}
 * Kiểm gaya edit, file và ffprobe sebelum tulis job.json.
 */
export async function createEdit(input) {
  const id = input.id || newEditId();
  if (!ID_RE.test(id)) throw new Error('id tidak valid');
  const video = path.resolve(String(input.video || ''));
  if (!input.video || !fs.existsSync(video) || !fs.statSync(video).isFile()) throw new Error(`không thấy video ${input.video || ''}`);
  const style = String(input.style || 'sach-gon');
  if (!listStyles().includes(style)) throw new Error(`tidak ada gaya edit "${style}" (có: ${listStyles().join(', ')})`);
  const music = input.music ? path.resolve(String(input.music)) : null;
  if (music && (!fs.existsSync(music) || !fs.statSync(music).isFile())) throw new Error(`file tidak ditemukan musik ${input.music}`);
  let ratio;
  try { ratio = normRatio(input.ratio); } catch (e) { throw Object.assign(e, { code: 400 }); }
  const info = await checkMedia(video, music);
  const content = String(input.content || '').slice(0, 2000);
  const target = parseTarget(input.target);
  if (target && target >= info.duration) throw Object.assign(new Error(`--target ${target} s không pendek hơn video (${Math.round(info.duration)} s)`), { code: 400 });
  return writeJob(id, {
    status: 'queued', action: 'edit', step: null, stepIndex: -1, stepTotal: STEPS.length, pct: 0, note: '',
    source: video, sourceName: input.sourceName || path.basename(video), sourceSeconds: +info.duration.toFixed(2),
    style, ratio, music, musicName: input.musicName || (music ? path.basename(music) : null),
    content, names: parseNames(input.names), draft: !!input.draft, llm: input.llm === 'off' ? 'off' : 'on', target, noMusic: !music && !!input.noMusic,
    broll: parseBroll(input.broll),
    ...(input.keepAll ? { keepAll: true, reel: input.reel || null, script: String(input.script || '').slice(0, 4000), musicGainDb: Number.isFinite(input.musicGainDb) ? input.musicGainDb : null } : {}),
    // reel cắt từ clip panjang (edit/long.mjs): hồ sơ gốc, đoạn đã pilih trên file nguồn pendek, cách xử lý, bahasa
    ...(input.long ? { long: { id: String(input.long.id), cand: String(input.long.cand) } } : {}),
    ...(longRange(input.keepRange, info.duration) ? { keepRange: longRange(input.keepRange, info.duration) } : {}),
    ...(input.treat && typeof input.treat === 'object' ? { treat: input.treat } : {}),
    ...(['vi', 'en'].includes(input.lang) ? { lang: input.lang } : {}),
    createdAt: new Date().toISOString(), error: null, out: null, pid: process.pid,
  });
}

/** Mode b-roll: off (default) · mine (chỉ cảnh của tôi) · free (của tôi + cảnh miễn phí). Sai → throw 400. */
export function parseBroll(v) {
  if (v === undefined || v === null || v === '') return 'off';
  const s = String(v).trim().toLowerCase();
  const alias = { 'mine+free': 'free', all: 'free', none: 'off', tat: 'off' };
  const m = alias[s] || s;
  if (!BROLL_MODES.includes(m)) throw Object.assign(new Error('broll phải là off | mine | free'), { code: 400 });
  return m;
}

/** keepRange hợp lệ ({start, end} detik, 0 ≤ start < end ≤ panjang; head/tail opsional) hoặc null. */
function longRange(r, dur) {
  if (!r || typeof r !== 'object') return null;
  const s = Number(r.start); const e = Number(r.end);
  if (!Number.isFinite(s) || !Number.isFinite(e) || s < 0 || e <= s || e > dur + 0.5) return null;
  // head/tail: vài teks đầu/cuối theo lời chép clip panjang, để khớp mép theo konten (long-treat.mjs alignRange)
  const words = (x) => (Array.isArray(x) ? x.slice(0, 6).map((w) => String(w).slice(0, 40)).filter(Boolean) : []);
  const head = words(r.head); const tail = words(r.tail);
  return { start: +s.toFixed(3), end: +Math.min(e, dur).toFixed(3), ...(head.length ? { head } : {}), ...(tail.length ? { tail } : {}) };
}

/** --target (detik của short muốn ra): rỗng → null; số nguyên 15–180, salah → throw 400. */
export function parseTarget(v) {
  if (v === undefined || v === null || v === '' || v === false) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 15 || n > 180) throw Object.assign(new Error('target phải là số detik 15–180 (vd 45)'), { code: 400 });
  return Math.round(n);
}

// ---- khoá toàn máy ------------------------------------------------------------------------------------------------
function tryCreate(file, data) {
  try { fs.writeFileSync(file, data, { flag: 'wx' }); return true; } catch (e) { if (e.code === 'EEXIST') return false; throw e; }
}
/** Gỡ khoá của proses đã chết, dưới khoá phụ "wx" (chỉ 1 proses được hapus, và chỉ hapus benar khoá đã thấy là chết). */
function breakStaleLock(seen) {
  if (!tryCreate(BREAKER, JSON.stringify({ pid: process.pid, at: Date.now() }))) {
    const b = readJson(BREAKER);
    if (!b || (!pidAlive(b.pid) && Date.now() - (b.at || 0) > 5000)) { try { fs.unlinkSync(BREAKER); } catch { /* người khác vừa hapus */ } }
    return;
  }
  try {
    const again = readJson(LOCK);
    if (again && again.pid === seen.pid && again.at === seen.at && !pidAlive(again.pid)) fs.unlinkSync(LOCK);
  } catch { /* đã bị hapus */ } finally { try { fs.unlinkSync(BREAKER); } catch { /* lewati */ } }
}
export async function withLock(id, fn) {
  fs.mkdirSync(EDITS, { recursive: true });
  const me = { pid: process.pid, id, at: Date.now() };
  while (!tryCreate(LOCK, JSON.stringify(me))) {
    const cur = readJson(LOCK);
    if (cur && !pidAlive(cur.pid)) breakStaleLock(cur);
    else await new Promise((r) => setTimeout(r, 2000));
  }
  try { return await fn(); } finally {
    try { const cur = readJson(LOCK); if (cur?.pid === me.pid && cur?.at === me.at) fs.unlinkSync(LOCK); } catch { /* lewati */ }
  }
}
/** Edit đang chiếm khoá (nếu có). */
export function editLockHolder() { const cur = readJson(LOCK); return cur && pidAlive(cur.pid) ? cur : null; }

const onProgress = (id) => (p) => writeJob(id, { step: p.step, stepIndex: p.index, stepTotal: p.total, pct: p.pct, note: p.note || '' });

// ---- dọn đĩa ---------------------------------------------------------------------------------------------------------
/**
 * Xong 1 lượt (dù được hay galat): hapus file trung gian lớn, chỉ giữ nguồn, edl, out*, subtitle (index.html), log và
 * các JSON nhỏ (analisis, chép lời, mặt) để ubah bằng lời không phải analisis lại. Proxy dựng lại từ nguồn khi cần.
 * Giữ cho chỉnh tay: video nền (base.mp4), lớp teks trong suốt, bản trộn tiếng (audio/mix.wav) — chỉnh musik thì
 * chỉ trộn lại tiếng, chỉnh teks thì chỉ render lại lớp teks, không phải cắt lại nền.
 */
export function cleanupEdit(id) {
  const dir = editDir(id);
  let freed = 0;
  const rm = (rel) => {
    const f = path.join(dir, rel);
    try {
      const st = fs.statSync(f);
      freed += st.isDirectory() ? dirBytes(f) : st.size;
      fs.rmSync(f, { recursive: true, force: true });
    } catch { /* tidak ada */ }
  };
  for (const f of ['proxy.mov', 'base.words.json', 'base.face.json', path.join('captions', 'lib'), 'gfx-scene', 'qc.jpg', 'proxy.mov.part', 'preview-clean.v.mp4', 'preview-clean.part.mp4']) rm(f);
  for (const f of ['captions.webm', 'captions.mov', 'captions-png']) if (f !== LAYER.file) rm(f); // lớp teks format khác
  try { for (const f of fs.readdirSync(path.join(dir, 'audio'))) if (f !== 'mix.wav') rm(path.join('audio', f)); } catch { /* belum ada */ }
  try { for (const f of fs.readdirSync(dir)) if (/\.part\.mp4$|\.tmp$/.test(f)) rm(f); } catch { /* lewati */ }
  return freed;
}
function dirBytes(d) {
  let n = 0;
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const f = path.join(d, e.name);
    n += e.isDirectory() ? dirBytes(f) : fs.statSync(f).size;
  }
  return n;
}

/** Xoá hẳn 1 edit (folder edits/<id>). Đang jalankan → throw. */
export function deleteEdit(id) {
  if (!ID_RE.test(String(id))) throw new Error('id tidak valid');
  const job = readEditJob(id);
  if (!job) throw new Error('edit tidak ditemukan ' + id);
  if (['queued', 'running'].includes(job.status)) throw Object.assign(new Error('edit này sedang berjalan, tunggu xong rồi hapus'), { code: 409 });
  const dir = editDir(id);
  if (path.dirname(dir) !== EDITS) throw new Error('path lạ');
  fs.rmSync(dir, { recursive: true, force: true });
  return true;
}

// ---- jalankan ------------------------------------------------------------------------------------------------------------
/** Chạy dựng pertama kali (tunggu khoá). log: hàm in dòng (default im lặng). */
export async function runEditJob(id, { log = () => {} } = {}) {
  const job = readEditJob(id);
  if (!job) throw new Error('edit tidak ditemukan ' + id);
  writeJob(id, { status: 'queued', action: 'edit', error: null, pid: process.pid });
  return withLock(id, async () => {
    writeJob(id, { status: 'running', startedAt: new Date().toISOString(), pid: process.pid });
    let r;
    try {
      r = await editVideo(job.source, {
        id, style: job.style, ratio: job.ratio || '9:16', music: job.music, noMusic: !!job.noMusic, keepAll: !!job.keepAll, script: job.script, musicGainDb: job.musicGainDb, reel: job.reel, content: job.content, names: job.names, draft: job.draft, llm: job.llm, target: job.target, log, progress: onProgress(id),
        keepRange: job.keepRange || null, treat: job.treat || null, lang: job.lang || null, broll: job.broll || 'off',
      });
    } catch (e) { r = { ok: false, id, error: e.message }; }
    const freed = cleanupEdit(id);
    writeJob(id, r.ok ? { status: 'done', out: r.out, pct: 100, error: null, freedBytes: freed } : { status: 'error', error: r.error, freedBytes: freed });
    return r;
  });
}

/**
 * Sửa bằng lời rồi render lại. Kiểm đầu vào NGAY (throw đồng bộ: REST kembalikan 4xx), rồi kembalikan Promise jalankan nền.
 * Galat lúc jalankan thì versi lama vẫn giữ (status về done, tulis reviseError).
 */
export function reviseEditJob(id, instruction, { log = () => {} } = {}) {
  const job = readEditJob(id);
  if (!job) throw Object.assign(new Error('edit tidak ditemukan ' + id), { code: 404 });
  if (['queued', 'running'].includes(job.status)) throw Object.assign(new Error('edit này sedang berjalan, tunggu xong rồi ubah'), { code: 409 });
  if (!fs.existsSync(path.join(editDir(id), 'state.json'))) throw Object.assign(new Error('edit này chưa dựng xong pertama kali'), { code: 409 });
  const text = String(instruction || '').trim();
  if (!text) throw Object.assign(new Error('kurang lời ubah'), { code: 400 });
  if (text.length > 1000) throw Object.assign(new Error('lời ubah terlalu panjang (maksimal 1000 karakter)'), { code: 413 });
  writeJob(id, { status: 'queued', action: 'revise', instruction: text, reviseError: null, pid: process.pid });
  return withLock(id, async () => {
    writeJob(id, { status: 'running', startedAt: new Date().toISOString(), stepIndex: 2, pid: process.pid });
    let r;
    try { r = await reviseEdit(id, text, { log, progress: onProgress(id) }); } catch (e) { r = { ok: false, id, error: e.message }; }
    const freed = cleanupEdit(id);
    const hasOut = !!currentOut(id);
    writeJob(id, r.ok ? { status: 'done', out: r.out, pct: 100, reviseError: null, freedBytes: freed }
      : { status: hasOut ? 'done' : 'error', reviseError: r.error, error: hasOut ? null : r.error, freedBytes: freed });
    return r;
  });
}

/** Tên gốc của file musik unggah cho chỉnh tay: edits/<id>/uploads.json {music-up-<n>.<ext>: tên gốc}. */
export function musicUploads(id) { return readJson(path.join(editDir(id), 'uploads.json'), {}); }
export function addMusicUpload(id, file, name) {
  const all = musicUploads(id); all[file] = String(name || file).slice(0, 120);
  fs.writeFileSync(path.join(editDir(id), 'uploads.json'), JSON.stringify(all, null, 1));
  return all;
}

/**
 * Những gì chỉnh tay được (bảng subtitle, musik, suara, sfx, zoom, đồ hoạ) của bản saat ini. null nếu chưa dựng xong.
 * rev (số bản, 0 = versi asli out.mp4): lihat lại versi lama, chỉ baca (EDL lấy từ versions/edl-<rev+1>.json).
 * Kèm media cho Studio: video nền không teks (base.mp4, khi teks ký nền khớp EDL) để vẽ subtitle pratinjau, file musik, các bản.
 */
export function manualState(id, rev = null) {
  if (!ID_RE.test(String(id))) return null;
  const dir = editDir(id);
  const state = readJson(path.join(dir, 'state.json'));
  let edl = readJson(path.join(dir, 'edl.json'));
  if (!edl || !state) return null;
  const revs = state.revisions || [];
  const latest = revs.length;
  let n = latest;
  if (rev !== null && rev !== undefined && rev !== '') {
    n = Number(rev);
    if (!Number.isInteger(n) || n < 0 || n > latest) throw Object.assign(new Error(`tidak ada bản r${rev} (có r0–r${latest})`), { code: 404 });
    if (n < latest) {
      edl = readJson(path.join(dir, 'versions', `edl-${n + 1}.json`));
      if (!edl) throw Object.assign(new Error(`bản r${n} không còn EDL`), { code: 404 });
    }
  }
  const lookNames = Object.fromEntries(editStyles().map((s) => [s.id, { name: s.name, nameEn: s.nameEn }]));
  const v = withFrame(edl, () => manualView(edl, state, { lookNames, uploads: musicUploads(id) })); // khung của bản đang lihat
  const has = (f) => fs.existsSync(path.join(dir, f));
  const stamp = (f) => { try { return Math.round(fs.statSync(path.join(dir, f)).mtimeMs); } catch { return 0; } };
  const url = (f) => `/edits/${id}/${f}?v=${stamp(f)}`;
  const outOf = (k) => (k === 0 ? 'out.mp4' : revs[k - 1]?.out);
  const sig = readJson(path.join(dir, 'render.sig.json'), {});
  const baseOk = n === latest && has('base.mp4') && sig.base === baseSig(edl, state.draft);
  const cleanOk = n === latest && has(CLEAN) && sig.clean === cleanSig(edl);
  const mf = edl.music?.file && path.dirname(path.resolve(edl.music.file)) === path.resolve(dir) && isMusicName(path.basename(edl.music.file)) ? path.basename(edl.music.file) : null;
  v.rev = n; v.latest = latest; v.readOnly = n !== latest;
  const job = readEditJob(id);
  v.reel = job?.reel || null; v.keepAll = !!job?.keepAll;
  v.broll = brollView(edl, id, dir); v.brollMode = job?.broll || 'off';
  v.media = {
    out: outOf(n) && has(outOf(n)) ? url(outOf(n)) : null, outName: outOf(n) || null,
    base: baseOk ? url('base.mp4') : null, clean: cleanOk ? url(CLEAN) : null, music: mf && has(mf) ? url(mf) : null, musicFile: mf && has(mf) ? mf : null,
  };
  // khung mặt bản ra (lumedit faces, mỗi 0,25 s): tâm zoom pratinjau bằng CSS (như lumedit Zooms: tâm đầu lúc zoom mulai)
  const fo = readJson(path.join(dir, 'faces-out.json'));
  v.faces = fo && Array.isArray(fo.boxes) ? { step: fo.step || 0.25, boxes: fo.boxes.map(([tt, b]) => [+Number(tt).toFixed(2), Array.isArray(b) ? b.map((x) => Math.round(x)) : null]) } : null;
  v.versions = [{ n: 0, out: has('out.mp4') ? 'out.mp4' : null }, ...revs.map((r) => ({ n: r.n, out: r.out && has(r.out) ? r.out : null, manual: !!r.manual, instruction: r.instruction || '', at: r.at || null }))];
  return v;
}

/**
 * Chỉnh tay rồi dựng lại phần diperlukan. Kiểm đầu vào NGAY (schema chặt; throw đồng bộ → REST 4xx), rồi jalankan nền.
 * Galat lúc jalankan thì versi lama vẫn giữ (status về done, tulis reviseError).
 */
export function manualEditJob(id, body, { log = () => {} } = {}) {
  const job = readEditJob(id);
  if (!job) throw Object.assign(new Error('edit tidak ditemukan ' + id), { code: 404 });
  if (['queued', 'running'].includes(job.status)) throw Object.assign(new Error('edit này sedang berjalan, tunggu xong rồi chỉnh'), { code: 409 });
  if (!fs.existsSync(path.join(editDir(id), 'state.json')) || !currentOut(id)) throw Object.assign(new Error('edit này chưa dựng xong pertama kali'), { code: 409 });
  const patch = parseManual(body);
  // thử áp lên EDL saat ini ngay (zoom/đồ hoạ tidak ada, dòng đè nhau, bản nháp, không đổi gì…) → 4xx đồng bộ, không xếp hàng
  const dir = editDir(id);
  const st = readJson(path.join(dir, 'state.json'), {});
  let style = null; try { style = loadStyle(st.style); } catch { /* kiểu telah dihapus */ }
  const cur = readJson(path.join(dir, 'edl.json'));
  const ap = withFrame(patch.ratio || cur, () => applyPatch(cur, st, patch, { dir, style, uploads: musicUploads(id) }));
  const from = manualStartStep(dir, ap.edl, st.draft);
  writeJob(id, { status: 'queued', action: 'manual', instruction: null, reviseError: null, pid: process.pid, stepFrom: from, stepIndex: from, step: STEPS[from], pct: 0 });
  return withLock(id, async () => {
    writeJob(id, { status: 'running', startedAt: new Date().toISOString(), stepIndex: from, step: STEPS[from], pct: 0, pid: process.pid });
    let r;
    try { r = await manualEdit(id, patch, { log, progress: onProgress(id), uploads: musicUploads(id) }); } catch (e) { r = { ok: false, id, error: e.message }; }
    const freed = cleanupEdit(id);
    const hasOut = !!currentOut(id);
    writeJob(id, r.ok ? { status: 'done', out: r.out, pct: 100, reviseError: null, freedBytes: freed }
      : { status: hasOut ? 'done' : 'error', reviseError: r.error, error: hasOut ? null : r.error, freedBytes: freed });
    return r;
  });
}

/** Hồ sơ lengkap cho UI/MCP: status, tiến độ, link file, teks LLM đã ubah, các lần ubah, log cuối. */
export function editView(id, { withLog = true, urlBase = `/edits/${id}` } = {}) {
  const job = readEditJob(id);
  if (!job) return null;
  const dir = editDir(id);
  const has = (f) => fs.existsSync(path.join(dir, f));
  const result = readJson(path.join(dir, 'result.json'), {});
  const state = readJson(path.join(dir, 'state.json'), {});
  const stamp = (f) => { try { return Math.round(fs.statSync(path.join(dir, f)).mtimeMs); } catch { return 0; } };
  const outName = currentOut(id);
  const v = {
    ...job,
    ratio: (() => { try { return frameOf(readJson(path.join(dir, 'edl.json')) || job.ratio || '9:16').ratio; } catch { return job.ratio || '9:16'; } })(),
    styleName: (() => { try { return loadStyle(job.style).name; } catch { return job.style; } })(),
    steps: STEPS,
    fixes: result.checks?.fixes || [],
    revisions: (state.revisions || []).map((r) => ({ ...r, url: r.out && /^out-r\d{1,4}\.mp4$/.test(r.out) && has(r.out) ? `${urlBase}/${r.out}?v=${stamp(r.out)}` : null })),
    originalUrl: has('out.mp4') ? `${urlBase}/out.mp4?v=${stamp('out.mp4')}` : null,
    checks: result.checks || null,
    timings: result.timings || null,
    warnings: result.warnings || [],
    links: {
      out: outName ? `${urlBase}/${outName}?v=${stamp(outName)}` : null,
      preview: has('preview.jpg') ? `${urlBase}/preview.jpg?v=${stamp('preview.jpg')}` : null,
      previewFinal: has('preview-final.jpg') ? `${urlBase}/preview-final.jpg?v=${stamp('preview-final.jpg')}` : null,
      edl: has('edl.json') ? `${urlBase}/edl.json` : null,
    },
    files: { dir, out: outName ? path.join(dir, outName) : null, edl: has('edl.json') ? path.join(dir, 'edl.json') : null },
  };
  if (v.error) v.error = redact(v.error);
  if (v.reviseError) v.reviseError = redact(v.reviseError);
  if (withLog) {
    try { v.log = fs.readFileSync(path.join(dir, 'log.txt'), 'utf8').trim().split(/\r?\n/).slice(-40); } catch { v.log = []; }
  }
  return v;
}

export function listEdits(limit = 50) {
  if (!fs.existsSync(EDITS)) return [];
  return fs.readdirSync(EDITS).filter((d) => ID_RE.test(d) && fs.existsSync(jobFile(d)))
    .sort().reverse().slice(0, limit).map((id) => editView(id, { withLog: false })).filter(Boolean);
}

/** Server khởi động: quét mọi edit để job của proses đã chết được chuyển status (readEditJob tự làm). */
export function markStaleEdits() { listEdits(500); }
