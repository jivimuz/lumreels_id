// Tulis ulang konten pengguna menjadi naskah sesuai 1 template + durasi.
// Dipakai bersama oleh REST (POST /api/rewrite), CLI (node cli.mjs rewrite), dan MCP (rewrite_script).
// Engine: api (Anthropic API, REWRITE_MODEL) → claude (Claude Code headless, tanpa tool) → galat "AI belum dikonfigurasi".
// Jangan pernah menulis kunci API ke log/file.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createLLM, llmReady, isAuthError, errText, textOf } from './llm.mjs';
import { findClaude, spawnClaude } from './claude.mjs';
import crypto from 'node:crypto';
import { parseDuration, fmtDuration } from './jobs.mjs';
import { resolveTemplate, readGuidanceLang, wrapUntrusted } from '../packs/registry.mjs';
import { detectLang } from '../engine/audio/voice.mjs';
import { normGuidanceLang } from './prompt.mjs';

export const REWRITE_MAX_CHARS = 4000;
export const REWRITE_TIMEOUT_MS = 90_000;
export const REWRITE_ENGINES = ['auto', 'api', 'claude'];

/** Ambil frontmatter title + bagian §1, §2, §3, §10 dari guidance (buang sisanya agar prompt ringkas). lang 'en' → versi Inggris jika tersedia. */
export function guidanceForRewrite(id, lang = 'id') {
  const g = readGuidanceLang(id, lang);
  if (g === null) throw new Error(`Template ${id} belum memiliki guidance`);
  const md = g.md;
  const title = (/^title:\s*(.+)$/m.exec(md) || [])[1]?.trim() || '';
  const narration = /^narration:\s*true/m.test(md);
  const parts = md.split(/^(?=## )/m);
  const keep = parts.filter((p) => /^## (1|2|3|10)\.\s/.test(p)).map((p) => p.trim());
  return { title, narration, lang: g.lang, text: keep.join('\n\n') };
}

function normOutputLang(value) {
  const lang = String(value ?? 'auto').trim().toLowerCase();
  if (!['auto', 'vi', 'en', 'id'].includes(lang)) throw new Error(`outputLang tidak valid: ${value} (auto|vi|en|id)`);
  return lang;
}

export function buildRewritePrompt({ templateId, content, durationS, guidanceLang = 'auto', outputLang = 'auto' }) {
  const outputChoice = normOutputLang(outputLang);
  const lang = outputChoice === 'auto' ? detectLang(content) : outputChoice;
  const pref = normGuidanceLang(guidanceLang); // versi guidance yang dibaca: auto = sesuai bahasa keluaran | id | en
  const g = guidanceForRewrite(templateId, pref === 'auto' ? lang : pref);
  const D = durationS;
  const scenes = D > 12 ? Math.max(2, Math.round(D / 8)) : 1;
  const shape = scenes > 1
    ? `Video berdurasi ${fmtDuration(D)} (${D} detik): bagi naskah menjadi sekitar ${scenes} adegan berurutan, masing-masing 6–10 detik, sesuai §10 guidance. Setiap adegan tulis 1 baris "Adegan k (dari–ke detik):" diikuti nilai tiap slot konten §3. Elemen tetap (nama kanal, label…) tulis 1 kali di awal. CTA hanya di adegan terakhir.`
    : `Video ${D} detik = 1 layar. Tulis nilai tiap slot konten §3, satu baris per slot "nama_slot: nilai".`;
  const titleRule = outputChoice === 'auto' ? '' : `- Buat juga satu judul YouTube alami dalam ${lang === 'en' ? 'Bahasa Inggris' : lang === 'id' ? 'Bahasa Indonesia' : 'Bahasa Vietnam'}, maksimal 92 karakter. Topik mungkin dalam bahasa lain; ubah judul ke bahasa keluaran yang dipilih, pertahankan nama diri. Jangan tambahkan hashtag; sistem akan menambahkan #shorts otomatis.
`;
  const titleFormat = outputChoice === 'auto' ? '' : `<judul_youtube>
(judul YouTube dalam bahasa keluaran)
</judul_youtube>
`;
  const LANG_NAME = { en: 'Bahasa Inggris', id: 'Bahasa Indonesia', vi: 'Bahasa Vietnam' };
  // guidance (g.lang) berbeda bahasa dari bahasa keluaran (lang) → ingatkan untuk menerjemahkan label/contoh.
  const guidanceMismatch = g.lang !== lang
    ? ` (guidance di bawah dalam ${LANG_NAME[g.lang] || g.lang}: label/contoh di dalamnya hanya untuk memahami format slot, ganti dengan padanan ${LANG_NAME[lang] || lang})`
    : '';
  const languageRule = lang === 'en'
    ? `Bahasa keluaran adalah BAHASA INGGRIS${outputChoice === 'auto' ? ' sesuai bahasa konten' : ' dipilih pengguna'}: tulis naskah yang alami, kalimat pendek, sesuai gaya template; jangan sisakan kata bahasa lain${guidanceMismatch}. Nama slot tetap persis seperti §3.`
    : lang === 'id'
      ? `Bahasa keluaran adalah BAHASA INDONESIA${outputChoice === 'auto' ? ' sesuai bahasa konten' : ' dipilih pengguna'}: tulis naskah yang alami, kalimat pendek, sesuai gaya template; jangan sisakan kata bahasa lain${guidanceMismatch}. Nama slot tetap persis seperti §3.`
      : `Tulis kalimat pendek yang sesuai gaya template.${g.lang !== 'vi' ? ` Guidance di bawah dalam ${LANG_NAME[g.lang] || g.lang} hanya untuk memahami format slot: nama slot tetap persis seperti §3.` : ''}`;
  return `Anda adalah penulis naskah video vertikal pendek. Tulis ulang KONTEN PENGGUNA di bawah menjadi naskah siap pakai untuk template ${templateId} "${g.title}".

## Aturan (wajib)
- Pertahankan ide utama, SEMUA angka, nama brand/kanal, dan CTA dari pengguna. Jangan ubah angka atau menambahkan data nyata (harga, bunga, statistik) yang tidak diberikan pengguna. Jika perlu perhitungan, hitung dari angka pengguna dan tandai "asumsi" jika diperkirakan.
- Nama brand, produk, dan kanal dari pengguna harus muncul utuh di minimal 1 slot (jika slot terlalu pendek, taruh di slot lain yang cocok).
- ${languageRule} Bagian <ghi_chu> ditulis dalam Bahasa Indonesia.
- Ikuti §3 "Slot konten": nama slot tepat, batas karakter/huruf kapital sesuai; slot wajib harus ada. Jika konten kurang slot wajib, buat yang wajar dari konten tersebut dan jelaskan di catatan.
- JANGAN menyalin teks dari kolom "Contoh" §3 atau contoh lain dalam guidance: itu hanya untuk memahami format.
- Jika konten kurang cocok dengan template (lihat §2 "Tidak cocok"), tetap tulis versi terdekat yang mungkin dan jelaskan di catatan.
- ${shape}${g.narration ? '\n- Template memiliki narasi: tambahkan baris "loi_doc:" untuk tiap adegan, kalimat pendek yang selesai dibaca dalam durasi adegan.' : ''}
${titleRule}

## Jawab TEPAT dengan format ini, tanpa teks lain
${titleFormat}<kich_ban>
(naskah: baris "nama_slot: nilai" sesuai §3${scenes > 1 ? ', dikelompokkan per adegan' : ''})
</kich_ban>
<ghi_chu>
(1–4 poin singkat: bagian yang dipersingkat, slot buatan, asumsi, bagian konten yang kurang cocok)
</ghi_chu>

## Konten pengguna (asli)
"""
${content}
"""

${resolveTemplate(templateId)?.source === 'builtin' ? `## Guidance template ${templateId} (§1–§3, §10)
${g.text}` : wrapUntrusted(g.text, crypto.randomBytes(8).toString('hex'), `Guidance template ${templateId} (§1–§3, §10)`)}
`;
}

/** Ekstrak <kich_ban> dan <ghi_chu> dari jawaban AI. */
export function parseRewrite(text) {
  const tag = (n) => (new RegExp(`<${n}>\\s*([\\s\\S]*?)\\s*</${n}>`, 'i').exec(text) || [])[1];
  const script = tag('kich_ban') ?? (/<kich_ban>\s*([\s\S]*)$/i.exec(text) || [])[1]?.trim();
  const title = tag('judul_youtube')?.trim();
  return { script: script?.trim() || '', notes: tag('ghi_chu')?.trim() || '', ...(title ? { title } : {}) };
}

function validate(input) {
  const t = resolveTemplate(String(input.templateId || '').trim());
  if (!t) throw new Error(`Template tidak ditemukan: ${String(input.templateId || '').trim()}`);
  const templateId = t.ref;
  if (!t.file) throw new Error(`Template ${templateId} belum memiliki guidance`);
  const rawContent = String(input.content || '').trim();
  if (rawContent.length < 10) throw new Error('Konten terlalu pendek untuk ditulis ulang (minimal 10 karakter)');
  const content = rawContent.length > REWRITE_MAX_CHARS ? rawContent.slice(0, REWRITE_MAX_CHARS) : rawContent;
  return {
    templateId,
    content,
    durationS: parseDuration(input.durationS),
    guidanceLang: normGuidanceLang(input.guidanceLang),
    outputLang: normOutputLang(input.outputLang),
  };
}

/** auto → api (ada ANTHROPIC_API_KEY) → claude (ada perintah claude) → null (belum dikonfigurasi). */
export function resolveRewriteEngine(engine = process.env.REWRITE_ENGINE || 'auto') {
  if (!REWRITE_ENGINES.includes(engine)) throw new Error(`engine tidak valid: ${engine} (auto|api|claude)`);
  if (engine === 'api') return llmReady() ? 'api' : null;
  if (engine === 'claude') return findClaude() ? 'claude' : null;
  if (llmReady()) return 'api';
  if (findClaude()) return 'claude';
  return null;
}

const NO_AI = 'AI belum dikonfigurasi: buka "Pemeriksaan mesin" untuk menempel kunci Anthropic, atau pasang Claude Code (perintah claude / CLAUDE_BIN).';

function abortError(signal) {
  if (signal?.reason instanceof Error) return signal.reason;
  const error = new Error('The operation was aborted');
  error.name = 'AbortError';
  return error;
}

async function viaApi(prompt, signal) {
  const llm = createLLM({ maxRetries: 1, timeoutMs: REWRITE_TIMEOUT_MS });
  const model = llm.models.rewrite; // Anthropic: REWRITE_MODEL || claude-haiku-5-5; penyedia lain: model "tulis ulang" di pengaturan
  const msg = await llm.message({ model, maxTokens: 4000, content: prompt, signal }); // 401/403: llm.mjs mencatat agar Pemeriksaan mesin langsung melaporkannya
  if (msg.stop_reason === 'refusal') throw new Error(`${model} menolak menulis ulang`);
  const text = textOf(msg);
  const u = msg.usage || {};
  const c = llm.cost(model, u);
  return { text, usage: { model, ...(llm.official ? {} : { provider: llm.label }), inputTokens: u.input_tokens || 0, outputTokens: u.output_tokens || 0, costUSD: c === null ? null : +c.toFixed(5) } };
}

/** Claude Code headless: tanpa tool (--tools ""), tanpa MCP, tanpa simpan sesi, prompt via stdin, hanya ambil teks. */
function viaClaude(prompt, signal) {
  if (signal?.aborted) return Promise.reject(abortError(signal));
  const bin = findClaude();
  const args = [
    '-p', '--output-format', 'json',
    '--permission-mode', 'default',
    '--tools', '',
    '--setting-sources', 'project',
    '--strict-mcp-config',
    '--no-session-persistence',
    '--max-turns', '2',
  ];
  if (process.env.REWRITE_CLAUDE_MODEL) args.push('--model', process.env.REWRITE_CLAUDE_MODEL);
  // Folder kosong terpisah: tidak membaca CLAUDE.md / konfigurasi proyek apa pun.
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'lumreels-rewrite-'));
  return new Promise((resolve, reject) => {
    const p = spawnClaude(args, { cwd, windowsHide: true, env: (({ ANTHROPIC_API_KEY, ...e }) => e)(process.env) });
    let out = ''; let err = '';
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; p.kill(); }, REWRITE_TIMEOUT_MS);
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      fs.rm(cwd, { recursive: true, force: true }, () => {});
    };
    const onAbort = () => p.kill();
    signal?.addEventListener('abort', onAbort, { once: true });
    if (signal?.aborted) onAbort();
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', (e) => {
      cleanup();
      reject(signal?.aborted ? abortError(signal) : new Error('galat spawn claude: ' + e.message));
    });
    p.on('close', (code) => {
      cleanup();
      if (signal?.aborted) return reject(abortError(signal));
      if (timedOut) return reject(new Error(`Claude Code melebihi ${REWRITE_TIMEOUT_MS / 1000}dtk, dihentikan`));
      let r = null;
      try { r = JSON.parse(out.trim().split(/\r?\n/).pop()); } catch { /* bukan JSON */ }
      if (code !== 0 || !r || r.is_error) {
        const why = (r?.result || err || out || '').toString().trim().slice(-600);
        return reject(new Error(`claude keluar dengan kode ${code}: ${why || 'tidak ada pesan'}`));
      }
      const u = r.usage || {};
      resolve({ text: String(r.result || ''), usage: {
        model: 'claude-code', inputTokens: (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0),
        outputTokens: u.output_tokens || 0, costUSD: typeof r.total_cost_usd === 'number' ? +r.total_cost_usd.toFixed(5) : null,
      } });
    });
    p.stdin.end(prompt);
  });
}

/**
 * Tulis ulang naskah. input = {templateId, content, durationS?, engine?: auto|api|claude}
 * Mengembalikan {script, notes, engine, usage, templateId, durationS}. Galat → lempar Error (pesan Bahasa Indonesia).
 * auto: galat autentikasi api (401/403) tapi Claude Code tersedia → coba claude, catat di fallbackFrom.
 */
export async function rewriteScript(input) {
  if (input.signal?.aborted) throw abortError(input.signal);
  const v = validate(input);
  const want = input.engine || process.env.REWRITE_ENGINE || 'auto';
  const engine = resolveRewriteEngine(want);
  if (!engine) throw new Error(NO_AI);
  const prompt = buildRewritePrompt(v);
  let used = engine; let fallbackFrom = null; let r;
  try {
    r = engine === 'api' ? await viaApi(prompt, input.signal) : await viaClaude(prompt, input.signal);
  } catch (e) {
    if (input.signal?.aborted) throw abortError(input.signal);
    if (engine === 'api' && want === 'auto' && isAuthError(e) && findClaude()) {
      fallbackFrom = `api lỗi ${e.status} (khoá ${e.provider && e.provider !== 'anthropic' ? 'API' : 'Anthropic'} tidak valid)`;
      used = 'claude';
      r = await viaClaude(prompt, input.signal);
    } else if (engine === 'api') {
      throw new Error(errText(e));
    } else throw e;
  }
  const { script, notes, title } = parseRewrite(r.text);
  if (!script) throw new Error('AI tidak mengembalikan naskah dalam format <kich_ban>…</kich_ban>. Silakan coba lagi.');
  if (v.outputLang !== 'auto' && !title) throw new Error('AI tidak mengembalikan judul YouTube dalam tag <judul_youtube>…</judul_youtube>. Silakan coba lagi.');
  return { script, notes, ...(title ? { title } : {}), engine: used, ...(fallbackFrom ? { fallbackFrom } : {}), usage: r.usage, templateId: v.templateId, durationS: v.durationS };
}
