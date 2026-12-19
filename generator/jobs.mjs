// Penyimpanan job + pipeline: buat job → (jadwal) → buat adegan (api | claude | manual) → pratinjau → render → salin ke OUTPUT_DIR.
// Dipakai bersama oleh CLI, server REST, dan server MCP.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { config, resolveModel } from './config.mjs';
import { buildPrompt, pickGuidance, normGuidanceLang } from './prompt.mjs';
import { runClaude, findClaude } from './claude.mjs';
import { runApi, authMessage } from './api.mjs';
import { llmReady, llmKnownRejected } from './llm.mjs';
import { preview } from '../engine/preview.mjs';
import { render } from '../engine/render.mjs';
import { lintScene, syncLib } from '../engine/lib.mjs';
import { normalizeAudioPrefs, applyAudioPrefs, styleFromGuidance, voiceEngine } from '../engine/audio/prefs.mjs';
import { loadAudioSpec } from '../engine/audio/mix.mjs';
import { writeNarration } from './audio-job.mjs';
import { isRestrictedSource } from '../engine/sandbox.mjs';
import { resolveTemplate, readGuidance } from '../packs/registry.mjs';
import { normRatio, dimsOf } from '../engine/ratio.mjs';

export const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const JOBS = path.join(ROOT, 'jobs');
export const TEMPLATES = path.join(ROOT, 'templates');

// Status: scheduled → queued → generating → (waiting_agent) → previewing → rendering → done | error | cancelled
export const STATUS = ['scheduled', 'queued', 'generating', 'waiting_agent', 'previewing', 'rendering', 'done', 'error', 'cancelled'];
// Mode: auto (api → claude → manual) | api | claude | manual (= agent: agent eksternal menulis adegan sendiri)
export const MODES = ['auto', 'api', 'claude', 'manual'];

/** Katalog template publik: [{id, name, blurb, category, genre, technique[], difficulty, narration}]. */
export function loadCatalog() {
  return JSON.parse(fs.readFileSync(path.join(TEMPLATES, 'catalog.json'), 'utf8'));
}
/** Grid 4×4 video referensi (hanya tersedia jika tools/fetch_refs.py sudah dijalankan). */
export function refSheetPath(id) { return path.join(TEMPLATES, 'ref', id, 'sheet.jpg'); }
/** Nama gaya template saat ini. id = referensi (bawaan atau paket). */
export function templateName(id) {
  try { return resolveTemplate(id)?.meta.name || null; } catch { return null; }
}
/** File guidance template (lewat packs/registry.mjs: bawaan atau paket terpasang). */
export function guidancePath(id) {
  const t = resolveTemplate(id);
  return t?.file || path.join(TEMPLATES, 'guidance', `${id}.md`);
}
export function hasGuidance(id) { return !!resolveTemplate(id)?.file; }

/** Folder job, cegah path traversal: id hanya huruf/angka/_/-, harus di dalam jobs/. */
export function jobDir(id) {
  if (typeof id !== 'string' || !/^[\w-]{1,80}$/.test(id)) throw new Error('jobId tidak valid');
  const d = path.resolve(JOBS, id);
  if (path.dirname(d) !== path.resolve(JOBS)) throw new Error('jobId tidak valid');
  return d;
}
const jobFile = (id) => path.join(jobDir(id), 'job.json');

export function readJob(id) {
  try { return JSON.parse(fs.readFileSync(jobFile(id), 'utf8')); } catch { return null; }
}
function writeJob(job) {
  job.updatedAt = new Date().toISOString();
  fs.writeFileSync(jobFile(job.id), JSON.stringify(job, null, 2));
  return job;
}
export function listJobs() {
  if (!fs.existsSync(JOBS)) return [];
  return fs.readdirSync(JOBS).filter((d) => /^[\w-]+$/.test(d)).map(readJob).filter(Boolean)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}
export function logTo(job) {
  const f = path.join(jobDir(job.id), 'log.txt');
  return (line) => fs.appendFileSync(f, `[${new Date().toISOString().slice(11, 19)}] ${line}\n`);
}
export function readLog(id, max = 200) {
  try { return fs.readFileSync(path.join(jobDir(id), 'log.txt'), 'utf8').split('\n').filter(Boolean).slice(-max); } catch { return []; }
}
export function updateJob(id, patch) {
  const cur = readJob(id);
  if (!cur) return null;
  Object.assign(cur, patch);
  return writeJob(cur);
}
function setStatus(job, status, extra = {}) {
  const cur = readJob(job.id) || job;
  Object.assign(cur, extra, { status });
  if (status !== 'error') delete cur.error;
  writeJob(cur);
  logTo(cur)(`status → ${status}${extra.error ? ': ' + extra.error : ''}`);
  return cur;
}

/** Konversi string waktu (ISO atau "2026-11-28T07:00" = waktu lokal) menjadi ISO UTC. */
export function parseRunAt(v) {
  if (v === undefined || v === null || v === '') return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw new Error(`Waktu jadwal tidak dapat dipahami: ${v} (gunakan format 2026-11-28T07:00)`);
  return d.toISOString();
}

// Durasi: 3 detik → 10 menit. Menerima detik (8, 90) atau string "90", "90s", "1:30", "10:00".
export const MIN_DURATION_S = 3;
export const MAX_DURATION_S = 600;
/** Ubah durasi menjadi detik bulat. Kosong → default (8). Salah format / di luar 3 dtk–10 mnt → galat. */
export function parseDuration(v, fallback = 8) {
  if (v === undefined || v === null || v === '') return fallback;
  let s;
  if (typeof v === 'number') s = v;
  else {
    const t = String(v).trim().toLowerCase().replace(/\s+/g, '');
    let m;
    if ((m = /^(\d{1,4})(?:s|giây|giay)?$/.exec(t))) s = Number(m[1]);
    else if ((m = /^(\d{1,2}):([0-5]\d)$/.exec(t))) s = Number(m[1]) * 60 + Number(m[2]);
    else if ((m = /^(\d{1,2})(?:m|p|phút|phut)$/.exec(t))) s = Number(m[1]) * 60;
    else throw new Error(`Durasi tidak dipahami: "${v}" (ketik detik seperti 90, atau menit:detik seperti 1:30)`);
  }
  if (!Number.isFinite(s)) throw new Error(`Durasi tidak valid: ${v}`);
  s = Math.round(s);
  if (s < MIN_DURATION_S || s > MAX_DURATION_S) throw new Error(`Durasi ${s} dtk di luar batas ${MIN_DURATION_S} detik – 10 menit`);
  return s;
}
/** 90 → "1:30"; 8 → "8s". */
export function fmtDuration(s) {
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Tạo job. input = {templateId, content, durationS=8, aspect='9:16' (| ratio: 9:16 · 16:9 · 4:3 · 3:4), mode, runAt?, source?, guidanceLang?: auto|id|en} */
export function createJob(input) {
  const raw = String(input.templateId || '').trim();
  const t = resolveTemplate(raw);
  if (!t) throw new Error(`Template tidak ditemukan: ${raw}`);
  const templateId = t.ref;
  if (!t.file) throw new Error(`Template ${templateId} belum memiliki guidance`);
  const tpl = { name: t.meta.name, technique: t.meta.technique };
  const content = String(input.content || '').trim().slice(0, 4000);
  if (!content) throw new Error('Konten wajib diisi');
  const durationS = parseDuration(input.durationS);
  const aspect = normRatio(input.aspect ?? input.ratio);
  const { width, height } = dimsOf(aspect);
  let mode = input.mode === 'agent' ? 'manual' : (input.mode || 'manual');
  if (!MODES.includes(mode)) throw new Error(`Mode tidak valid: ${mode} (auto|api|claude|manual|agent)`);
  const runAt = parseRunAt(input.runAt);
  const audio = normalizeAudioPrefs(input.audio); // {music, voice, sfx} — xem engine/audio/prefs.mjs
  const guidanceLang = normGuidanceLang(input.guidanceLang); // versi guidance yang dibaca AI: auto (sesuai bahasa konten) | id | en
  const model = resolveModel(input.model, tpl.technique); // auto → Opus (3D/shader) | Sonnet (2D)
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(2, 14);
  // template paket: id mengandung "." dan "/" → id job memakai 6 hex awal sha256(id)
  const tag = t.source === 'builtin' ? templateId : 'p' + crypto.createHash('sha256').update(templateId).digest('hex').slice(0, 6);
  const id = `${stamp}-${tag}-${crypto.randomBytes(2).toString('hex')}`;
  const dir = path.join(JOBS, id);
  fs.mkdirSync(path.join(dir, 'scene'), { recursive: true });
  const sheet = t.source === 'builtin' ? refSheetPath(templateId) : null; // L10: jangan kirim gambar dari paket ke AI
  const hasRef = !!sheet && fs.existsSync(sheet);
  if (hasRef) fs.copyFileSync(sheet, path.join(dir, 'ref-sheet.jpg'));
  const job = {
    id, templateId, templateTitle: tpl.name, templateSource: t.source, ...(t.packId ? { packId: t.packId } : {}), restricted: isRestrictedSource(t.source),
    content, durationS, aspect, width, height, mode, hasRef, audio, model, guidanceLang,
    status: runAt && new Date(runAt) > new Date() ? 'scheduled' : 'queued',
    runAt, source: input.source || 'api', createdAt: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(dir, 'PROMPT.md'), buildPrompt(job));
  writeJob(job);
  const gl = pickGuidance(job);
  logTo(job)(`tạo job: mẫu ${templateId} "${tpl.name}", ${durationS}s, khung ${aspect} (${width}×${height}), chế độ ${mode}, model ${model.alias} (${model.why})${runAt ? ', hẹn ' + runAt : ''} (từ ${job.source}); chữ trên màn ${gl?.screen}, guidance bản ${gl?.lang}${guidanceLang !== 'auto' ? ` (người dùng chọn ${guidanceLang}${gl?.lang !== guidanceLang ? ', mẫu chưa có bản này' : ''})` : ''}`);
  return job;
}

/** Maksimal jumlah template dalam 1 batch. */
export const MAX_BATCH = 12;
/** "009,45, 062" | ['009', 45] → ['009','045','062'] (hapus duplikat, jaga urutan). */
export function parseTemplateIds(v) {
  const raw = Array.isArray(v) ? v : String(v ?? '').split(/[\s,;]+/);
  const ids = [];
  for (const x of raw) {
    const s = String(x ?? '').trim();
    if (!s) continue;
    const id = /^\d{1,3}$/.test(s) ? s.padStart(3, '0') : s;
    if (!ids.includes(id)) ids.push(id);
  }
  return ids;
}
/**
 * Validasi seluruh batch SEBELUM membuat job (1 salah tolak semua): id harus ada di katalog + memiliki guidance,
 * dan field umum harus valid. Mengembalikan daftar id yang sudah dinormalisasi.
 */
export function validateBatch(input) {
  const ids = parseTemplateIds(input.templateIds);
  if (!ids.length) throw new Error('templateIds kosong (pilih minimal 1 template)');
  if (ids.length > MAX_BATCH) throw new Error(`Maksimal ${MAX_BATCH} template per batch (saat ini ${ids.length})`);
  const cat = new Map(ids.map((id) => [id, resolveTemplate(id)]).filter(([, t]) => t).map(([id, t]) => [id, { technique: t.meta.technique, file: t.file }]));
  const unknown = ids.filter((id) => !cat.has(id));
  const noGuide = ids.filter((id) => cat.has(id) && !cat.get(id).file);
  if (unknown.length || noGuide.length) {
    const parts = [];
    if (unknown.length) parts.push(`template tidak ditemukan: ${unknown.join(', ')}`);
    if (noGuide.length) parts.push(`template ${noGuide.join(', ')} belum memiliki guidance`);
    const err = new Error(`Seluruh batch ditolak: ${parts.join('; ')}`);
    err.badIds = [...unknown, ...noGuide];
    throw err;
  }
  const content = String(input.content || '').trim().slice(0, 4000);
  if (!content) throw new Error('Konten wajib diisi');
  parseDuration(input.durationS);
  normRatio(input.aspect ?? input.ratio);
  const mode = input.mode === 'agent' ? 'manual' : (input.mode || 'manual');
  if (!MODES.includes(mode)) throw new Error(`Mode tidak valid: ${mode} (auto|api|claude|manual|agent)`);
  parseRunAt(input.runAt);
  normGuidanceLang(input.guidanceLang);
  normalizeAudioPrefs(input.audio && typeof input.audio === 'object' ? { ...input.audio } : input.audio);
  for (const id of ids) resolveModel(input.model, cat.get(id).technique);
  return ids;
}
/** Buat 1 job untuk tiap template. Validasi dulu (validateBatch). Mengembalikan array job. */
export function createJobs(input) {
  const ids = validateBatch(input);
  const { templateIds: _ignored, ...common } = input;
  return ids.map((templateId) => createJob({ ...common, templateId }));
}

/** Ukuran bingkai job (job lama tanpa aspect → 9:16). */
export function jobDims(job) { return dimsOf(job?.aspect || '9:16'); }

/** Apakah job berjalan dalam mode terkunci (L1–L4): template non-bawaan selalu terkunci; bawaan mengikuti LUMREELS_RESTRICT. */
export function jobRestricted(job) {
  return isRestrictedSource(job?.templateSource || 'builtin');
}

/** auto → api (Anthropic atau penyedia lain di llm.mjs) → claude → manual. */
export function resolveMode(mode) {
  if (mode !== 'auto') return mode;
  // kunci diketahui salah (401/403) tapi Claude Code tersedia → langsung pakai Claude Code
  if (llmReady() && !(llmKnownRejected() && findClaude())) return 'api';
  if (findClaude()) return 'claude';
  return 'manual';
}

/** Batas waktu Claude Code membuat adegan: 25 menit, video panjang +5 menit per menit video (maks 90 menit). */
function claudeTimeoutMs(durationS = 8) {
  return Math.min(90, 25 + Math.ceil(Math.max(0, durationS - 60) / 60) * 5) * 60 * 1000;
}

/** Ambil kunci eksekusi 1 job (cegah 2 proses berjalan bersamaan). */
function claim(id) {
  const f = path.join(jobDir(id), '.claim');
  for (let i = 0; i < 2; i++) {
    try { fs.writeFileSync(f, String(process.pid), { flag: 'wx' }); return true; } catch { /* sudah dipegang proses lain */ }
    try { // pemilik kunci sudah mati → ambil alih lalu coba ulang
      const pid = Number(fs.readFileSync(f, 'utf8'));
      let alive = false;
      try { process.kill(pid, 0); alive = true; } catch (e) { alive = e.code === 'EPERM'; }
      if (alive) return false;
      fs.rmSync(f, { force: true });
    } catch { return false; }
  }
  return false;
}
/** Apakah ada proses aktif yang menjalankan job ini. */
export function jobActive(id) {
  try {
    const pid = Number(fs.readFileSync(path.join(jobDir(id), '.claim'), 'utf8'));
    try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
  } catch { return false; }
}
/** Hapus job yang tidak berjalan. MP4 yang sudah disalin ke folder ekspor tidak terpengaruh. */
export function deleteJob(id) {
  const job = readJob(id);
  if (!job) throw Object.assign(new Error('job not found'), { code: 404 });
  if (jobActive(id) || ['queued', 'generating', 'previewing', 'rendering'].includes(job.status)) {
    throw Object.assign(new Error('job is running; wait for it to finish before deleting it'), { code: 409 });
  }
  if (!['scheduled', 'waiting_agent', 'done', 'error', 'cancelled'].includes(job.status)) {
    throw Object.assign(new Error('job cannot be deleted in its current state'), { code: 409 });
  }
  const dir = jobDir(id);
  if (path.dirname(dir) !== path.resolve(JOBS)) throw new Error('invalid job path');
  fs.rmSync(dir, { recursive: true, force: true });
  return true;
}
function release(id) { try { fs.rmSync(path.join(jobDir(id), '.claim'), { force: true }); } catch { /* abaikan */ } }

/** Jalankan job: buat adegan sesuai mode lalu render; manual → berhenti di waiting_agent; belum waktunya → tetap scheduled. */
export async function runJob(id, { force = false, signal, onProgress } = {}) {
  let job = readJob(id);
  if (!job) throw new Error('Job tidak ditemukan: ' + id);
  if (signal?.aborted) return setStatus(job, 'cancelled');
  if (job.status === 'scheduled' && !force && job.runAt && new Date(job.runAt) > new Date()) return job;
  const engine = resolveMode(job.mode);
  if (engine === 'manual') {
    // Agent sudah mengirim adegan lebih awal → langsung render saat waktunya tiba.
    if (job.runAt && fs.existsSync(path.join(jobDir(id), 'scene', 'index.html'))) {
      try { return await renderJob(id, { signal, onProgress }); }
      catch (e) {
        if (signal?.aborted || e?.name === 'AbortError') return setStatus(readJob(id) || job, 'cancelled');
        throw e;
      }
    }
    return setStatus(job, 'waiting_agent', { engine });
  }
  if (!claim(id)) return readJob(id);
  try {
    const restricted = jobRestricted(job);
    job = setStatus(job, 'generating', { engine, restricted });
    onProgress?.({ stage: 'scenes', percent: 20 });
    const log = logTo(job);
    const prompt = fs.readFileSync(path.join(jobDir(id), 'PROMPT.md'), 'utf8');
    const viaClaude = () => runClaude(jobDir(id), prompt, log, { timeoutMs: claudeTimeoutMs(job.durationS), model: job.model?.alias || job.model?.id, restricted, signal }); // Claude Code nhận alias (opus/sonnet/haiku = bản mới nhất)
    let r = engine === 'api' ? await runApi(job, jobDir(id), prompt, log, (usage) => updateJob(id, { usage }), { signal }) : await viaClaude();
    if (signal?.aborted) return setStatus(readJob(id) || job, 'cancelled');
    if (!r.ok && r.authError) {
      // Kunci salah/dicabut (401/403): mode Otomatis + Claude Code tersedia → alihkan ke Claude Code
      const claudeOk = !!findClaude();
      if (job.mode === 'auto' && claudeOk) {
        log(`galat api ${r.status} (kunci ${r.provider || 'Anthropic'} tidak valid) → beralih ke Claude Code`);
        job = setStatus(readJob(id), 'generating', { engine: 'claude', fallbackFrom: `galat api ${r.status}` });
        r = await viaClaude();
      } else r = { ...r, error: authMessage(r.status, { claudeAvailable: claudeOk, provider: r.provider || 'Anthropic' }) };
    }
    if (!r.ok) return setStatus(job, 'error', { error: r.error });
    onProgress?.({ stage: 'preview', percent: 35 });
    return await renderJob(id, { claimed: true, signal, onProgress });
  } catch (e) {
    if (signal?.aborted || e?.name === 'AbortError') return setStatus(readJob(id) || job, 'cancelled');
    throw e;
  } finally {
    release(id);
  }
}

/** Jalankan job terjadwal yang sudah jatuh tempo secara berurutan. */
export async function runDue({ log = () => {} } = {}) {
  const now = new Date();
  const due = listJobs().filter((j) => j.status === 'scheduled' && j.runAt && new Date(j.runAt) <= now)
    .sort((a, b) => (a.runAt < b.runAt ? -1 : 1));
  const done = [];
  for (const j of due) {
    log(`menjalankan job terjadwal ${j.id} (${j.runAt})`);
    const r = await runJob(j.id, { force: true });
    done.push({ id: j.id, status: r.status, error: r.error });
  }
  return done;
}
export function dueJobs() {
  const now = new Date();
  return listJobs().filter((j) => j.status === 'scheduled' && j.runAt && new Date(j.runAt) <= now);
}

/** Agent eksternal mengirim adegan: tulis scene/index.html, periksa statis. Galat → pertahankan versi lama. */
export function submitScene(id, html, brief) {
  const job = readJob(id);
  if (!job) throw new Error('Job tidak ditemukan: ' + id);
  if (typeof html !== 'string' || html.length < 50) throw new Error('html kosong');
  if (html.length > 2_000_000) throw new Error('html terlalu besar (> 2 MB)');
  const sceneDir = path.join(jobDir(id), 'scene');
  fs.mkdirSync(sceneDir, { recursive: true });
  const file = path.join(sceneDir, 'index.html');
  const prev = fs.existsSync(file) ? fs.readFileSync(file) : null;
  fs.writeFileSync(file, html);
  syncLib(sceneDir);
  const lint = lintScene(sceneDir, { restricted: jobRestricted(job), expect: jobDims(job) });
  if (lint.errors.length) {
    if (prev) fs.writeFileSync(file, prev); else fs.rmSync(file);
    return { ok: false, errors: lint.errors, warnings: lint.warnings };
  }
  if (brief !== undefined && brief !== null) {
    const text = typeof brief === 'string' ? brief : JSON.stringify(brief, null, 2);
    fs.writeFileSync(path.join(jobDir(id), 'brief.json'), text);
  }
  logTo(job)(`menerima scene/index.html (${html.length} karakter)${lint.warnings.length ? ', peringatan: ' + lint.warnings.join('; ') : ''}`);
  return { ok: true, errors: [], warnings: lint.warnings, meta: lint.meta };
}

/** Hanya pratinjau (tanpa render). */
export async function previewJob(id, { signal } = {}) {
  const job = readJob(id);
  if (!job) throw new Error('Job tidak ditemukan: ' + id);
  const dir = jobDir(id);
  if (!fs.existsSync(path.join(dir, 'scene', 'index.html'))) return { ok: false, errors: ['scene/index.html belum ada'] };
  return preview(path.join(dir, 'scene'), path.join(dir, 'preview.jpg'), logTo(job), { restricted: jobRestricted(job), expect: jobDims(job), signal });
}

/** Pratinjau + render job yang sudah memiliki scene/index.html. */
export async function renderJob(id, { quality = 'looks', audio, claimed = false, signal, onProgress } = {}) {
  let job = readJob(id);
  if (!job) throw new Error('Job tidak ditemukan: ' + id);
  if (!claimed && !claim(id)) return job;
  try {
    const dir = jobDir(id);
    const log = logTo(job);
    if (!fs.existsSync(path.join(dir, 'scene', 'index.html'))) return setStatus(job, 'error', { error: 'scene/index.html belum ada' });
    const restricted = jobRestricted(job);
    job = setStatus(job, 'previewing');
    onProgress?.({ stage: 'preview', percent: 35 });
    const pv = await preview(path.join(dir, 'scene'), path.join(dir, 'preview.jpg'), log, { restricted, expect: jobDims(job), signal });
    if (!pv.ok) return setStatus(job, 'error', { error: pv.errors.join('; ') });
    job = setStatus(job, 'rendering');
    onProgress?.({ stage: 'rendering', percent: 40, renderPercent: 0 });
    // job.audio: string = file audio langsung (lama); object = opsi {music, voice, sfx} untuk scene/audio.json
    const audioFile = audio || (typeof job.audio === 'string' ? path.join(dir, job.audio) : undefined);
    // paket sudah dihapus: guidance tidak tersedia → lewati fallbackStyle
    const g = readGuidance(job.templateId);
    const lang = job.outputLang || 'id';
    const defaultSpk = lang === 'en' ? 'edge:en-US-AvaMultilingualNeural' : 'edge:id-ID-ArdiNeural';
    const audioPrefs = job.audio && typeof job.audio === 'object' ? { ...job.audio, fallbackVoice: defaultSpk, ...(g ? { fallbackStyle: styleFromGuidance(g) } : {}) } : undefined;

    try {
      let spec = null;
      try { spec = loadAudioSpec(path.join(dir, 'scene')); } catch { /* belum ada */ }
      const applied = applyAudioPrefs(spec, audioPrefs);
      const voicePref = audioPrefs?.voice;
      const lang = job.outputLang || 'id';
      const defaultSpk = lang === 'en' ? 'edge:en-US-AvaMultilingualNeural' : 'edge:id-ID-ArdiNeural';
      const spk = voicePref && voicePref !== 'none' ? (voicePref === 'auto' ? defaultSpk : voicePref) : null;
      const ve = spk ? voiceEngine(spk) : null;
      if (ve && (!applied || !applied.voice?.lines?.length)) {
        log('narasi: membuat narasi otomatis…');
        const duration = job.durationS || 30;
        const lines = await writeNarration(job, applied, duration, { log, lang: ve.lang || lang });
        const finalSpec = { ...(applied || { music: null, sfx: [] }), voice: { speaker: ve.speaker, engine: ve.engine, lines } };
        fs.mkdirSync(path.join(dir, 'scene'), { recursive: true });
        fs.writeFileSync(path.join(dir, 'scene', 'audio.json'), JSON.stringify(finalSpec, null, 2));
      }
    } catch (e) {
      log('PERINGATAN penulisan narasi otomatis: ' + e.message);
    }

    const rr = await render(path.join(dir, 'scene'), path.join(dir, 'out.mp4'), {
      quality,
      audio: audioFile,
      audioPrefs,
      log,
      restricted,
      expect: jobDims(job),
      signal,
      onProgress: (renderPercent) => onProgress?.({
        stage: 'rendering',
        percent: 40 + Math.round(Math.min(100, Math.max(0, Number(renderPercent) || 0)) * 0.55),
        renderPercent,
      }),
    });
    if (!rr.ok) return setStatus(job, 'error', { error: rr.errors.join('; ') });
    onProgress?.({ stage: 'finalizing', percent: 98, renderPercent: 100 });
    const v = rr.probe?.streams?.find((s) => s.width) || {};
    const output = { mp4: 'out.mp4', preview: 'preview.jpg', width: v.width, height: v.height, fps: v.r_frame_rate, duration: Number(rr.probe?.format?.duration) };
    const exported = exportOutput(job, log);
    if (exported) output.exported = exported;
    return setStatus(job, 'done', { output });
  } finally {
    if (!claimed) release(id);
  }
}

function slugify(s, max = 40) {
  return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max).replace(/-+$/, '') || 'video';
}
function localDate(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Salin out.mp4 ke OUTPUT_DIR (mis. folder Google Drive). Jika kosong → lewati. */
export function exportOutput(job, log = () => {}) {
  const outDir = config.outputDir();
  if (!outDir) return null;
  try {
    fs.mkdirSync(outDir, { recursive: true });
    const base = `${localDate()}-${String(job.templateId).replace(/[^\w-]+/g, '-')}-${slugify(job.content)}`;
    let name = `${base}.mp4`;
    for (let i = 2; fs.existsSync(path.join(outDir, name)); i++) name = `${base}-${i}.mp4`;
    fs.copyFileSync(path.join(jobDir(job.id), 'out.mp4'), path.join(outDir, name));
    log(`disalin ke OUTPUT_DIR: ${path.join(outDir, name)}`);
    return path.join(outDir, name);
  } catch (e) {
    log(`gagal menyalin ke OUTPUT_DIR: ${e.message}`);
    return null;
  }
}

/** Saat server mulai ulang: tandai job yang sedang berjalan tanpa pemilik sebagai error. Job terjadwal tetap dipertahankan. */
export function markStale() {
  for (const j of listJobs()) {
    if (!['queued', 'generating', 'previewing', 'rendering'].includes(j.status)) continue;
    const lock = path.join(jobDir(j.id), '.claim');
    if (fs.existsSync(lock)) {
      const pid = Number(fs.readFileSync(lock, 'utf8'));
      let alive = false;
      try { process.kill(pid, 0); alive = true; } catch { /* sudah berhenti */ }
      if (alive) continue;
      release(j.id);
    } else if (j.status === 'queued') continue; // queued tanpa pemilik: biarkan penjadwal menjalankannya lagi
    setStatus(j, 'error', { error: 'server dimulai ulang saat job sedang berjalan' });
  }
}

export function jobPaths(id) {
  const dir = jobDir(id);
  return { dir, scene: path.join(dir, 'scene'), sceneHtml: path.join(dir, 'scene', 'index.html'), mp4: path.join(dir, 'out.mp4'), preview: path.join(dir, 'preview.jpg'), prompt: path.join(dir, 'PROMPT.md') };
}
