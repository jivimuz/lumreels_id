#!/usr/bin/env node
// CLI untuk pengguna dan AI agent.
//   node cli.mjs make --template 009[,045,062] --content <file|teks> [--duration 8] [--ratio 9:16|16:9|4:3|3:4] [--mode manual|agent|claude|api|auto] [--at 2026-11-28T07:00] [--json]
//   node cli.mjs rewrite --template 009 --content <file|chuỗi> [--duration 30] [--engine auto|api|claude] [--json]
//   node cli.mjs run-due            (jalankan job terjadwal yang sudah waktunya — untuk Windows Task Scheduler)
//   node cli.mjs render <jobId> [--quality draft|looks|delivery] [--audio file]
//   node cli.mjs audio <jobId> [--export]   (campur + gabung audio sesuai scene/audio.json, tanpa render ulang visual)
//   node cli.mjs list [--json]
//   node cli.mjs show <jobId>
//   node cli.mjs templates [--json]
//   node cli.mjs edit <video> --style <id> [--music file] [--content "dặn tambah"] [--names "Lumfin, …"] [--target 45] [--draft] [--llm off] [--json]
//   node cli.mjs edit-revise <editId> "<lời ubah>" [--file f]   ·   edit-show <editId>   ·   edit-run <editId>   ·   edit-rm <editId>
//   node cli.mjs long <video|link YouTube> [--lang auto|vi|en] [--count 12] [--min 20] [--max 60] [--style <id>] [--ratio 9:16] [--has-captions] [--auto N]
//   node cli.mjs long-show <id> [--json]  ·  long-build <id> [--top 8 | --pick c07,c02] [--style <id>]  ·  long-find <id> [--instruction "…"]  ·  long-resume <id>  ·  long-rm <id>  ·  longs
//   node cli.mjs pack inspect|install|list|rm|export …   (paket template .lumpack, lihat: node cli.mjs pack)
//   node cli.mjs learn <video> --kind template --consent [--name "…"] [--from 0] [--note "…"] [--no-test] [--json]
//   node cli.mjs drafts [--json]  ·  draft-show <id>  ·  draft-save <id> --slug <slug> --name "…"  ·  draft-rm <id>
//   node cli.mjs voices [--json]   ·   voice-add <file> --name "Tên" --consent [--text "lời segmen mẫu"]   ·   voice-rename <id> "Tên"   ·   voice-rm <id>
import fs from 'node:fs';
import path from 'node:path';
import { createJob, createJobs, parseTemplateIds, MAX_BATCH, runJob, renderJob, runDue, listJobs, readJob, readLog, jobPaths, loadCatalog, hasGuidance, exportOutput } from './generator/jobs.mjs';
import { parseArgs, probe } from './engine/lib.mjs';
import { rewriteScript } from './generator/rewrite.mjs';

const [cmd, ...rest] = process.argv.slice(2);
const { pos, opt } = parseArgs(rest);
const out = (o) => console.log(opt.json ? JSON.stringify(o, null, 2) : o);
/** --music <style|auto|none> --voice <nama|auto|none> --no-sfx → {music, voice, sfx}; field kosong = undefined (pertahankan sebelumnya). */
const audioOpts = () => ({ music: opt.music === true ? undefined : opt.music, voice: opt.voice === true ? undefined : opt.voice, sfx: opt['no-sfx'] ? false : opt.sfx ? true : undefined });

function usage() {
  console.log(`LumReels CLI
  make --template <id>[,<id>…] --content <file|chuỗi> [--duration 8] [--ratio 9:16] [--mode manual|claude|api|auto] [--model auto|opus|sonnet|haiku] [--guidance-lang auto|vi|en] [--at <giờ>] [--json]
       --template 009,045,062 : nhiều template (maksimal ${MAX_BATCH}) → 1 job mỗi mẫu, cùng konten + opsional, jalankan lần lượt.
                                Kiểm hết trước: 1 id salah / belum ada guidance thì không buat job nào.
       --music <style|auto|none> --voice <tên suara|vc-…|auto|none> --no-sfx : audio (default auto, auto, có sfx)
                                vc-xxxxxxxx = suara nhân bản của bạn (lihat: node cli.mjs voices), chỉ baca tiếng Việt
       --duration: 3 detik → 10 menit, số detik (90) hoặc menit:detik (1:30, 10:00). Default 8.
       --ratio: rasio khung 9:16 (1080×1920, default) · 16:9 (1920×1080) · 4:3 (1440×1080) · 3:4 (1080×1440)
       --guidance-lang: bản panduan template AI baca. auto (default) = theo bahasa konten; en mà template chưa dịch → bản Việt.
                        Chữ trên video luôn theo bahasa konten.
       manual (default): tulis jobs/<id>/PROMPT.md, job ở status waiting_agent. Agent tulis
                          jobs/<id>/brief.json + scene/index.html rồi panggil: node cli.mjs render <id>
       claude: jalankan Claude Code headless sinh cảnh, rồi tự render.
       api: panggil Anthropic API (ANTHROPIC_API_KEY trong .env). auto: api → claude → manual.
       --at 2026-11-28T07:00 : hẹn giờ (giờ máy). Job ở status scheduled; server đang aktifkan tự jalankan,
                              hoặc Task Scheduler panggil: node cli.mjs run-due
  rewrite --template <id> --content <file|chuỗi> [--duration 8] [--engine auto|api|claude] [--guidance-lang auto|vi|en] [--json]
                       tulis lại konten thành naskah hợp template + durasi (in ra, không buat job)
  run-due              jalankan mọi job hẹn giờ đã tới giờ
  run <jobId>          jalankan trọn 1 job (sinh cảnh + render), lewati giờ hẹn
  render <jobId> [--quality draft|looks|delivery] [--audio file]   preview.jpg + out.mp4
                       (có scene/audio.json thì tự trộn musik + sfx + lời và ghép vào out.mp4)
  audio <jobId> [--music <style|auto|none>] [--voice <tên|auto|none>] [--no-sfx] [--export] [--json]
                       trộn tiếng baru theo scene/audio.json (+ opsional) và ghép vào hình đã dựng, KHÔNG render lại hình.
                       out.mp4 = versi baru nhất, versi lama → versions/out-<n>.mp4, hình không tiếng: out.silent.mp4.
                       Chọn suara mà belum ada lời baca → AI tulis lời pendek. --export: chép ra OUTPUT_DIR
  audio-options [--json]   style musik + suara baca có trên máy
  list [--json]        danh sách job
  show <jobId>         status + log + path
  templates [--json]   template nào sudah ada guidance (gốc + gói đã pasang; cột nguồn)
  pack inspect <file.lumpack> [--json]             periksa gói, in báo cáo, không pasang
  pack install <file.lumpack> [--yes] [--replace]  pasang (không --yes thì in báo cáo rồi tanya)
  pack list [--json]  ·  pack rm <packId>
  pack export --id <tac-gia.ten-goi> --name "…" --author "…" [--license CC-BY-4.0] [--version 1.0.0]
              [--provenance original|own-video|style-study] [--description "…"]
              --items <ref,ref…> | --all-templates | --all-styles | --mine   -o <file.lumpack>
                       ref: 009 · sach-gon · tac-gia.ten-goi/slug (tulis rõ template:… / style:… nếu duplikat)
                       Gói lạ jalankan ở mode khoá: AI chỉ baca/tulis trong folder job. Mẫu gói pakai: make --template tac-gia.ten-goi/slug
  edit <video> --style <id> [--ratio 9:16|16:9|4:3|3:4] [--music file] [--content "dặn tambah"] [--names "tên riêng, …"] [--target 45] [--draft] [--llm off] [--broll off|mine|free] [--json]
                       --broll mine: chèn cảnh trong kho của tôi (broll-lib/) ở chỗ lời nói khớp nhãn; free: tambah cảnh Pexels/Pixabay
                       cho chỗ trống (cần khoá simpan trong app). Default off.
                       dựng lại video tự quay theo thẻ gaya edit (edit-styles/<id>.md) → edits/<id>/out.mp4
                       cắt keraguan/pengulangan (LLM), subtitle tiếng Việt, zoom, reframe theo mặt về khung --ratio (default 9:16;
                       clip ngang + 16:9 thì pertahankan khung), musik tự hạ, sfx, −14 LUFS.
                       --draft: subtitle PIL vẽ thẳng (cepat), default subtitle HyperFrames. Cài trước: node edit/setup.mjs
                       --target 45: clip panjang (5–20 menit) → LLM pilih segmen hay nhất (hook … kết) thành short ≈ 45 s
  broll-lib [--json] · broll-lib add <file…> · broll-lib tags <tên> "nhãn, nhãn"
  broll-lib add-yt <link YouTube> [--from 0:10 --to 0:20]   unduh TEPAT segmen tersebut (≤ 60 s) vào kho, tulis nguồn (link, kênh, mốc)
                       kho cảnh của tôi cho b-roll (chép file vào, nhãn simpan ở tags.txt); đổi chỗ kho: LUMREELS_BROLL_LIB
  edit-revise <editId> "<lời>" | --file <f>   ubah bằng lời ("bỏ 3 detik đầu", "zoom ít lại") rồi render lại, không analisis lại
  edit-show <editId> [--json]     status, tiến độ, teks LLM đã ubah, log
  edit-run <editId>               jalankan 1 edit đã buat (MCP/REST pakai)
  edit-rm <editId>                hapus hẳn 1 edit (folder edits/<id>)
  edit-styles [--json]            các gaya edit (edit-styles/<id>.md): id, tên, panjang default, có ảnh minh hoạ chưa
  long <video|link YouTube> [--lang auto|vi|en] [--count 12] [--min 20] [--max 60] [--style podcast-trich-doan] [--ratio 9:16]
       [--has-captions] [--content "dặn tambah"] [--names "tên, …"] [--auto N] [--json]
                       potong klip panjang (≤ 4 giờ) thành nhiều reels: pratinjau 540p → chép lời theo khối → quét mặt/cảnh
                       → AI pilih segmen hay (điểm + lý do) → hentikan ở langkah duyệt (long-show), hoặc --auto N: tự dựng N segmen điểm tertinggi.
                       Link YouTube: cần yt-dlp (node edit/setup.mjs --ytdlp). Chỉ tải video bạn có quyền pakai.
  long-show <id> [--json]         bảng ứng viên: hạng, điểm, giờ, panjang, judul, cách xử lý, reel đã dựng
  long-build <id> [--top 8 | --pick c07,c02] [--style <id>]   dựng reel (mỗi reel là 1 edit thường, buka được trong Studio)
  long-find <id> [--instruction "…"] [--count N]   pilih lại/cari tambah segmen, không quét lại
  long-resume <id>  ·  long-rm <id>  ·  longs [--json]
  voices [--json]                 liệt kê suara tersedia + "Suara saya" (suara nhân bản, id vc-…)
  voice-add <file> --name "Tên" --consent [--text "lời segmen mẫu"] [--json]
                                  nhân bản suara từ 1 file (wav/mp3/m4a/ogg/webm, 10 detik – 3 menit, ≤ 30 MB).
                                  --consent: konfirmasi đây là suara của bạn, hoặc bạn được người đó cho phép pakai.
                                  Lưu ở ~/.lumreels/voices/<id>/ (đổi bằng LUMREELS_VOICES_DIR). Dùng: make … --voice <id>
  voice-rename <id> "Tên"  ·  voice-rm <id>
  learn <video> --kind template --consent [--name "Tên mẫu"] [--from 0] [--note "đây là video gì"] [--category faceless|ads|multi-style|viet-nam] [--no-test] [--json]
                       buat template dựng từ 1 video trên máy (mp4/mov/webm, 4 detik – 3 menit, ≤ 200 MB): đo → AI tulis guidance
                       → uji render 1 lần (mode terkunci) → so với gốc → ubah 1 vòng → nháp. Học PHONG CÁCH, không chép teks/logo/karakter.
                       --consent: konfirmasi video này của bạn, hoặc bạn chỉ pakai để học phong gaya edit.
                       --from: detik mulai segmen 8 detik được học (default 0). --no-test: bỏ uji render (tự chịu rủi ro).
                       Draf ở ~/.lumreels/drafts/<id>/ (đổi bằng LUMREELS_HOME); video tham khảo không bao giờ vào gói.
  drafts [--json]      danh sách nháp  ·  draft-show <id> [--json] [--text]  (in guidance nháp với --text)
  draft-save <id> --slug <ten-ma> --name "Tên"   simpan thành template "Của tôi": make --template local.mine/<ten-ma>
  draft-rm <id>        bỏ nháp (hapus video tham khảo + bản nháp)`);
}

// ---- potong klip panjang (edit/long.mjs) ----
async function longCmd() {
  const Lg = await import('./edit/long.mjs');
  const str = (k) => (typeof opt[k] === 'string' ? opt[k] : undefined);
  const log = opt.json ? () => {} : console.log;
  const show = (id) => {
    const v = Lg.longView(id, { withLog: false });
    if (!v) { console.error('profil tidak ditemukan: ' + id); process.exit(1); }
    if (opt.json) { out(v); return v; }
    const hms = (s) => { const x = Math.floor(s); return `${Math.floor(x / 3600)}:${String(Math.floor((x % 3600) / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };
    console.log(`${v.id} · ${v.status}${v.stage ? ` · ${v.stage} ${v.pct}%` : ''}${v.note ? ' · ' + v.note : ''}${v.error ? ' · GALAT: ' + v.error : ''}`);
    console.log(`sumber: ${v.source?.name} · ${v.source?.duration ? (v.source.duration / 60).toFixed(1) + ' menit' : '?'} · bahasa ${v.lang?.detected || v.lang?.want}`);
    for (const [k, st] of Object.entries(v.stages || {})) console.log(`  ${k.padEnd(10)} ${st.done ? 'selesalah' : '…'}${st.seconds != null ? ` ${st.seconds} s` : ''}${st.inputTokens != null ? ` · token vào ${st.inputTokens} / ra ${st.outputTokens}` : ''}`);
    for (const c of v.candidates) {
      const tr = c.effective || {};
      console.log(`${c.picked ? '●' : '○'} ${String(c.rank).padStart(2)} ${c.id} ${String(c.score ?? c.pre ?? '-').padStart(3)}  ${hms(c.start)}–${hms(c.end)} ${String(Math.round(c.seconds)).padStart(3)} s  ${c.title}`);
      console.log(`        ${tr.reframe}/${tr.captions === 'on' ? 'subtitle' : 'tanpa subtitle'}/${tr.cut}${c.treat?.multi ? ' · 2 orang (ikuti wajah terbesar)' : ''}${c.warnings?.length ? ' · ⚠ ' + c.warnings.join(',') : ''}${c.reel?.editId ? ` · reel ${c.reel.status}${c.reel.editId ? ' ' + c.reel.editId : ''}` : ''}`);
      if (c.why) console.log(`        ${c.why}`);
    }
    return v;
  };
  if (cmd === 'longs') { const list = Lg.listLongs(); if (opt.json) out(list); else for (const l of list) console.log(`${l.id} ${l.status.padEnd(11)} ${String(l.candidates).padStart(3)} segmen ${String(l.reels).padStart(3)} reel  ${l.source.name}`); return; }
  if (!pos[0]) { usage(); process.exit(2); }
  if (cmd === 'long') {
    const isUrl = /^https?:\/\//i.test(pos[0]);
    const L = await Lg.createLong({ ...(isUrl ? { url: pos[0] } : { path: pos[0] }), lang: str('lang'), count: str('count'), minSec: str('min'), maxSec: str('max'), style: str('style'), ratio: str('ratio'),
      sourceCaptions: opt['has-captions'] ? 'yes' : 'no', content: str('content') ? readContent(str('content')) : '', names: str('names'), auto: str('auto') });
    log(`profil ${L.id}: ${L.source.name}`);
    let last = '';
    const timer = setInterval(() => { const v = Lg.readLong(L.id); const s = `${v.status} ${v.stage || ''} ${v.pct}% ${v.note || ''}`; if (s !== last) { last = s; log('  ' + s); } }, 2000);
    await Lg.runLongScan(L.id, { log });
    clearInterval(timer);
    const v = show(L.id);
    process.exit(['error', 'interrupted'].includes(v.status) ? 1 : 0);
  }
  if (cmd === 'long-show') { show(pos[0]); return; }
  if (cmd === 'long-rm') { Lg.deleteLong(pos[0]); console.log('profil dihapus ' + pos[0] + ' (reel yang sudah dibangun tetap ada di edits/)'); return; }
  if (cmd === 'long-find') { await Lg.findCandidates(pos[0], { instruction: str('instruction'), count: str('count') }, { log }); show(pos[0]); return; }
  if (cmd === 'long-resume') {
    const r = Lg.resumeLong(pos[0], { log });
    log('lanjutkan: ' + (r.resumed || 'tidak ada yang tertunda'));
    while (['queued', 'downloading', 'scanning', 'selecting', 'building'].includes(Lg.readLong(pos[0]).status)) await new Promise((x) => setTimeout(x, 2000));
    show(pos[0]); return;
  }
  if (cmd === 'long-build') {
    const body = { style: str('style') };
    if (str('pick')) body.ids = str('pick').split(',').map((x) => x.trim()).filter(Boolean);
    else if (str('top')) body.top = Number(str('top'));
    const b = Lg.buildReels(pos[0], body, { log });
    log(`dựng ${b.queue.length} reel: ${b.queue.join(', ')}`);
    const r = await b.done;
    show(pos[0]);
    process.exit(r.failed.length ? 1 : 0);
  }
}

async function learnCmd() {
  const D = await import('./packs/drafts.mjs');
  const fmtS = (ms) => `${Math.floor(ms / 60000)}:${String(Math.round((ms % 60000) / 1000)).padStart(2, '0')}`;
  const summary = (v) => {
    console.log(`Draf ${v.id}  ${v.status}${v.error ? '  — ' + v.error : ''}`);
    for (const k of v.stepOrder) { const s = v.steps[k]; if (s) console.log(`  ${k.padEnd(10)} ${fmtS(s.ms).padStart(6)}  $${(s.costUSD || 0).toFixed(3)}${s.engine ? `  ${s.engine}/${s.model}` : ''}${s.note ? '  ' + s.note : ''}`); }
    console.log(`  total       ${fmtS(v.totals.ms).padStart(6)}  $${v.totals.costUSD.toFixed(3)}${v.tested === false ? '  (chưa uji render)' : ''}`);
    if (v.compare) for (const r of v.compare.rows) console.log(`  ${r.off ? '≠' : '='} ${r.label}: gốc ${r.ref ?? '-'} · thử ${r.test ?? '-'}${r.dev != null ? ` (lệch ${Math.round(r.dev * 100)}%)` : ''}`);
    if (v.review?.diffs?.length) console.log('  perbedaan yang ditemukan AI:\n' + v.review.diffs.map((x) => '   - ' + x).join('\n'));
    if (v.lint) { for (const e of v.lint.errors) console.log('  GALAT: ' + e); for (const w of v.lint.warnings) console.log('  Peringatan: ' + w); }
    if (v.testJobId) console.log(`  uji render: jobs/${v.testJobId}/out.mp4`);
    if (v.savedAs) console.log(`  tersimpan: ${v.savedAs} "${v.savedName}"  (make --template ${v.savedAs})`);
  };
  if (cmd === 'learn') {
    if (!pos[0]) { usage(); process.exit(2); }
    if (opt.kind && opt.kind !== 'template') { console.error('Versi ini hanya mendukung --kind template'); process.exit(2); }
    if (!opt.consent) { console.error(`Perlu --consent: "${D.CONSENT_TEXT}"`); process.exit(2); }
    const src = path.resolve(pos[0]);
    const d = await D.prepareDraft({ src, filename: path.basename(src), consent: true, name: typeof opt.name === 'string' ? opt.name : undefined, from: opt.from, note: typeof opt.note === 'string' ? opt.note : undefined, category: opt.category, skipTest: !!opt['no-test'] });
    if (!opt.json) console.log(`Draf ${d.id} — ${D.draftDir(d.id)}`);
    const r = await D.runDraft(d.id, { log: (l) => { if (!opt.json) console.log('  ' + l); } });
    const v = D.draftView(r);
    if (opt.json) out(v); else { summary(v); if (r.status === 'ready') console.log(`Xem guidance: node cli.mjs draft-show ${r.id} --text · Lưu: node cli.mjs draft-save ${r.id} --slug <ten-ma> --name "Tên"`); }
    process.exit(r.status === 'ready' ? 0 : 1);
  }
  if (cmd === 'drafts') {
    const list = D.listDrafts().map((d) => D.draftView(d));
    if (opt.json) return out(list);
    if (!list.length) console.log('(belum ada draf)');
    for (const v of list) console.log(`${v.id}  ${v.status.padEnd(10)} ${fmtS(v.totals.ms).padStart(6)}  $${v.totals.costUSD.toFixed(3)}  ${v.savedAs || v.name || v.video?.filename || ''}`);
    return;
  }
  const v = D.draftView(D.readDraft(pos[0] || ''), { withText: !!opt.text || opt.json, withLog: !!opt.json });
  if (!v) { console.error('Draf tidak ditemukan'); process.exit(1); }
  if (cmd === 'draft-show') { if (opt.json) out(v); else { summary(v); if (opt.text) console.log('\n' + (v.guidance || '(tidak ada guidance)')); } return; }
  if (cmd === 'draft-save') {
    const r = D.saveDraft(v.id, { slug: opt.slug, name: typeof opt.name === 'string' ? opt.name : undefined });
    if (opt.json) out(r); else console.log(`Đã simpan vào Của tôi: ${r.ref} "${r.name}"${r.thumb ? ` (ảnh từ job ${r.thumbFrom})` : ''}. Dựng: node cli.mjs make --template ${r.ref} --content "…"`);
    return;
  }
  if (cmd === 'draft-rm') { D.discardDraft(v.id); console.log(`Draf dibuang ${v.id} (video referensi + draf dihapus)`); }
}

async function packCmd() {
  const P = await import('./packs/pack.mjs');
  const R = await import('./packs/registry.mjs');
  const sub = pos[0];
  const printReport = (pk) => {
    const m = pk.manifest;
    if (m) {
      console.log(`Paket: ${m.id} ${m.version} — ${m.name}`);
      console.log(`Penulis: ${m.author?.name || '?'}${m.author?.contact ? ' (' + m.author.contact + ')' : ''} · lisensi ${m.license} · nguồn ${m.provenance} · cần LumReels ≥ ${m.engine?.min}`);
      const k = (kind) => pk.items.filter((x) => x.kind === kind).length;
      console.log(`Item: ${k('template')} template dựng, ${k('edit-style')} gaya edit · sha256 file ${pk.fileSha256}`);
    }
    for (const e of pk.report.errors.slice(0, 30)) console.log('GALAT: ' + e);
    if (pk.report.errors.length > 30) console.log(`… và ${pk.report.errors.length - 30} galat nữa`);
    for (const w of pk.report.warnings.slice(0, 30)) console.log('Peringatan: ' + w);
    console.log(pk.report.errors.length ? `TỪ CHỐI (${pk.report.errors.length} galat)` : 'QUA KIỂM — template cộng đồng jalankan ở mode khoá: AI chỉ baca/tulis trong folder của video này');
  };
  if (sub === 'inspect' || sub === 'install') {
    if (!pos[1]) { usage(); process.exit(2); }
    const pk = P.readPack(pos[1], { source: 'file' });
    if (opt.json && sub === 'inspect') out({ manifest: pk.manifest, fileSha256: pk.fileSha256, report: pk.report, items: pk.items.map((x) => ({ kind: x.kind, slug: x.slug, warnings: x.warnings })) });
    else if (!opt.json) printReport(pk);
    if (sub === 'inspect') process.exit(pk.report.errors.length ? 1 : 0);
    if (pk.report.errors.length) { if (opt.json) out({ ok: false, errors: pk.report.errors }); process.exit(1); }
    if (!opt.yes) {
      if (!process.stdin.isTTY) { console.error('Thêm --yes để pasang (tidak ada bàn phím để tanya)'); process.exit(2); }
      const rl = (await import('node:readline/promises')).createInterface({ input: process.stdin, output: process.stdout });
      const a = (await rl.question('Cài gói này? (c/k) ')).trim().toLowerCase(); rl.close();
      if (!['c', 'co', 'có', 'y', 'yes'].includes(a)) { console.log('Huỷ.'); process.exit(0); }
    }
    const m = P.installPack(pk, { source: 'file', replace: !!opt.replace });
    if (opt.json) out(m); else console.log(`Đã pasang ${m.id} ${m.version} vào ${R.packDir(m.id)}`);
    process.exit(0);
  }
  if (sub === 'list') {
    const list = R.listPacks();
    if (opt.json) return out(list.map(({ id, version, name, author, license, items, source, verified, installedAt }) => ({ id, version, name, author, license, items: items.length, source, verified, installedAt })));
    if (!list.length) console.log(`(paket belum terpasang nào) — ${R.packsDir()}`);
    for (const m of list) console.log(`${m.id.padEnd(30)} ${m.version.padEnd(8)} ${String(m.items.length).padStart(3)} mục  ${m.license.padEnd(12)} ${m.name}`);
    return;
  }
  if (sub === 'rm') {
    if (!pos[1]) { usage(); process.exit(2); }
    P.uninstallPack(pos[1]);
    console.log('đã hapus gói ' + pos[1]);
    return;
  }
  if (sub === 'export') {
    const str = (k) => (typeof opt[k] === 'string' ? opt[k] : undefined);
    let items = [];
    if (str('items')) items.push(...str('items').split(',').map((x) => x.trim()).filter(Boolean));
    if (opt['all-templates']) items.push(...loadCatalog().filter((t) => hasGuidance(t.id)).map((t) => 'template:' + t.id));
    if (opt['all-styles']) items.push(...R.BUILTIN_STYLES.map((x) => 'style:' + x));
    if (opt.mine) items.push(...P.mineRefs());
    items = [...new Set(items)];
    const file = str('o') || str('out');
    if (!str('id') || !str('name') || !str('author') || !file || !items.length) { usage(); process.exit(2); }
    const r = P.exportPack({ id: str('id'), version: str('version') || '1.0.0', name: str('name'), nameEn: str('name-en'), description: str('description'),
      author: { name: str('author'), ...(str('contact') ? { contact: str('contact') } : {}) }, license: str('license') || 'CC-BY-4.0', provenance: str('provenance') || 'original', items });
    fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
    fs.writeFileSync(file, r.buffer);
    if (opt.json) out({ file: path.resolve(file), bytes: r.buffer.length, fileSha256: r.fileSha256, items: r.manifest.items.length, warnings: r.report.warnings.length });
    else console.log(`Berhasil mengekspor ${r.manifest.items.length} mục → ${path.resolve(file)} (${(r.buffer.length / 1024 / 1024).toFixed(2)} MB, sha256 ${r.fileSha256}, ${r.report.warnings.length} peringatan teks)`);
    return;
  }
  usage(); process.exit(2);
}

const readContent = (c) => (fs.existsSync(c) && fs.statSync(c).isFile() ? fs.readFileSync(c, 'utf8') : c);

try {
  if (cmd === 'rewrite') {
    if (!opt.template || !opt.content) { usage(); process.exit(2); }
    const r = await rewriteScript({ templateId: String(opt.template), content: readContent(String(opt.content)), durationS: opt.duration === true ? undefined : opt.duration, engine: typeof opt.engine === 'string' ? opt.engine : undefined, guidanceLang: typeof opt['guidance-lang'] === 'string' ? opt['guidance-lang'] : undefined });
    if (opt.json) out(r);
    else {
      console.log(r.script + (r.notes ? `\n\n--- catatan ---\n${r.notes}` : ''));
      console.error(`\n(engine ${r.engine}${r.fallbackFrom ? ', setelah ' + r.fallbackFrom : ''}${r.usage ? `, ${r.usage.inputTokens} token vào / ${r.usage.outputTokens} ra${r.usage.costUSD != null ? ` ≈ $${r.usage.costUSD}` : ''}` : ''})`);
    }
    process.exit(0);
  } else if (cmd === 'make') {
    if (!opt.template || opt.template === true || !opt.content) { usage(); process.exit(2); }
    const content = readContent(String(opt.content));
    const mode = opt.mode || process.env.VIDEOAI_CLI_MODE || 'manual';
    const ids = parseTemplateIds(String(opt.template));
    const input = { content, durationS: opt.duration === true ? undefined : opt.duration, aspect: typeof opt.ratio === 'string' ? opt.ratio : undefined, mode, model: typeof opt.model === 'string' ? opt.model : undefined, runAt: opt.at, source: 'cli', guidanceLang: typeof opt['guidance-lang'] === 'string' ? opt['guidance-lang'] : undefined,
      audio: (({ music, voice, sfx }) => ({ music: music ?? 'auto', voice: voice ?? 'auto', sfx: sfx ?? true }))(audioOpts()) };
    // 1 mẫu: như lama. Nhiều mẫu: periksa cả lô rồi buat hết, sau đó jalankan lần lượt từng job.
    const jobs = ids.length > 1 ? createJobs({ ...input, templateIds: ids }) : [createJob({ ...input, templateId: ids[0] || String(opt.template) })];
    const results = [];
    for (const [i, job] of jobs.entries()) {
      const p = jobPaths(job.id);
      const done = await runJob(job.id);
      results.push({ ...done, paths: p });
      if (opt.json) continue;
      if (jobs.length > 1) console.log(`\n[${i + 1}/${jobs.length}] template ${job.templateId}`);
      console.log(`job: ${job.id}  status: ${done.status}`);
      if (done.status === 'scheduled') console.log(`Hẹn jalankan lúc: ${new Date(done.runAt).toLocaleString('vi-VN')} — server đang aktifkan sẽ tự jalankan, hoặc: node cli.mjs run-due`);
      else if (done.status === 'waiting_agent') {
        console.log(`Prompt: ${p.prompt}\nViết: ${p.scene}\\index.html (+ brief.json)\nRồi jalankan: node cli.mjs render ${job.id}`);
      } else if (done.status === 'done') console.log(`MP4: ${p.mp4}\nPreview: ${p.preview}`);
      else if (done.error) console.log('Galat: ' + done.error);
    }
    if (opt.json) out(jobs.length > 1 ? { jobs: results } : results[0]);
    process.exit(results.some((d) => d.status === 'error') ? 1 : 0);
  } else if (cmd === 'broll-lib') {
    // kho cảnh của tôi: liệt kê · tambah file (CHÉP, không di chuyển file gốc) · atur nhãn
    const B = await import('./edit/broll.mjs');
    if (pos[0] === 'add') {
      const files = pos.slice(1); if (!files.length) { usage(); process.exit(2); }
      let bad = 0;
      for (const f of files) {
        const inc = path.join(B.libDir(), '.incoming'); fs.mkdirSync(inc, { recursive: true });
        const tmp = path.join(inc, `cli-${process.pid}-${Date.now()}.part`);
        try { fs.copyFileSync(f, tmp); const it = await B.addToLib(tmp, path.basename(f)); console.log(`+ ${it.name}  ${it.kind}${it.duration ? ' ' + it.duration + ' s' : ''}  label: ${it.tags.join(', ') || '(belum ada)'}`); }
        catch (e) { bad++; console.error(`! ${f}: ${e.message}`); }
        finally { fs.rmSync(tmp, { force: true }); }
      }
      process.exit(bad ? 1 : 0);
    }
    if (pos[0] === 'add-yt') {
      if (!pos[1]) { usage(); process.exit(2); }
      const Y = await import('./edit/broll-yt.mjs');
      const s = (k, d) => (typeof opt[k] === 'string' ? opt[k] : d);
      try {
        const j0 = Y.startYtJob({ url: pos[1], from: s('from', '0:00'), to: s('to', '0:10') });
        let j = j0; let last = '';
        while (!['done', 'error', 'cancelled'].includes(j.state)) {
          await new Promise((r) => setTimeout(r, 700)); j = Y.ytJob(j0.id);
          const line = `${j.state} ${j.pct}%`; if (!opt.json && line !== last) { last = line; console.log('  ' + line); }
        }
        if (j.state !== 'done') throw new Error(j.error || j.state);
        if (opt.json) out(j.item);
        else console.log(`+ ${j.item.name}  ${j.item.duration} s  sumber: ${j.item.source.url} (${j.item.source.channel || '?'})  label: ${j.item.tags.join(', ') || '(belum ada)'}`);
        process.exit(0);
      } catch (e) { console.error('! ' + e.message); process.exit(1); }
    }
    if (pos[0] === 'tags') {
      if (!pos[1] || pos[2] === undefined) { usage(); process.exit(2); }
      console.log(`${pos[1]}: ${B.setTags(pos[1], pos[2].split(/[,;]/)).join(', ')}`);
      process.exit(0);
    }
    const items = B.listLib();
    if (opt.json) out({ folder: B.libDir(), items });
    else { console.log(`Kho: ${B.libDir()} (${items.length} cảnh)`); for (const it of items) console.log(`${it.name.padEnd(34)} ${it.kind.padEnd(5)} ${it.duration ? String(it.duration).padStart(6) + ' s' : '        '}  ${it.tags.join(', ')}`); }
    process.exit(0);
  } else if (['edit', 'edit-run', 'edit-revise', 'edit-show', 'edit-rm'].includes(cmd)) {
    const E = await import('./edit/jobs.mjs');
    const log = opt.json ? () => {} : console.log;
    let r;
    if (cmd === 'edit-rm') {
      if (!pos[0]) { usage(); process.exit(2); }
      E.deleteEdit(pos[0]);
      console.log('edit dihapus ' + pos[0]);
      process.exit(0);
    }
    if (cmd === 'edit-show') {
      const v = pos[0] && E.editView(pos[0]);
      if (!v) { console.error('Edit tidak ditemukan: ' + (pos[0] || '')); process.exit(1); }
      if (opt.json) out(v);
      else {
        console.log(`${v.id} · ${v.status}${v.step ? ` · ${v.step} ${v.pct}%` : ''}`);
        console.log(`MP4: ${v.files.out || '-'}`);
        if (v.fixes.length) console.log('Teks diubah LLM: ' + v.fixes.map((f) => `${f.heard} → ${f.text || '(sembunyikan)'}`).join(', '));
        if (v.checks?.figures?.length) console.log('Angka tidak pasti (tidak dicetak ke grafis): ' + v.checks.figures.map((f) => `${f.text}: ${f.why}`).join('; '));
        console.log((v.log || []).slice(-8).join('\n'));
      }
      process.exit(0);
    }
    if (cmd === 'edit') {
      if (!pos[0]) { usage(); process.exit(2); }
      const job = await E.createEdit({ video: pos[0], style: typeof opt.style === 'string' ? opt.style : 'sach-gon', ratio: typeof opt.ratio === 'string' ? opt.ratio : undefined, music: typeof opt.music === 'string' ? opt.music : undefined,
        content: typeof opt.content === 'string' ? readContent(opt.content) : undefined, names: typeof opt.names === 'string' ? opt.names : undefined,
        draft: !!opt.draft, llm: opt.llm === 'off' ? 'off' : 'on', target: opt.target === undefined || opt.target === true ? undefined : opt.target,
        broll: typeof opt.broll === 'string' ? opt.broll : undefined });
      r = await E.runEditJob(job.id, { log });
    } else if (cmd === 'edit-run') {
      if (!pos[0]) { usage(); process.exit(2); }
      r = await E.runEditJob(pos[0], { log });
    } else {
      // lời ubah: đối số, hoặc --file <path> (MCP pakai: lời mulai bằng "--" không bị hiểu nhầm thành cờ)
      const text = typeof opt.file === 'string' ? fs.readFileSync(opt.file, 'utf8') : pos.slice(1).join(' ');
      if (!pos[0] || !text.trim()) { usage(); process.exit(2); }
      r = await E.reviseEditJob(pos[0], text, { log });
    }
    if (opt.json) out(E.editView(r.id));
    else {
      console.log(r.ok ? [`edit: ${r.id}`, `MP4: ${r.out}`, `EDL: ${r.edl}`, `Pratinjau: ${path.join(r.dir, 'preview.jpg')}`].join('\n') : 'Galat: ' + r.error);
      for (const f of r.checks?.figures || []) console.log(`Angka tidak pasti, tidak dicetak ke grafis: ${f.text} — ${f.why}`);
      for (const w of (r.warnings || []).filter((x) => x.startsWith('còn lẹm teks'))) console.log(w);
    }
    process.exit(r.ok ? 0 : 1);
  } else if (['long', 'long-show', 'long-build', 'long-find', 'long-resume', 'long-rm', 'longs'].includes(cmd)) {
    await longCmd();
  } else if (cmd === 'render') {
    if (!pos[0]) { usage(); process.exit(2); }
    const done = await renderJob(pos[0], { quality: opt.quality || 'looks', audio: opt.audio });
    const p = jobPaths(pos[0]);
    if (opt.json) out({ ...done, paths: p });
    else {
      console.log(`job: ${done.id}  status: ${done.status}${done.error ? '  galat: ' + done.error : ''}`);
      if (done.status === 'done') console.log(`MP4: ${p.mp4}\nPreview: ${p.preview}`);
    }
    process.exit(done.status === 'done' ? 0 : 1);
  } else if (cmd === 'audio') {
    // Trộn tiếng baru + ghép vào hình đã dựng, KHÔNG render lại hình. Bản lama (nếu có tiếng) → versions/out-<n>.mp4.
    if (!pos[0]) { usage(); process.exit(2); }
    const { reAudio } = await import('./generator/audio-job.mjs');
    const res = await reAudio(pos[0], audioOpts(), { log: (l) => console.log(l), exportOut: !!opt.export });
    if (opt.json) out(res);
    else console.log(`MP4: ${jobPaths(pos[0]).mp4} (bản ${res.version})${res.warnings.length ? `
${res.warnings.length} peringatan audio (lihat trên)` : ''}`);
    process.exit(0);
  } else if (cmd === 'audio-options') {
    const { audioOptions } = await import('./engine/audio/prefs.mjs');
    const o = audioOptions();
    if (opt.json) out(o);
    else {
      console.log('Musik: ' + o.music.map((m) => m.id).join(', '));
      console.log('Suara: ' + o.voices.map((v) => v.id).join(', '));
      if (o.hint) console.log(o.hint);
    }
  } else if (['voices', 'voice-add', 'voice-rm', 'voice-rename'].includes(cmd)) {
    const S = await import('./engine/audio/voice-store.mjs');
    if (cmd === 'voices') {
      const { audioOptions } = await import('./engine/audio/prefs.mjs');
      const mine = S.listClones().map(S.cloneView);
      const preset = audioOptions().voices.filter((v) => v.engine && !v.mine);
      if (opt.json) out({ mine, preset: preset.map((v) => ({ id: v.id, name: v.name, engine: v.engine, lang: v.lang })) });
      else {
        console.log(`Suara saya (${mine.length}) — disimpan di ${S.VOICES_DIR}`);
        for (const c of mine) console.log(`  ${c.id}  ${c.status.padEnd(10)} ${c.name}${c.refText ? `  · mẫu: "${c.refText.slice(0, 60)}"` : ''}${c.error ? '  · galat: ' + c.error : ''}`);
        if (!mine.length) console.log('  (belum ada) — node cli.mjs voice-add <file> --name "Tên" --consent');
        console.log('Suara tersedia: ' + preset.map((v) => v.id).join(', '));
      }
    } else if (cmd === 'voice-add') {
      if (!pos[0] || typeof opt.name !== 'string') { usage(); process.exit(2); }
      if (!opt.consent) { console.error('Galat: tambahkan --consent untuk mengonfirmasi bahwa ini suara Anda atau Anda mendapat izin'); process.exit(2); }
      const C = await import('./engine/audio/voice-clone.mjs');
      if (!C.cloneSupport().vieneu) { console.error('Galat: VieNeu-TTS belum terpasang (pip install vieneu)'); process.exit(1); }
      const log = opt.json ? () => {} : console.log;
      const meta = await C.prepareClone({ src: pos[0], filename: pos[0], name: opt.name, consent: true, refText: typeof opt.text === 'string' ? opt.text : undefined });
      log(`suara ${meta.id}: segmen template ${meta.ref.durS}s từ detik ${meta.ref.startS} (file ${meta.source.durS}s). Đang chép lời + mã hoá + baca câu nghe thử…`);
      const done = await C.finishClone(meta.id, { log });
      const v = S.cloneView(done);
      if (opt.json) out({ ...v, dir: S.cloneDir(meta.id) });
      else console.log(done?.status === 'ready' ? `Xong: ${v.id} "${v.name}"\nNghe thử: ${path.join(S.cloneDir(v.id), 'sample.wav')}\nDùng: node cli.mjs make --template <id> --content … --voice ${v.id}` : 'Galat: ' + (done?.error || 'tidak diketahui'));
      process.exit(done?.status === 'ready' ? 0 : 1);
    } else if (cmd === 'voice-rename') {
      if (!pos[0] || !pos[1]) { usage(); process.exit(2); }
      const m = S.renameClone(pos[0], pos.slice(1).join(' '));
      console.log(`nama diubah ${m.id} → ${m.name}`);
    } else {
      if (!pos[0]) { usage(); process.exit(2); }
      S.deleteClone(pos[0]);
      console.log('suara dihapus ' + pos[0]);
    }
    process.exit(0);
  } else if (cmd === 'run') {
    // Chạy trọn 1 job (sinh cảnh theo mode + render). MCP pakai lệnh này ở proses tách riêng.
    if (!pos[0]) { usage(); process.exit(2); }
    const done = await runJob(pos[0], { force: true });
    if (opt.json) out(done); else console.log(`job: ${done.id}  status: ${done.status}${done.error ? '  galat: ' + done.error : ''}`);
    process.exit(done.status === 'error' ? 1 : 0);
  } else if (cmd === 'run-due') {
    const res = await runDue({ log: (l) => console.log(l) });
    if (opt.json) out(res); else if (!res.length) console.log('Tidak ada job terjadwal yang jatuh tempo.'); else for (const r of res) console.log(`${r.id}  ${r.status}${r.error ? '  ' + r.error : ''}`);
    process.exit(res.some((r) => r.status === 'error') ? 1 : 0);
  } else if (cmd === 'list') {
    const jobs = listJobs();
    if (opt.json) out(jobs);
    else for (const j of jobs) console.log(`${j.id}  ${j.status.padEnd(13)} ${j.templateId}  ${j.content.slice(0, 50).replace(/\s+/g, ' ')}`);
  } else if (cmd === 'show') {
    const j = readJob(pos[0] || '');
    if (!j) { console.error('Job tidak ditemukan'); process.exit(1); }
    out({ ...j, paths: jobPaths(j.id), log: readLog(j.id, 40) });
  } else if (cmd === 'pack') {
    await packCmd();
  } else if (['learn', 'drafts', 'draft-show', 'draft-save', 'draft-rm'].includes(cmd)) {
    await learnCmd();
  } else if (cmd === 'edit-styles') {
    const { editStyles } = await import('./edit/jobs.mjs');
    const list = editStyles();
    if (opt.json) out(list);
    else for (const s of list) console.log(`${String(s.order).padStart(2)} ${s.id.padEnd(20)} ${(s.source === 'builtin' ? 'bawaan' : s.source === 'local' ? 'lokal' : 'komunitas').padEnd(9)} ${s.thumb ? '▣' : '·'} ${s.target ? `${s.target} s` : '   -'}  ${s.name} · ${s.summary}`);
  } else if (cmd === 'templates') {
    const { listTemplates } = await import('./packs/registry.mjs');
    const list = listTemplates().map((t) => ({ id: t.ref, name: t.name, category: t.category, genre: t.genre, technique: t.technique, difficulty: t.difficulty, guidance: t.hasGuidance, source: t.source, ...(t.packId ? { packId: t.packId } : {}), restricted: t.restricted }));
    const label = { builtin: 'Bawaan', local: 'Lokal', pack: 'Komunitas' };
    if (opt.json) out(list);
    else for (const t of list) console.log(`${t.id} ${t.guidance ? '✓' : ' '} ${(label[t.source] || t.source).padEnd(9)} [${t.category}] ${t.name}`);
  } else usage();
} catch (e) {
  console.error('Galat: ' + e.message);
  process.exit(1);
}
