// Mode "api": memanggil langsung Anthropic Messages API (SDK @anthropic-ai/sdk, anthropic-version 2026-10-21 adalah default SDK).
//  1) GEN_MODEL (default claude-haiku-5-5) menulis brief.json + scene/index.html dari PROMPT.md + grid template referensi.
//  2) Engine preview → REVIEW_MODEL (default claude-opus-5-5) memeriksa preview.jpg di samping ref-sheet.jpg sesuai §12 Pemeriksaan Mandiri,
//     mengembalikan "OK" atau versi HTML perbaikan. Maksimal 2 putaran.
// Kunci diambil dari ANTHROPIC_API_KEY (kunci di aplikasi > env > .env, lihat config.mjs). Jangan pernah menulis kunci ke log/file.
// Kunci ditolak (401/403) → kembalikan { authError: true } agar jobs.mjs beralih ke Claude Code jika tersedia (seperti rewrite.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.mjs';
import { createLLM, llmReady, isAuthError, errText, textOf } from './llm.mjs';
import { preview } from '../engine/preview.mjs';
import { lintScene, syncLib } from '../engine/lib.mjs';
import { screenLang, screenTextCheck } from './prompt.mjs';

const API_NOTE = `

---
# Mode API (baca teliti, menggantikan langkah 4–7 di atas)
Anda tidak dapat menjalankan perintah. Sistem akan menjalankan pratinjau otomatis dan mengirim ulang gambar untuk putaran tinjauan.
Jawab TEPAT 2 blok kode, tanpa teks lain:
1. \`\`\`json … \`\`\` = isi brief.json
2. \`\`\`html … \`\`\` = SELURUH file scene/index.html (mandiri, sesuai AUTHORING).
Gambar terlampir adalah grid 4×4 frame dari video template referensi (kiri→kanan, atas→bawah, interval duration/16 detik) sebagai acuan gaya.`;

function img(file) {
  return { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: fs.readFileSync(file).toString('base64') } };
}
function block(text, lang) {
  const re = new RegExp('```' + lang + '\\s*\\n([\\s\\S]*?)\\n```', 'i');
  const m = text.match(re);
  if (m) return m[1];
  if (lang === 'html') { // blok terakhir terpotong / tidak tertutup
    const i = text.search(/```html\s*\n/i);
    if (i >= 0) return text.slice(text.indexOf('\n', i) + 1).replace(/```\s*$/, '');
    const d = text.indexOf('<!doctype html');
    if (d >= 0) return text.slice(d);
  }
  return null;
}

function abortError(signal) {
  if (signal?.reason instanceof Error) return signal.reason;
  const error = new Error('The operation was aborted');
  error.name = 'AbortError';
  return error;
}

/** Pesan galat kunci yang mudah dipahami (tanpa memuat kunci). */
export function authMessage(status, { claudeAvailable = false, provider = 'Anthropic' } = {}) {
  const what = status === 403
    ? `Kunci ${provider} tidak memiliki izin untuk model ini (galat 403).`
    : `Kunci ${provider} tidak valid atau telah dicabut (galat 401).`;
  const where = provider === 'Anthropic' ? ' (dapatkan di console.anthropic.com)' : '';
  const fix = claudeAvailable
    ? ' Claude Code tersedia: pilih "AI pembuat adegan: Claude Code" lalu coba lagi, atau buka "Pemeriksaan mesin" untuk menempel kunci baru.'
    : ` Buka "Pemeriksaan mesin" untuk menempel kunci baru${where}, atau pasang Claude Code agar tidak perlu kunci.`;
  return what + fix;
}

export async function runApi(job, dir, prompt, log, saveUsage = () => {}, { signal } = {}) {
  if (signal?.aborted) throw abortError(signal);
  if (!llmReady()) return { ok: false, error: 'AI via API belum dikonfigurasi (kunci / penyedia). Buka "Pemeriksaan mesin" untuk menempel kunci, atau pilih AI pembuat adegan: Claude Code.' };
  const llm = createLLM({ maxRetries: 2 }); // simpan client + kunci untuk proses ini (ganti kunci di tengah job tidak menandai salah kunci baru)
  // biaya: Anthropic resmi mengikuti daftar harga; penyedia lain hanya jika pengguna memasukkan harga, selain itu null = "tidak diketahui"
  const usage = { calls: [], inputTokens: 0, outputTokens: 0, costUSD: 0, ...(llm.official ? {} : { provider: llm.label }) };
  const record = (model, purpose, u) => {
    const c = llm.cost(model, u);
    usage.calls.push({ model, purpose, input_tokens: u.input_tokens, output_tokens: u.output_tokens,
      cache_read_input_tokens: u.cache_read_input_tokens || 0, cache_creation_input_tokens: u.cache_creation_input_tokens || 0, costUSD: c === null ? null : +c.toFixed(5) });
    usage.inputTokens += (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
    usage.outputTokens += u.output_tokens || 0;
    usage.costUSD = c === null || usage.costUSD === null ? null : +(usage.costUSD + c).toFixed(5);
    saveUsage(usage);
    const money = c === null ? 'biaya tidak diketahui' : `≈ $${c.toFixed(4)} (total $${usage.costUSD.toFixed(4)})`;
    log(`api ${purpose}: ${llm.official ? '' : llm.label + ' · '}${model} in ${u.input_tokens}+${u.cache_read_input_tokens || 0}c out ${u.output_tokens} ${money}`);
  };
  const call = async (model, purpose, content, maxTokens = 64000) => {
    const msg = await llm.message({ model, maxTokens, content, stream: true, signal });
    record(model, purpose, msg.usage);
    if (msg.stop_reason === 'refusal') throw new Error(`${model} menolak (${msg.stop_details?.category || 'tidak diketahui'})`);
    if (msg.stop_reason === 'max_tokens') log(`api ${purpose}: menyentuh max_tokens, keluaran mungkin terpotong`);
    return textOf(msg);
  };

  const refSheet = path.join(dir, 'ref-sheet.jpg');
  const hasRef = fs.existsSync(refSheet);
  const sceneDir = path.join(dir, 'scene');
  const writeScene = (html) => {
    fs.mkdirSync(sceneDir, { recursive: true });
    fs.writeFileSync(path.join(sceneDir, 'index.html'), html);
    syncLib(sceneDir);
    return lintScene(sceneDir, { restricted: !!job.restricted });
  };

  try {
    // ---- 1. buat adegan ----
    const genModel = llm.official ? job.model?.id || config.genModel() : llm.models.gen;
    log(`api: membuat adegan dengan ${genModel}`);
    const genContent = [...(hasRef ? [img(refSheet)] : []), { type: 'text', text: prompt + API_NOTE }];
    let text = await call(genModel, 'buat adegan', genContent);
    const brief = block(text, 'json');
    if (brief) fs.writeFileSync(path.join(dir, 'brief.json'), brief);
    let html = block(text, 'html');
    if (!html) return { ok: false, error: 'GEN_MODEL tidak mengembalikan blok ```html' };
    let lint = writeScene(html);
    if (lint.errors.length) { // 1 kali perbaikan galat pemeriksaan statis
      log('api: pemeriksaan statis gagal → meminta perbaikan: ' + lint.errors.join('; '));
      text = await call(genModel, 'perbaiki galat statis', [{ type: 'text', text: prompt + API_NOTE + '\n\n---\n# Kode yang baru Anda tulis ditolak oleh engine\nGalat:\n- ' + lint.errors.join('\n- ') + '\n\nVersi lama:\n```html\n' + html + '\n```\nKembalikan brief (```json) dan SELURUH html yang sudah diperbaiki (```html).' }]);
      html = block(text, 'html') || html;
      lint = writeScene(html);
      if (lint.errors.length) return { ok: false, error: 'adegan masih gagal pemeriksaan statis: ' + lint.errors.join('; ') };
    }

    // ---- 2. tinjau dengan gambar pratinjau, maksimal 2 putaran ----
    const reviewModel = llm.official ? config.reviewModel() : llm.models.review;
    const rounds = config.maxReviewRounds();
    for (let round = 1; round <= rounds; round++) {
      const pv = await preview(sceneDir, path.join(dir, 'preview.jpg'), log, { restricted: !!job.restricted, signal });
      if (!pv.ok) {
        log(`api: pratinjau gagal putaran ${round}: ${pv.errors.join('; ')}`);
      }
      const content = [
        { type: 'text', text: 'GAMBAR 1: preview.jpg — grid 4×4 frame dari adegan yang baru dibuat.' },
        ...(pv.ok ? [img(path.join(dir, 'preview.jpg'))] : []),
        ...(hasRef ? [{ type: 'text', text: 'GAMBAR 2: ref-sheet.jpg — grid 4×4 dari video template referensi.' }, img(refSheet)] : []),
        { type: 'text', text: prompt + `

---
# Tugas Anda sekarang: TINJAUAN (putaran ${round}/${rounds})
Adegan saat ini (scene/index.html):
\`\`\`html
${html}
\`\`\`
${pv.ok ? '' : 'Pratinjau TIDAK dapat dijalankan, galat: ' + pv.errors.join('; ') + '\n'}
Bandingkan GAMBAR 1 dengan GAMBAR 2 dan guidance. Jawab setiap pertanyaan §12 "Pemeriksaan Mandiri" (ya/tidak) + periksa: ${screenTextCheck(screenLang(job))}, tidak tumpang tindih, angka sesuai brief, tidak ada elemen keluar bingkai, kualitas sesuai template.
- Jika semua pertanyaan "ya" dan tidak ada kesalahan jelas: tulis daftar periksa lalu baris terakhir tepat: KẾT LUẬN: OK
- Jika ada kesalahan: tulis daftar periksa singkat, lalu kembalikan SELURUH index.html yang diperbaiki dalam 1 blok \`\`\`html. Pertahankan kontrak AUTHORING (VideoScene.define, ./lib, tanpa jaringan).` },
      ];
      const r = await call(reviewModel, `tinjauan putaran ${round}`, content);
      const fixed = block(r, 'html');
      const verdict = r.split('\n').filter((l) => /KẾT LUẬN/i.test(l)).pop() || '';
      log(`api: tinjauan putaran ${round}: ${fixed ? 'ada perbaikan' : verdict || 'tidak ada perbaikan'}`);
      fs.writeFileSync(path.join(dir, `review-${round}.md`), r.replace(/```html[\s\S]*?```/i, '```html\n(… html telah ditulis ke scene/index.html …)\n```'));
      if (!fixed || /KẾT LUẬN:\s*OK/i.test(r) && !fixed) break;
      const l2 = writeScene(fixed);
      if (l2.errors.length) {
        log('api: versi perbaikan gagal pemeriksaan statis, pertahankan versi sebelumnya: ' + l2.errors.join('; '));
        writeScene(html);
        break;
      }
      html = fixed;
    }
    return { ok: true, usage };
  } catch (e) {
    if (signal?.aborted) throw abortError(signal);
    if (isAuthError(e)) { // llm.mjs sudah mencatat kunci yang ditolak (Pemeriksaan mesin akan melaporkannya)
      return { ok: false, authError: true, status: e.status, provider: llm.label, error: authMessage(e.status, { provider: llm.label }), usage };
    }
    return { ok: false, error: errText(e), usage };
  }
}
