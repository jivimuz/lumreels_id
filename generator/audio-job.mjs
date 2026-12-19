// Ganti audio untuk video YANG SUDAH DIRENDER: campur audio baru sesuai {music, voice, sfx} lalu gabungkan ke visual lama.
// Dipakai bersama oleh CLI (`node cli.mjs audio`), REST (POST /api/jobs/:id/audio), dan MCP (set_audio).
//   out.mp4 selalu versi terbaru; versi sebelumnya dipindahkan ke versions/out-<n>.mp4 + versions/audio-<n>.json.
//   out.silent.mp4 = visual asli tanpa audio (dipertahankan).
// Belum ada narasi tapi suara dipilih → AI menulis 1–3 kalimat pendek dari brief.json/konten.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createLLM, isAuthError, errText, textOf } from './llm.mjs';
import { readJob, jobDir, guidancePath, logTo, exportOutput } from './jobs.mjs';
import { resolveRewriteEngine } from './rewrite.mjs';
import { probe } from '../engine/lib.mjs';
import { addAudio, loadAudioSpec, videoDuration } from '../engine/audio/mix.mjs';
import { normalizeAudioPrefs, applyAudioPrefs, styleFromGuidance, voiceEngine, detectLang } from '../engine/audio/prefs.mjs';

const AI_TIMEOUT_MS = 90_000;
const busy = new Set();

function saveJob(id, patch) {
  const f = path.join(jobDir(id), 'job.json');
  const cur = JSON.parse(fs.readFileSync(f, 'utf8'));
  Object.assign(cur, patch, { updatedAt: new Date().toISOString() });
  fs.writeFileSync(f, JSON.stringify(cur, null, 2));
  return cur;
}
const hasAudioStream = async (f) => !!(await probe(f))?.streams?.some((s) => !s.width);

/** Daftar versi: [{n, file, audio, createdAt, current?}] — versi saat ini (out.mp4) paling atas. */
export function listVersions(id) {
  const dir = jobDir(id), vd = path.join(dir, 'versions'), job = readJob(id) || {};
  const meta = job.audioVersions || [];
  const out = [];
  if (fs.existsSync(path.join(dir, 'out.mp4'))) out.push({ n: meta.length ? Math.max(...meta.map((m) => m.n)) + 1 : 1, file: 'out.mp4', current: true, audio: job.audio || null, createdAt: job.audioAt || job.updatedAt });
  for (const m of [...meta].sort((a, b) => b.n - a.n)) if (fs.existsSync(path.join(vd, `out-${m.n}.mp4`))) out.push({ ...m, file: `versions/out-${m.n}.mp4` });
  return out;
}

export function writeNarrationFallback(job, duration) {
  const text = String(job.content || job.topic || 'LumReels video').trim();
  let words = text.split(/\s+/);
  if (words.length < 6) {
    words = [...words, ...words, ...words, ...words, ...words, ...words];
  }
  const chunks = [];
  let current = [];
  for (const w of words) {
    current.push(w);
    if (current.length >= 10 || /[.!?]$/.test(w)) {
      chunks.push(current.join(' '));
      current = [];
    }
  }
  if (current.length) chunks.push(current.join(' '));
  const targetCount = Math.max(3, Math.ceil(duration / 8));
  const lines = [];
  for (let i = 0; i < targetCount; i++) {
    const chunk = chunks[i % chunks.length];
    const t = Number(((i * (duration - 3)) / Math.max(1, targetCount - 1 || 1)).toFixed(2));
    lines.push({ t: Math.min(duration - 1, Math.max(0, t)), text: chunk });
  }
  return lines;
}

/** Minta AI menulis narasi pendek sesuai penanda waktu. lang 'vi' | 'en' | 'id' (default: deteksi konten). Mengembalikan [{t, text}]. */
export async function writeNarration(job, spec, duration, { log = () => {}, lang = detectLang(job.content) } = {}) {
  const en = lang === 'en';
  const id = lang === 'id';
  const label = en ? 'BAHASA INGGRIS (English)' : id ? 'BAHASA INDONESIA' : 'BAHASA VIETNAM';
  const dir = jobDir(job.id);
  const brief = fs.existsSync(path.join(dir, 'brief.json')) ? fs.readFileSync(path.join(dir, 'brief.json'), 'utf8').slice(0, 6000) : '';
  const g = fs.existsSync(guidancePath(job.templateId)) ? fs.readFileSync(guidancePath(job.templateId), 'utf8') : '';
  const s9 = (g.match(/##\s*9\.[^\n]*\n([\s\S]*?)(\n##\s|$)/) || [])[1] || '';
  const marks = (spec?.sfx || []).map((s) => `${s.t}s ${s.name}`).join(', ');
  const minLines = Math.max(3, Math.ceil(duration / 8));
  const maxLines = Math.max(5, Math.ceil(duration / 5));
  const prompt = `Tulis NARASI ${label} untuk 1 video vertikal berdurasi ${duration.toFixed(1)} detik yang sudah dirender (jangan ubah visual).
Kembalikan TEPAT 1 blok JSON, tanpa teks lain: {"lines":[{"t":<detik mulai>,"text":"<kalimat>"}]}

Aturan:
- ${minLines} hingga ${maxLines} kalimat, disebar secara merata sepanjang ${duration.toFixed(1)} detik video (rata-rata 1 kalimat setiap 5–8 detik, jangan berhenti di awal atau menumpuk). Kecepatan baca ${en ? '~2,7 kata bahasa Inggris/detik' : id ? '~2,5 kata bahasa Indonesia/detik' : '~4,5 suku kata/detik'}: kalimat harus selesai dibaca sebelum "t" kalimat berikutnya dan sebelum detik ${(duration - 0.5).toFixed(1)}.
- **Gaya Manusiawi & Padat**: Tulis dengan gaya bahasa lisan yang natural, mengalir, hidup, dan profesional (seperti podcaster atau narator reel berpengalaman), hindari nada kaku atau robotik. Pastikan setiap kalimat padat informasi, bernilai, logis, dan saling menyambung dengan mulus tanpa pengulangan kata/kalimat yang monoton.
- Kalimat pertama mulai pada 0,1–0,6 dtk. Letakkan "t" tepat pada titik gerak utama (penanda efek suara: ${marks || 'tidak ada'}).
- Hanya gunakan ide, angka, dan nama brand yang ada di konten/brief; jangan mengarang angka. ${en ? 'Tulis dalam bahasa Inggris yang alami seperti penutur asli (terjemahkan maknanya jika sumber berbahasa lain), tulis angka dengan digit biasa ($5, 12%, 2024).' : id ? 'Tulis dalam Bahasa Indonesia yang alami (terjemahkan maknanya jika sumber berbahasa lain), tulis angka dengan digit biasa (Rp50.000, 12%, 2024).' : 'Tulis dengan angka digit biasa.'}
- Jika ada nama brand/CTA, sebutkan di kalimat terakhir.
${s9 ? `- Saran suara/narasi template: ${s9.trim().slice(0, 600)}` : ''}

Konten pengguna:
"""
${String(job.content || '').slice(0, 3000)}
"""
${brief ? `\nbrief.json (slot konten di layar):\n${brief}` : ''}`;
  const engine = resolveRewriteEngine();
  if (!engine) {
    log('narasi: AI belum dikonfigurasi, menggunakan pemecah teks otomatis.');
    return writeNarrationFallback(job, duration);
  }
  log(`narasi: meminta AI (${engine}) menulis…`);
  let text;
  try { text = engine === 'api' ? await viaApi(prompt) : await viaClaude(prompt); }
  catch (e) {
    const { findClaude } = await import('./claude.mjs');
    if (engine === 'api' && isAuthError(e) && findClaude()) {
      try { log(`narasi: galat API ${e.status}, beralih ke Claude Code`); text = await viaClaude(prompt); }
      catch { log('narasi: Claude Code gagal, menggunakan pemecah teks otomatis.'); return writeNarrationFallback(job, duration); }
    } else {
      log('narasi: Galat AI menulis narasi, menggunakan pemecah teks otomatis.');
      return writeNarrationFallback(job, duration);
    }
  }
  const m = text?.match(/\{[\s\S]*\}/);
  let lines;
  try { lines = JSON.parse(m?.[0] || '').lines; } catch {
    log('narasi: JSON AI tidak valid, menggunakan pemecah teks otomatis.');
    return writeNarrationFallback(job, duration);
  }
  lines = (Array.isArray(lines) ? lines : []).filter((l) => typeof l?.t === 'number' && String(l.text || '').trim())
    .map((l) => ({ t: Math.max(0, Math.min(duration - 0.5, +l.t.toFixed(2))), text: String(l.text).trim().slice(0, 200) }));
  if (!lines.length) return writeNarrationFallback(job, duration);
  return lines;
  return lines;
}
async function viaApi(prompt) {
  const llm = createLLM({ maxRetries: 1, timeoutMs: AI_TIMEOUT_MS });
  const msg = await llm.message({ model: llm.models.rewrite, maxTokens: 1000, content: prompt }); // Anthropic: REWRITE_MODEL || claude-haiku-5-5
  return textOf(msg);
}
async function viaClaude(prompt) {
  const { spawnClaude } = await import('./claude.mjs');
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'lumreels-voice-'));
  const args = ['-p', '--output-format', 'json', '--permission-mode', 'default', '--tools', '', '--setting-sources', 'project', '--strict-mcp-config', '--no-session-persistence', '--max-turns', '2'];
  return new Promise((resolve, reject) => {
    const p = spawnClaude(args, { cwd, windowsHide: true, env: (({ ANTHROPIC_API_KEY, ...e }) => e)(process.env) });
    let out = '';
    const timer = setTimeout(() => { p.kill(); reject(new Error('Claude Code melebihi batas waktu saat menulis narasi')); }, AI_TIMEOUT_MS);
    p.stdout.on('data', (d) => { out += d; });
    p.on('error', (e) => { clearTimeout(timer); reject(e); });
    p.on('close', (code) => {
      clearTimeout(timer); fs.rm(cwd, { recursive: true, force: true }, () => {});
      try { const r = JSON.parse(out.trim().split(/\r?\n/).pop()); if (code === 0 && !r.is_error) return resolve(String(r.result || '')); } catch { /* jatuh ke galat */ }
      reject(new Error(`claude keluar dengan kode ${code} saat menulis narasi`));
    });
    p.stdin.end(prompt);
  });
}

/**
 * Campur audio baru untuk job yang sudah dirender. prefs = {music, voice, sfx} (kosong → pertahankan job/audio.json saat ini).
 * Mengembalikan { ok, file, version, lufs, truePeak, warnings, voice, spec }.
 */
export async function reAudio(id, prefs, { log, exportOut = false } = {}) {
  const job = readJob(id);
  if (!job) throw new Error('Job tidak ditemukan ' + id);
  if (busy.has(id)) throw new Error('Job ini sedang mencampur audio, tunggu sampai selesai');
  busy.add(id);
  const L = log || logTo(job);
  saveJob(id, { audioStatus: 'mixing', audioError: null });
  try {
    const dir = jobDir(id), scene = path.join(dir, 'scene'), mp4 = path.join(dir, 'out.mp4'), silent = path.join(dir, 'out.silent.mp4');
    if (!fs.existsSync(mp4) && !fs.existsSync(silent)) throw new Error('Job belum dirender visualnya (belum ada out.mp4)');
    // out.mp4 belum beraudio = visual terbaru → jadikan out.silent.mp4
    const mp4HasAudio = fs.existsSync(mp4) && await hasAudioStream(mp4);
    if (fs.existsSync(mp4) && (!mp4HasAudio || !fs.existsSync(silent))) fs.copyFileSync(mp4, silent);

    const base = typeof job.audio === 'object' && job.audio ? job.audio : {};
    const p = normalizeAudioPrefs({ ...base, ...Object.fromEntries(Object.entries(prefs || {}).filter(([, v]) => v !== undefined)) });
    const fallbackStyle = styleFromGuidance(fs.existsSync(guidancePath(job.templateId)) ? fs.readFileSync(guidancePath(job.templateId), 'utf8') : '');
    const cur = loadAudioSpec(scene);
    let spec = applyAudioPrefs(cur, { ...p, fallbackStyle });
    const duration = await videoDuration(silent);
    const ve = p.voice !== 'none' && p.voice !== 'auto' ? voiceEngine(p.voice) : null;
    // suara berbeda bahasa dengan narasi yang ada → hapus narasi lama, minta AI menulis ulang
    if (ve && spec?.voice?.lines?.length && detectLang(spec.voice.lines.map((l) => l.text).join(' ')) !== ve.lang) {
      L(`narasi yang ada berbeda bahasa dengan suara "${p.voice}" (${ve.lang}), meminta AI menulis ulang`);
      spec = { ...spec, voice: null };
    }
    if (ve && !spec?.voice?.lines?.length) {
      const lines = await writeNarration(job, spec || cur, duration, { log: L, lang: ve.lang });
      spec = { ...(spec || { music: null, sfx: [] }), voice: { speaker: ve.speaker, engine: ve.engine, lines } };
      L(`narasi buatan AI: ${lines.map((l) => `${l.t}s "${l.text}"`).join(' | ')}`);
    }
    if (!spec) throw new Error('Tidak ada yang bisa dicampur (musik "none", efek suara mati, tanpa narasi)');

    // simpan versi lama (jika out.mp4 sudah beraudio)
    const versions = [...(job.audioVersions || [])];
    if (mp4HasAudio) {
      const vd = path.join(dir, 'versions'); fs.mkdirSync(vd, { recursive: true });
      const n = versions.length ? Math.max(...versions.map((v) => v.n)) + 1 : 1;
      fs.copyFileSync(mp4, path.join(vd, `out-${n}.mp4`));
      if (cur) fs.writeFileSync(path.join(vd, `audio-${n}.json`), JSON.stringify(cur, null, 2));
      versions.push({ n, audio: job.audio || null, createdAt: job.audioAt || job.updatedAt });
      L(`simpan versi lama: versions/out-${n}.mp4`);
    }
    fs.writeFileSync(path.join(scene, 'audio.json'), JSON.stringify(spec, null, 2));
    const res = await addAudio(scene, silent, mp4, { log: L, seedKey: id });
    saveJob(id, { audio: p, audioVersions: versions, audioAt: new Date().toISOString(), audioStatus: 'done' });
    if (exportOut) exportOutput(readJob(id), L);
    return { ...res, version: versions.length + 1, spec };
  } catch (e) {
    saveJob(id, { audioStatus: 'error', audioError: e.message });
    L('galat pencampuran audio: ' + e.message);
    throw e;
  } finally {
    busy.delete(id);
  }
}
export const audioBusy = (id) => busy.has(id);

/** Agent mengirim scene/audio.json (MCP submit_scene / REST). Validasi sebelum menulis; salah → lempar galat, pertahankan versi lama. */
export async function saveAudioSpec(id, spec) {
  const { validateAudioSpec } = await import('../engine/audio/mix.mjs');
  const obj = typeof spec === 'string' ? JSON.parse(spec) : spec;
  validateAudioSpec(obj);
  const f = path.join(jobDir(id), 'scene', 'audio.json');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(obj, null, 2));
  return f;
}
