// LumReels Edit — luồng pembuatan video pengguna tự quay theo một thẻ gaya edit.
//   1 nạp (probe, băm, proxy CFR 30)   2 analisis (whisper large-v3 tiếng Việt, jeda hening, mặt)
//   3 LLM lập đề ekspor → code dựng EDL → periksa   4 pratinjau lưới 16 khung
//   5 render nền 1 lượt (cắt + reframe 9:16 + zoom; tiếng gốc hubungkan 20 ms) + periksa lẹm teks (nghe lại)
//   6 subtitle: HyperFrames lớp trong suốt (bản chính) hoặc PIL vẽ thẳng (--draft)
//   7 tiếng: suara gốc + musik tự hạ + sfx → −14 LUFS   8 ghép → out.mp4   9 periksa (qc-check + ukuran + lưới khung)
// Sửa bằng lời (reviseEdit): LLM ubah đề ekspor/cắt theo detik bản ra/núm kiểu → dựng lại EDL → langkah 4–9. KHÔNG analisis lại.
// Đầu ra: edits/<id>/ (edl.json, preview.jpg, out.mp4, preview-final.jpg, qc.json, result.json, state.json, log.txt,
//          mỗi lần ubah n ra out-r<n>.mp4 MỚI (Windows khoá file đang phát nên không tulis đè), bản trước pertahankan,
//          versions/edl-<n>.json = EDL trước lần ubah n; state.json.out = tên file versi baru nhất)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { run, runHF } from '../engine/lib.mjs';
import { SFX_NAMES } from '../engine/audio/sfx.mjs';
import { measureLoudness } from '../engine/audio/mix.mjs';
import { ROOT, runLumedit } from './env.mjs';
import { ingest, makeProxy } from './ingest.mjs';
import {
  loadStyle, wordList, propose, compileEdl, parseNames, proposeRevision, applyOverrides, applyExtraCuts, outputCutToSource,
  callClaude, parseProposal, repairCuts, maxSecRequest,
} from './planner.mjs';
import { selectSegments, planGraphics, layoutGraphics, fillUnits, figureList, checkFigures, dropLowFigures } from './graphics.mjs';
import { fmtVi } from './numbers.mjs';
import { validateEdl, toOutputNearest, outputDuration, timelineOf, inKeep, OUT, SAFE, captionFloor, withFrame, frameOf } from './edl.mjs';
import { writeCaptionScene, writeGraphicScene, renderCaptionLayer, captionTop, LAYER, LAYERS, layerInput } from './captions-hf.mjs';
import { buildEditMix } from './audio.mjs';
import { pickEncoder, videoArgs } from './encoder.mjs';
import { applyPatch, applyManual } from './manual.mjs';
import { scriptFixes } from './reel.mjs';
import { applyTreat, alignRange } from './long-treat.mjs';
import { planBroll, fitBroll, prepBroll, brollOverlay, BROLL_MODES } from './broll.mjs';

export const EDITS = path.join(ROOT, 'edits');
const wordKey = (w) => w.toLowerCase().normalize('NFC').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
/** Các langkah (để UI vẽ thanh tiến độ). Sửa bằng lời mulai từ "LLM lập EDL". */
export const STEPS = ['nạp', 'analisis', 'LLM lập EDL', 'pratinjau', 'render nền', 'subtitle', 'tiếng', 'ghép', 'periksa'];

export function newEditId() {
  const d = new Date(); const p = (n) => String(n).padStart(2, '0');
  return `${String(d.getFullYear()).slice(2)}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${crypto.randomBytes(2).toString('hex')}`;
}
export const editDir = (id) => path.join(EDITS, id);
const readJson = (f, d = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };

/** Bộ khung chung cho 1 lượt jalankan: log, đo giờ từng langkah, báo tiến độ. */
function runner(dir, opts) {
  fs.mkdirSync(dir, { recursive: true });
  const logFile = path.join(dir, 'log.txt');
  const log = (s) => { const line = `[${new Date().toISOString().slice(11, 19)}] ${s}`; fs.appendFileSync(logFile, line + '\n'); (opts.log || console.log)(line); };
  const timings = {}; const checks = {}; const warnings = [];
  const progress = (step, pct = 0, note = '') => { try { opts.progress?.({ step, index: STEPS.indexOf(step), total: STEPS.length, pct, note }); } catch { /* lewati */ } };
  const step = async (name, fn) => {
    const t = Date.now(); log(`— ${name}`); progress(name, 0);
    const r = await fn((pct, note) => progress(name, pct, note));
    const took = +((Date.now() - t) / 1000).toFixed(1);
    timings[name] = +((timings[name] || 0) + took).toFixed(1); log(`  xong ${name}: ${took} s`); progress(name, 100); // langkah jalankan ulang (ubah lẹm teks) cộng dồn
    return r;
  };
  return { log, timings, checks, warnings, step };
}

/**
 * Dựng baru. opts: {style, music?, noMusic? (không pakai musik default của kiểu), content?, names?, draft?, llm?: 'on'|'off', target?: detik, id?, log?, progress?}
 * target: clip nguồn panjang → LLM pilih các đoạn hay nhất (hook … kết) ghép thành short ≈ target detik, rồi baru cắt keraguan.
 * Trả {ok, id, dir, out, edl, timings, checks, warnings, error?}
 */
export function editVideo(video, opts = {}) {
  // rasio khung của bản ra (9:16 default): mọi langkah di dalam baca OUT/SAFE theo khung này (edl.mjs withFrame)
  return withFrame(opts.ratio || '9:16', () => editVideoIn(video, opts));
}
async function editVideoIn(video, opts) {
  const id = opts.id || newEditId();
  const dir = editDir(id);
  const R = runner(dir, opts);
  const { log, timings, checks, warnings, step } = R;
  const result = { ok: false, id, dir, video: path.resolve(video), style: opts.style, draft: !!opts.draft, timings, checks, warnings };
  try {
    if (!fs.existsSync(video)) throw new Error(`không thấy video ${video}`);
    if (opts.music && !fs.existsSync(opts.music)) throw new Error(`file tidak ditemukan musik ${opts.music}`);
    const style = { ...loadStyle(opts.style || 'sach-gon'), sfxNames: SFX_NAMES };
    const names = parseNames(opts.names);
    log(`edit ${id}: ${path.basename(video)} · khung ${OUT.ratio} (${OUT.width}×${OUT.height}) · kiểu ${style.id}${opts.draft ? ' · bản nháp (subtitle PIL)' : ''}${opts.music ? ' · musik ' + path.basename(opts.music) : ''}${names.length ? ' · tên riêng: ' + names.join(', ') : ''}`);

    // reel cắt từ clip panjang (edit/long.mjs): keepRange = đoạn đã pilih trên file nguồn pendek (đệm 1 s hai đầu),
    // treat = cách xử lý máy quyết/pengguna tulis đè, lang = bahasa chép lời. Không truyền thì như lama.
    const keepRange = opts.keepRange && Number.isFinite(opts.keepRange.start) && Number.isFinite(opts.keepRange.end) ? { start: +opts.keepRange.start, end: +opts.keepRange.end, ...(Array.isArray(opts.keepRange.head) ? { head: opts.keepRange.head } : {}), ...(Array.isArray(opts.keepRange.tail) ? { tail: opts.keepRange.tail } : {}) } : null;
    const treat = opts.treat && typeof opts.treat === 'object' ? opts.treat : null;
    const pyLang = ['vi', 'en'].includes(opts.lang) ? { FX_LANG: opts.lang } : {};
    if (keepRange || treat) log(`  reel từ clip panjang: đoạn ${keepRange ? `${keepRange.start.toFixed(2)}–${keepRange.end.toFixed(2)} s` : 'cả file'}${treat ? ` · khung ${treat.reframe}, subtitle ${treat.captions}, đồ hoạ ${treat.graphics}, zoom ${treat.zoom}, cắt ${treat.cut}` : ''}${opts.lang ? ` · ${opts.lang}` : ''}`);
    const ing = await step('nạp', () => ingest(path.resolve(video), path.join(dir, 'proxy.mov'), { log }));
    fs.writeFileSync(path.join(dir, 'ingest.json'), JSON.stringify(ing, null, 1));
    (checks.encoders ||= {}).proxy = ing.encoder === 'gpu' ? 'h264_nvenc' : 'libx264';

    const analysisFile = path.join(dir, 'analysis.json');
    const an = await step('analisis', async (pg) => {
      const r = await runLumedit(['analyze', ing.proxy.file, '--out', analysisFile], {
        env: pyLang,
        onProgress: (p) => { log(`  ${p.step}${p.note ? ': ' + p.note : ''}`); pg({ words: 10, quiet: 70, face: 80 }[p.step] ?? 50, p.step); },
      });
      if (!r.ok) throw new Error('analisis galat: ' + r.error);
      checks.whisperDevice = r.result.device || null;
      return { ...r.result, data: JSON.parse(fs.readFileSync(analysisFile, 'utf8')) };
    });
    log(`  ${an.words} teks chắc + ${an.unsure} teks không chắc · whisper ${an.seconds.words} s (${an.device || '?'}) · mặt ${an.seconds.face} s (thấy mặt ${Math.round(an.data.face.found_share * 100)}% khung)`);
    if (!an.words && !opts.keepAll) throw new Error('không nghe được lời nào trong video');

    const words = wordList(an.data);
    style.hesitations = new Set(an.data.hesitations || []);
    // panjang: --target của pengguna, tidak ada thì theo thẻ kiểu (style.target; nguồn đã pendek thì lewati như lama)
    // reel từ clip panjang: đoạn đã pilih sẵn → không pilih đoạn lại theo panjang của kiểu
    const target = keepRange ? null : Number(opts.target) > 0 ? Math.round(Number(opts.target)) : Number(style.target) > 0 ? Math.round(style.target) : null;
    if (!(Number(opts.target) > 0) && target) log(`  panjang theo kiểu: ${target} s${style.maxSec ? ` (trần ${style.maxSec} s)` : ''}`);
    const llmOn = (opts.llm || 'on') !== 'off' && !opts.keepAll;
    // reel từ clip panjang: cari teks đầu/cuối của đoạn trong lời chép lại theo NỘI DUNG (alignRange, mốc 2 lần chép lệch nhau);
    // teks ngoài [đầu, cuối] → bỏ sẵn (propose/compileEdl hiểu "exclude" như đoạn không pakai của --target)
    let selection = null;
    if (keepRange) {
      const al = alignRange(words, keepRange);
      selection = { exclude: new Set(words.filter((w, k) => !al || k < al.from || k > al.to).map((w) => w.i)), segments: null, warnings: [] };
      log(`  giữ ${words.length - selection.exclude.size}/${words.length} teks trong đoạn đã pilih${al ? ` ("${words[al.from].w}" … "${words[al.to].w}")` : ''}`);
    }
    // gốc đã edit sẵn (pertahankan, subtitle matikan): không cần LLM
    const keepAsIs = treat?.cut === 'keep' && treat?.captions === 'off';
    // impor từ reel (pertahankan): không LLM, không cắt; teks whisper ubah theo lời baca TTS của reel
    const plan = opts.keepAll || keepAsIs ? { proposal: { drop: [], highlights: [], zooms: [], sfx: [], fixes: opts.keepAll ? scriptFixes(words, opts.script) : [], notes: opts.keepAll ? 'Nhập từ reel: pertahankan, không tự cắt, không tự tambah subtitle' : 'Cắt từ clip panjang, gốc sudah ada subtitle: chỉ cắt benar vào/ra, pertahankan hình' }, warnings: [], rounds: 0, graphics: [] } : await step('LLM lập EDL', async (pg) => {
      if (target && !llmOn) warnings.push('--target cần LLM: lewati (LLM matikan)');
      else if (target && ing.source.duration < target * 1.15) log(`  nguồn ${ing.source.duration.toFixed(0)} s đã gần ${target} s: không pilih đoạn`);
      else if (target) {
        pg(5, 'pilih đoạn hay');
        selection = await selectSegments({ words, target, style, content: opts.content, names, duration: ing.source.duration, callClaude, parse: parseProposal, log });
        warnings.push(...selection.warnings);
        log(`  pilih ${selection.segments.length} đoạn ≈ ${selection.seconds.toFixed(1)} s nói: ${selection.segments.map((x) => `${x.role} ${words[x.from].s.toFixed(1)}–${words[x.to].e.toFixed(1)} s`).join(', ')}`);
      }
      pg(35, 'cắt keraguan');
      const p = await propose({ words, style, content: opts.content, names, duration: ing.source.duration, llm: opts.llm || 'on', log, exclude: selection?.exclude });
      if (style.graphics && llmOn && treat?.graphics !== 'off') {
        pg(70, 'kế hoạch đồ hoạ');
        const dropped = new Set(selection?.exclude || []);
        for (const d of p.proposal.drop) for (let i = d.from; i <= d.to; i++) dropped.add(i);
        if (style.cutFillers) for (const w of words) if (style.hesitations.has(wordKey(w.w))) dropped.add(w.i);
        const gp = await planGraphics({ words, dropped, style, content: opts.content, names, callClaude, parse: parseProposal, log });
        p.warnings.push(...gp.warnings);
        log(`  đồ hoạ (vòng ${gp.rounds}): ${gp.graphics.map((g) => `${g.type}@${words[g.at].s.toFixed(1)}s`).join(', ') || 'tidak ada'}`);
        pg(85, 'đơn vị + nghe lại số');
        const fc = await checkGraphicNumbers({ graphics: gp.graphics, words, proxy: ing.proxy.file, dir, log, warnings: p.warnings, env: pyLang });
        p.graphics = fc.graphics; p.figures = fc.figures; p.units = fc.units;
      }
      return p;
    });
    fs.writeFileSync(path.join(dir, 'proposal.json'), JSON.stringify({ ...plan, words: words.map((w) => `${w.i}:${w.w}${w.unsure ? '?' : ''}`) }, null, 1));
    warnings.push(...plan.warnings);
    log(`  đề ekspor (vòng ${plan.rounds}): bỏ ${plan.proposal.drop.length} khoảng, ${plan.proposal.zooms.length} zoom, ${plan.proposal.highlights.length} teks nhấn, ${plan.proposal.fixes.length} teks ubah${plan.proposal.notes ? ' · ' + plan.proposal.notes : ''}`);

    // kiểu có musik default (vd thong-tin-do-hoa: lofi ringan) mà pengguna không pilih musik → musik total hợp, lặp theo panjang
    let music = opts.music ? path.resolve(opts.music) : null;
    if (!music && !opts.noMusic && style.music?.default) {
      const { writeMusic, MUSIC_STYLES } = await import('../engine/audio/music.mjs');
      if (MUSIC_STYLES.includes(style.music.default)) { music = writeMusic(style.music.default, path.join(dir, `music-${style.music.default}.wav`), 60, 1); log(`  musik latar default của kiểu: ${style.music.default}`); }
    }
    const state = {
      version: 1, style: style.id, ratio: OUT.ratio, music, content: opts.content || '', names,
      draft: !!opts.draft, llm: opts.llm || 'on', proposal: plan.proposal, overrides: {}, extraCuts: [], revisions: [],
      target, segments: selection?.segments || null, exclude: selection ? [...selection.exclude] : [], graphics: plan.graphics || [],
      figures: plan.figures || [], units: plan.units || [], cutRepairs: [],
      ...(opts.keepAll ? { keepAll: true, reel: opts.reel || null, musicGainDb: Number.isFinite(opts.musicGainDb) ? opts.musicGainDb : null } : {}),
      // simpan để mọi lần dựng lại EDL (ubah bằng lời, chỉnh tay) giữ benar cách xử lý của reel từ clip panjang
      ...(keepRange ? { keepRange } : {}), ...(treat ? { treat } : {}), ...(pyLang.FX_LANG ? { lang: pyLang.FX_LANG } : {}),
    };
    fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify(state, null, 1));
    let edl = await buildEdl({ id, dir, ing, analysis: an.data, words, style, state, checks, warnings, log });
    // kiểu có trần panjang (maxSec, vd meo-15s 20 s): quá thì LLM ubah 1 vòng "bỏ tambah X detik"; vẫn quá thì chỉ peringatan
    const over = maxSecRequest(style, outputDuration(timelineOf(edl)));
    if (over && llmOn) {
      log('  ' + over);
      const p2 = await step('LLM lập EDL', () => propose({ words, style, content: opts.content, names, duration: ing.source.duration, llm: 'on', log, exclude: selection?.exclude,
        extra: `${over}\nĐề ekspor trước: ${JSON.stringify(state.proposal)}` }));
      warnings.push(...p2.warnings);
      state.proposal = p2.proposal; state.maxSecRetry = { before: +outputDuration(timelineOf(edl)).toFixed(2) };
      edl = await buildEdl({ id, dir, ing, analysis: an.data, words, style, state, checks, warnings, log });
      state.maxSecRetry.after = +outputDuration(timelineOf(edl)).toFixed(2);
      fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify(state, null, 1));
      checks.maxSec = { max: style.maxSec, ...state.maxSecRetry };
    }
    // b-roll (Tắt / Chỉ cảnh của tôi / Của tôi + cảnh miễn phí): pilih chỗ theo lời nói, atur theo luật, simpan vào state
    const brollMode = BROLL_MODES.includes(opts.broll) ? opts.broll : 'off';
    if (brollMode !== 'off') {
      const bp = await planBrollFor(edl, { mode: brollMode, dir, llmOn, log });
      state.broll = bp.items; state.brollMode = brollMode;
      warnings.push(...bp.warnings);
      const fit = fitBroll(edl, state.broll); edl.broll = fit.list;
      for (const w of fit.warnings) { log('  ' + w); warnings.push(w); }
      const v = validateEdl(edl, { sfxNames: SFX_NAMES });
      if (!v.ok) throw new Error('EDL (b-roll) tidak valid: ' + v.errors.map((e) => `${e.code} ${e.path}: ${e.msg}`).join('; '));
      checks.broll = { mode: brollMode, engine: bp.engine, count: edl.broll.length, items: edl.broll.map((b) => ({ source: b.source, word: b.word })) };
      fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify(state, null, 1));
    }
    const still = maxSecRequest(style, outputDuration(timelineOf(edl)));
    if (still) warnings.push(`bản ra ${outputDuration(timelineOf(edl)).toFixed(1)} s vẫn quá trần ${style.maxSec} s của kiểu ${style.id} (không tự cắt, cần penonton lại)`);
    const repair = cutRepairer({ id, dir, ing, analysis: an.data, words, style, state, checks, warnings, log });
    const r = await renderEdl({ dir, edl, draft: state.draft, R, outName: 'out.mp4', repair });
    fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ ...state, out: 'out.mp4' }, null, 1));
    Object.assign(result, r, { ok: true });
  } catch (e) {
    result.error = e.message;
    log('GALAT: ' + e.message);
  }
  fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify(result, null, 2));
  return result;
}

/**
 * Reel impor vào (pertahankan): giữ trọn nguồn, không zoom/sfx/móc/trích dẫn otomatis, subtitle TẮT (teks đã nằm trong cảnh;
 * pengguna aktifkan trong Studio), khung không cắt (bản edit lấy benar rasio của reel), musik của reel ở benar âm lượng lama.
 */
function keepWhole(edl, ing, state) {
  const d = ing.source.duration;
  const e = { ...edl, keep: [{ start: 0, end: +d.toFixed(3) }], removed: [], zooms: [], sfx: [], hook: null, hookText: null, quote: null, graphics: [], reframe: { mode: 'center' } };
  e.captions = { ...edl.captions, off: true };
  if (e.music && Number.isFinite(state.musicGainDb)) e.music = { ...e.music, gainDb: state.musicGainDb };
  return e;
}

/**
 * Số trên đồ hoạ (kế hoạch theo chỉ số teks): điền đơn vị người nói pakai (ngay sau số hoặc câu xung quanh), nghe lại
 * riêng từng chỗ có số (lumedit hear), số không chắc thì không in lên đồ hoạ. Trả {graphics, figures, units}.
 */
async function checkGraphicNumbers({ graphics, words, proxy, dir, log, warnings, env = {} }) {
  const units = fillUnits(graphics, words);
  for (const u of units) log(`  đơn vị ${u.inferred ? 'suy từ câu xung quanh' : 'theo lời'}: ${u.type} "${u.text}" → ${u.unit} (lời: "${u.from}" ở ${u.at.toFixed(1)} s)`);
  const figs = figureList(graphics, words);
  const spans = [...new Set(figs.filter((f) => f.span).map((f) => `${f.span[0].toFixed(2)}-${f.span[1].toFixed(2)}`))];
  let heard = {};
  if (spans.length) {
    const hf = path.join(dir, 'figures.heard.json');
    const r = await runLumedit(['hear', proxy, '--spans', spans.join(','), '--out', hf], { env });
    if (r.ok) heard = readJson(hf, {});
    else warnings.push('nghe lại số galat, chỉ xét xác suất whisper: ' + r.error);
  }
  const low = checkFigures(figs, words, heard);
  const dl = dropLowFigures(graphics, low);
  const figures = low.map((f) => ({
    value: f.value, unit: f.unit, type: f.type, where: f.where, at: f.from != null ? +words[f.from].s.toFixed(2) : null,
    salahd: f.salahd, heard: f.heard, why: f.why, text: `${fmtVi(f.value)}${f.unit ? (/^[%°]/.test(f.unit) ? '' : ' ') + f.unit : ''}`,
  }));
  for (const f of figures) log(`  số không chắc, không in lên đồ hoạ: ${f.text} (${f.type}${f.at != null ? ` ở ${f.at.toFixed(1)} s` : ''}, lời "${f.salahd}"): ${f.why}`);
  for (const d of dl.dropped) log(`    → ${d}`);
  log(`  periksa số: ${figs.length} số trên đồ hoạ, ${spans.length} chỗ nghe lại, ${figures.length} số không chắc`);
  return { graphics: dl.plan, figures, units };
}

/** notes của EDL: catatan LLM + những gì pengguna cần biết (số không chắc, đơn vị suy ra, ubah lẹm teks). */
function edlNotes(base, state) {
  const parts = [base || ''];
  if (state.figures?.length) parts.push(`Số máy nghe không chắc, không in lên đồ hoạ (cần penonton lại): ${state.figures.map((f) => `${f.text}${f.at != null ? ` ở ${f.at.toFixed(1)} s nguồn` : ''} — ${f.why}`).join('; ')}.`);
  if (state.units?.length) parts.push(`Đơn vị điền tambah: ${state.units.map((u) => `"${u.text}" → ${u.unit}${u.inferred ? ` (suy từ "${u.from}")` : ''}`).join('; ')}.`);
  if (state.cutRepairs?.length) parts.push(`Sửa lẹm teks setelah nghe lại bản cắt: ${state.cutRepairs.map((r) => r.why).join('; ')}.`);
  return parts.filter(Boolean).join(' ');
}

/** Sau render nền: teks mất/lẹm ở vết hubungkan → giữ lại/nới vết cắt (repairCuts), dựng lại EDL. Một lần; kembalikan EDL baru hoặc null. */
function cutRepairer(ctx, rounds = 2) {
  let used = 0;
  return async (overcut) => {
    if (used >= rounds) return null;
    used++;
    const cur = readJson(path.join(ctx.dir, 'edl.json'));
    const fixes = repairCuts(cur, overcut, ctx.analysis);
    if (!fixes.length) return null;
    ctx.state.cutRepairs = [...(ctx.state.cutRepairs || []), ...fixes];
    for (const f of fixes) ctx.log(`  ubah lẹm teks: ${f.why}`);
    return buildEdl(ctx);
  };
}

/**
 * Đặt đồ hoạ né mặt trên khung của EDL: bỏ đồ hoạ rơi vào đoạn bỏ, đo khung mặt bản ra (lumedit faces, sau reframe +
 * zoom → faces-out.json, Studio lamang baca), rồi layoutGraphics. Cảnh báo đẩy vào gw. Trả faces.
 */
async function placeGraphics(edl, dir, st, gw) {
  const tlk = timelineOf(edl);
  const lost = edl.graphics.filter((g) => !inKeep(tlk, g.data.at));
  for (const g of lost) gw.push(`đồ hoạ ${g.type} ở ${g.data.at} s rơi vào đoạn bị bỏ, không tampilkan`);
  edl.graphics = edl.graphics.filter((g) => inKeep(tlk, g.data.at));
  const tmp = path.join(dir, 'edl.faces.json');
  // posisi lama (khung khác) không còn benar: bỏ thu hình lama sebelum đo (lumedit faces đo trên khung chưa thu)
  fs.writeFileSync(tmp, JSON.stringify({ ...edl, graphics: edl.graphics.map((g) => ({ ...g, squeeze: null })) }));
  const facesFile = path.join(dir, 'faces-out.json');
  const fr = await runLumedit(['faces', tmp, '--out', facesFile, '--step', '0.25']);
  fs.rmSync(tmp, { force: true });
  if (!fr.ok) throw new Error('đo khung mặt cho đồ hoạ galat: ' + fr.error);
  const faces = JSON.parse(fs.readFileSync(facesFile, 'utf8'));
  for (const g of edl.graphics) { g.box = null; g.face = null; g.squeeze = null; }
  gw.push(...layoutGraphics(edl.graphics, tlk, faces, captionTop(edl.captions.style), { stepTracker: !!st?.graphics?.stepTracker }));
  return faces;
}

/** state (đề ekspor + núm kiểu + cắt tambah + đồ hoạ) → EDL đã periksa (đồ hoạ đã atur né mặt). */
async function buildEdl({ id, dir, ing, analysis, words, style, state, checks, warnings, log }) {
  const st = applyOverrides(style, state.overrides);
  const byI = new Map(words.map((w) => [w.i, w.w]));
  checks.fixes = state.proposal.fixes.map((f) => ({ word: f.word, heard: byI.get(f.word), text: f.text }));
  if (checks.fixes.length) log(`  teks LLM ubah (cần penonton lại): ${checks.fixes.map((f) => `${f.heard} → ${f.text || '(sembunyikan)'}`).join(', ')}`);
  checks.figures = state.figures || [];
  checks.units = state.units || [];
  if (state.cutRepairs?.length) checks.cutRepairs = state.cutRepairs;
  let edl = compileEdl({ id, ingestRes: ing, analysis, words, proposal: state.proposal, style: st, music: state.music, draft: state.draft,
    exclude: state.exclude || [], graphics: state.graphics || [], restore: state.cutRepairs || [] });
  const gw = edl._warnings || []; delete edl._warnings;
  if (state.keepAll) edl = keepWhole(edl, ing, state);
  if (state.treat) edl = applyTreat(edl, state.treat, ing, state.keepRange);
  const kept = gw.filter((w) => w.startsWith('không bỏ '));
  edl.notes = edlNotes(edl.notes, state) + (kept.length ? ` Code giữ lại (nói liền, cắt sẽ vào giữa từ): ${kept.map((w) => w.slice('không bỏ '.length)).join('; ')}.` : '');
  edl = applyExtraCuts(edl, state.extraCuts);
  if (state.broll?.length) { const fb = fitBroll(edl, state.broll); edl.broll = fb.list; gw.push(...fb.warnings); }
  gw.push(...applyManual(edl, state.manual)); // chỉnh tay đã làm (musik, suara, look, zoom/đồ hoạ telah dihapus…) giữ qua lần dựng lại
  if (edl.graphics.length) {
    // đồ hoạ: đo khung mặt bản ra (sau reframe + zoom) rồi atur né mặt, phía trên subtitle
    const tlk = timelineOf(edl);
    const faces = await placeGraphics(edl, dir, st, gw);
    checks.graphics = {
      count: edl.graphics.length, faceFound: faces.found_share,
      items: edl.graphics.map((g) => ({ type: g.type, at: +toOutputNearest(tlk, g.start).toFixed(2), until: +toOutputNearest(tlk, g.end).toFixed(2), estimate: g.estimate, box: g.box, faceAvoided: !!g.face, pinned: !!g.data.pin })),
      dropped: gw,
    };
    log(`  đồ hoạ: ${edl.graphics.map((g) => `${g.type} ${toOutputNearest(tlk, g.start).toFixed(1)}–${toOutputNearest(tlk, g.end).toFixed(1)} s @y${g.box.y}×${g.box.scale}`).join(', ')}`);
  }
  for (const w of gw) { log('  ' + w); warnings?.push(w); }
  const v = validateEdl(edl, { sfxNames: SFX_NAMES });
  if (!v.ok) throw new Error('EDL tidak valid: ' + v.errors.map((e) => `${e.code} ${e.path}: ${e.msg}`).join('; '));
  const outDur = outputDuration(timelineOf(edl));
  if (state.segments) checks.selection = { target: state.target, segments: state.segments.map((x) => ({ role: x.role, from: x.from, to: x.to, why: x.why })) };
  checks.edl = { keep: edl.keep.length, removed: edl.removed.length, removedSeconds: +(ing.source.duration - outDur).toFixed(2), outSeconds: +outDur.toFixed(2), zooms: edl.zooms.length, sfx: edl.sfx.length, captionWords: edl.captions.words.length };
  if (edl.hook) checks.hook = { start: edl.hook.start, end: edl.hook.end, seconds: +(edl.hook.end - edl.hook.start).toFixed(2), repeat: edl.hook.repeat, text: edl.captions.words.filter((w) => w.start >= edl.hook.start - 0.05 && w.end <= edl.hook.end + 0.05).map((w) => w.w).join(' ') };
  if (edl.quote) checks.quote = { start: edl.quote.start, end: edl.quote.end, text: edl.captions.words.filter((w) => (w.start + w.end) / 2 >= edl.quote.start && (w.start + w.end) / 2 <= edl.quote.end).map((w) => w.w).join(' ') };
  if (edl.hookText) checks.hookText = edl.hookText.text;
  log(`  EDL: ${ing.source.duration.toFixed(2)} s → ${outDur.toFixed(2)} s, ${edl.keep.length} đoạn giữ, ${edl.zooms.length} zoom, ${edl.sfx.length} sfx${edl.hook ? `, móc ${edl.hook.start.toFixed(2)}–${edl.hook.end.toFixed(2)} s nguồn lên đầu ("${checks.hook.text}")` : ''}${edl.quote ? `, trích dẫn "${checks.quote.text}"` : ''}${edl.hookText ? `, teks móc "${edl.hookText.text}"` : ''}`);
  for (const r of edl.removed) log(`    bỏ ${r.start.toFixed(2)}–${r.end.toFixed(2)} s (${r.reason})${r.words ? ': ' + r.words : ''}`);
  return edl;
}

/**
 * Bước 4–9 từ 1 EDL. Ghi edl.json, <outName>… Trả {out, edl, ...}.
 * repair(overcut): sau render nền, nghe lại thấy mất/lẹm teks ở vết hubungkan → kembalikan EDL đã ubah (render nền lại 1 lần) hoặc null.
 */
async function renderEdl({ dir, edl, draft, R, outName = 'out.mp4', repair = null }) {
  const { log, checks, warnings, step } = R;
  const edlFile = path.join(dir, 'edl.json');
  fs.writeFileSync(edlFile, JSON.stringify(edl, null, 1));
  const preview = () => step('pratinjau', async () => {
    const r = await runLumedit(['stills', edlFile, '--out', path.join(dir, 'preview.jpg'), '--count', '16', '--draft-captions']);
    if (!r.ok) throw new Error('pratinjau galat: ' + r.error);
  });
  await preview();

  const base = path.join(dir, 'base.mp4');
  let rb = await renderBase({ edlFile, base, draft, R });
  const bad = (oc) => (oc?.lost?.length || 0) + (oc?.chopped?.length || 0);
  // nghe lại thấy lẹm → ubah vết cắt, dựng lại nền (maksimal 2 lần; mỗi lần ~1,5 menit cho clip 45 s)
  while (repair && bad(rb.overcut)) {
    const next = await repair(rb.overcut);
    if (!next) break;
    edl = next;
    fs.writeFileSync(edlFile, JSON.stringify(edl, null, 1));
    (checks.overcutBefore ||= []).push(rb.overcut);
    log('  dựng lại nền setelah ubah lẹm teks');
    await preview();
    rb = await renderBase({ edlFile, base, draft, R });
  }
  if (bad(rb.overcut)) {
    const left = [...(rb.overcut.lost || []), ...(rb.overcut.chopped || [])].map((x) => `"${x.word}" ở ${x.at} s`).join(', ');
    warnings.push(`còn lẹm teks (cần penonton lại): ${left}`);
    edl.notes = `${edl.notes ? edl.notes + ' ' : ''}Nghe lại bản cắt còn thấy lẹm teks (cần penonton lại): ${left}.`;
    fs.writeFileSync(edlFile, JSON.stringify(edl, null, 1));
  }
  return finishRender({ dir, edl, edlFile, base, rb, draft, R, outName });
}

/**
 * Render nền 1 lượt + nghe lại bản cắt (lumedit render). check=false: không nghe lại (chỉnh tay không đổi phần cắt).
 * Mã hoá: NVENC nếu có (edit/encoder.mjs, FX_VCODEC_ARGS), galat thì làm lại bằng libx264.
 */
async function renderBase({ edlFile, base, draft, R, check = true }) {
  const { log, timings, checks, step } = R;
  const enc = await pickEncoder();
  const dir = path.dirname(base);
  const edl = readJson(edlFile);
  // bản sạch 540×960 cho Studio (trước zoom/thu hình/kính): chỉ tulis khi phần cắt/khung đổi (cùng lượt baca, gần như miễn phí)
  const cSig = cleanSig(edl);
  const wantClean = !(sigOk(dir, 'clean', cSig) && fs.existsSync(path.join(dir, CLEAN)));
  const cleanTmp = path.join(dir, 'preview-clean.v.mp4');
  // nghe lại bản cắt bằng benar bahasa của edit (reel tiếng Anh cắt từ clip panjang); edit thường tidak ada lang → như lama
  const lang = readJson(path.join(dir, 'state.json'), {})?.lang;
  const langEnv = ['vi', 'en'].includes(lang) ? { FX_LANG: lang } : {};
  const rb = await step('render nền', async (pg) => {
    const go = (kind) => runLumedit(['render', edlFile, '--out', base, '--no-glass', ...(wantClean ? ['--clean-out', cleanTmp] : []),
      ...(draft ? ['--draft-captions'] : []), ...(check ? [] : ['--no-check'])], {
      env: { ...langEnv, ...(kind === 'gpu' ? { FX_VCODEC_ARGS: JSON.stringify(videoArgs('gpu', { quality: 18 })) } : {}) },
      onProgress: (p) => {
        if (p.step === 'render') { pg(Math.round(p.pct * 0.6), `${p.done}/${p.total} khung`); if (p.pct % 25 === 0) log(`  render ${p.pct}% (${p.done}/${p.total})`); }
        else { pg(65, 'nghe lại bản cắt'); log(`  ${p.step}${p.note ? ': ' + p.note : ''}`); }
      },
    });
    let r = await go(enc.kind);
    if (!r.ok && enc.kind === 'gpu') { log(`  render nền bằng NVENC galat (${String(r.error).split(/\r?\n/).pop()}), làm lại bằng libx264`); r = await go('cpu'); r.kind = 'cpu'; }
    if (!r.ok) throw new Error('render nền galat: ' + r.error);
    return { ...r.result, encoder: r.kind || enc.kind };
  });
  timings['render nền (vẽ khung)'] = rb.seconds.render;
  if (rb.seconds.overcut_check !== undefined) timings['periksa lẹm teks (nghe lại)'] = rb.seconds.overcut_check;
  (checks.encoders ||= {}).base = rb.encoder === 'gpu' ? 'h264_nvenc' : 'libx264';
  if (check) { checks.overcut = rb.overcut; log(`  lẹm teks: ${rb.overcut?.verdict}`); }
  saveSig(dir, 'base', baseSig(edl, draft));
  saveSig(dir, 'baseSeconds', rb.seconds_out);
  if (wantClean && fs.existsSync(cleanTmp)) {
    // tiếng gốc của nền vào bản sạch (chép luồng, không mã hoá lại)
    const tmp = path.join(dir, 'preview-clean.part.mp4');
    const r = await run('ffmpeg', ['-hide_banner', '-y', '-i', cleanTmp, '-i', base, '-map', '0:v:0', '-map', '1:a:0?', '-c', 'copy', '-shortest', '-movflags', '+faststart', tmp]);
    fs.rmSync(cleanTmp, { force: true });
    try {
      if (r.code !== 0) throw new Error(r.out.trim().split(/\r?\n/).pop());
      fs.rmSync(path.join(dir, CLEAN), { force: true }); fs.renameSync(tmp, path.join(dir, CLEAN));
      saveSig(dir, 'clean', cSig);
    } catch (e) { log(`  bản sạch pratinjau: không tulis được (${e.message})`); fs.rmSync(tmp, { force: true }); }
  }
  return rb;
}

/** Bản pratinjau không zoom/kính/thu hình (Studio vẽ zoom bằng CSS). */
export const CLEAN = 'preview-clean.mp4';

// ---- kính mờ dưới đồ hoạ: vẽ ở langkah ghép bằng ffmpeg (như lumedit Glass: mờ ¼ cỡ σ6, bo góc 38·scale, mờ vào 0,15 s / ra 0,22 s) ----
/** Vùng kính của từng đồ hoạ (detik bản ra, px). Tem giá / sticker / thẻ tulism tidak ada kính. */
export function glassItems(edl) {
  const tl = timelineOf(edl); const out = [];
  for (const g of edl.graphics || []) {
    const b = g.box;
    if (!b || ['price_tag', 'sticker'].includes(g.type) || g.data?.pin) continue;
    const x0 = Math.max(0, Math.round(b.x)); const y0 = Math.max(0, Math.round(b.y));
    const x1 = Math.min(OUT.width, Math.round(b.x + b.w)); const y1 = Math.min(OUT.height, Math.round(b.y + b.h));
    if (x1 - x0 < 8 || y1 - y0 < 8) continue;
    out.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0, r: Math.max(4, Math.trunc(38 * (b.scale ?? 1))), t0: +toOutputNearest(tl, g.start).toFixed(3), t1: +toOutputNearest(tl, g.end).toFixed(3) });
  }
  return out;
}
async function glassMask(dir, { w, h, r }) {
  const f = path.join(dir, 'glass', `mask-${w}x${h}-${r}.png`);
  if (fs.existsSync(f)) return f;
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const R = r;
  const expr = `255*clip(${R}+0.5-hypot(max(max(${R}-X\\,X-(W-1-${R}))\\,0)\\,max(max(${R}-Y\\,Y-(H-1-${R}))\\,0))\\,0\\,1)`;
  const q = await run('ffmpeg', ['-hide_banner', '-y', '-f', 'lavfi', '-i', `color=c=black:s=${w}x${h}:d=1:r=1,format=gray,geq=lum='${expr}'`, '-frames:v', '1', f]);
  if (q.code !== 0) throw new Error('mặt nạ kính galat: ' + q.out.trim().split(/\r?\n/).pop());
  return f;
}

/** Khoảng bản ra của 1 đồ hoạ, theo khung (lớp đồ hoạ riêng chỉ render benar khoảng này). */
export function gfxWindow(edl, g) {
  const tl = timelineOf(edl); const dur = outputDuration(tl);
  const a = Math.max(0, Math.floor(toOutputNearest(tl, g.start) * OUT.fps) / OUT.fps);
  const b = Math.min(Math.ceil(dur * OUT.fps) / OUT.fps, Math.ceil(toOutputNearest(tl, g.end) * OUT.fps) / OUT.fps);
  return { from: +a.toFixed(4), dur: +Math.max(1 / OUT.fps, b - a).toFixed(4) };
}
/**
 * Khoảng (detik bản ra) phải render lại lớp subtitle: thẻ có ở bản này mà tidak ada y hệt ở bản trước, và ngược lại
 * (+0,05 s trước, +0,35 s sau cho efek vào/ra). null = render cả lớp (đổi kiểu teks, trích dẫn, teks móc, panjang,
 * hoặc khoảng đổi chiếm > 55% durasi).
 */
export function dirtyRanges(prev, sc) {
  if (!prev || prev.global !== sc.global || Math.abs(prev.duration - sc.duration) > 1e-6 || !Array.isArray(prev.cards)) return null;
  const key = (c) => `${c.s}|${c.e}|${c.k}`;
  const left = new Map(); for (const c of prev.cards) left.set(key(c), (left.get(key(c)) || 0) + 1);
  const spans = [];
  for (const c of sc.cardsMeta) { const n = left.get(key(c)) || 0; if (n) left.set(key(c), n - 1); else spans.push([c.s, c.e]); }
  for (const c of prev.cards) { const n = left.get(key(c)) || 0; if (n) { left.set(key(c), n - 1); spans.push([c.s, c.e]); } }
  if (!spans.length) return [];
  const d = sc.duration;
  const rs = spans.map(([a, b]) => [Math.max(0, Math.floor((a - 0.05) * OUT.fps) / OUT.fps), Math.min(d, Math.ceil((b + 0.35) * OUT.fps) / OUT.fps)]).sort((x, y) => x[0] - y[0]);
  const merged = [];
  for (const r of rs) { const m = merged[merged.length - 1]; if (m && r[0] <= m[1] + 3) m[1] = Math.max(m[1], r[1]); else merged.push([...r]); }
  // mỗi lượt HyperFrames tốn ~15 s khởi động: nhiều khoảng thì gộp thành 1
  const out = merged.length > 2 ? [[merged[0][0], merged[merged.length - 1][1]]] : merged;
  return out.reduce((s, [a, b]) => s + b - a, 0) > 0.55 * d ? null : out;
}
async function renderLayerRange(sceneDir, layerDir, a, b, { onPct } = {}) {
  const tmp = layerDir + '.part';
  fs.rmSync(tmp, { recursive: true, force: true });
  const r = await runHF(['render', sceneDir, '-o', tmp, ...LAYERS.png.hf, '-f', String(OUT.fps), '-q', 'looks', '--quiet', '--start', a.toFixed(3), '--end', b.toFixed(3)], {
    onLine: (l) => { const m = /^@hf-progress (.*)$/.exec(l); if (m) { try { onPct?.(JSON.parse(m[1]).pct); } catch { /* lewati */ } } },
  });
  if (r.code !== 0 || !fs.existsSync(tmp)) throw new Error('HyperFrames render lại đoạn subtitle galat: ' + r.out.trim().split(/\r?\n/).slice(-3).join(' | '));
  const first = Math.round(a * OUT.fps); // khung k (từ 1) của đoạn = khung first + k của lớp lengkap
  for (const f of fs.readdirSync(tmp)) {
    const m = /^frame_(\d+)\.png$/.exec(f); if (!m) continue;
    const dst = path.join(layerDir, `frame_${String(first + Number(m[1])).padStart(6, '0')}.png`);
    if (fs.existsSync(dst)) fs.copyFileSync(path.join(tmp, f), dst);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
}

/** Đồ hoạ vẽ chung lớp subtitle (lama) khi kiểu có thanh langkah (stepTracker: cần thấy mọi đồ hoạ bersamaan). */
const gfxInCaptions = (style) => !!style?.graphics?.stepTracker;

/**
 * Tiếng động theo detik bản ra./**
 * Tiếng động theo detik bản ra. Câu móc lặp lại (repeat): tiếng nằm trong khoảng móc phát cả ở đầu clip lẫn chỗ lama;
 * tiếng riêng của câu móc (hook.sfx, vd "boom") chỉ phát ở đầu clip.
 */
export function outputSfx(edl) {
  const tl = timelineOf(edl); const H = edl.hook;
  const out = edl.sfx.map((s) => ({ t: toOutputNearest(tl, s.at), name: s.name, gainDb: s.gainDb }));
  if (H?.repeat) for (const s of edl.sfx) if (s.at >= H.start && s.at <= H.end) out.push({ t: s.at - H.start, name: s.name, gainDb: s.gainDb });
  if (H?.sfx) out.push({ t: Math.max(0, H.sfx.at - H.start), name: H.sfx.name, gainDb: H.sfx.gainDb });
  return out.sort((a, b) => a.t - b.t);
}

/**
 * Bước 6–9: subtitle, tiếng, ghép, periksa. reuse.layer / reuse.mix: pakai lại lớp teks / bản trộn tiếng của lượt trước
 * (chỉnh tay chỉ đổi musik thì không render lại teks, chỉ đổi teks thì không trộn lại tiếng). qc=false: bỏ qc-check.
 */
async function finishRender({ dir, edl, edlFile, base, rb, draft, R, outName, reuse = {}, qc = true }) {
  const { log, timings, checks, warnings, step } = R;
  const layerFile = path.join(dir, LAYER.file);
  const mixFile = path.join(dir, 'audio', 'mix.wav');
  let style = null; try { style = loadStyle(edl.style); } catch { /* kiểu đã bị hapus: màu default */ }
  const accent = style?.graphics?.accent;
  const comb = gfxInCaptions(style);
  // pakai lại chỉ khi teks ký khớp benar EDL saat ini (lượt trước hỏng giữa chừng thì file lama không khớp → dựng lại)
  const lSig = layerSig(edl, draft, comb); const mSig = mixSig(edl);
  const capEdl = comb ? edl : { ...edl, graphics: [] };
  const capsOn = !draft && !edl.captions.off;
  const hasLayer = () => (comb && (edl.graphics || []).length > 0) || (capsOn && (edl.captions.words.length > 0 || !!edl.hookText || !!edl.quote));
  const capFresh = reuse.layer !== false && sigOk(dir, 'layer', lSig) && (!hasLayer() || fs.existsSync(layerFile));
  // lớp riêng từng đồ hoạ: chỉ khoảng nó tampilkan, teks ký riêng (ubah 1 đồ hoạ không render lại subtitle / đồ hoạ khác)
  const gl = comb ? [] : (edl.graphics || []).map((g) => {
    const w = gfxWindow(edl, g); const sig = gfxSig(g, accent, w);
    return { g, ...w, sig, dir: path.join(dir, 'gfx-layers', sig.slice(0, 16)) };
  });
  const gfxFresh = (x) => { try { return fs.readdirSync(x.dir).some((f) => /\.png$/i.test(f)); } catch { return false; } };
  const todo = gl.filter((x) => !gfxFresh(x));
  let overlay = capFresh ? (hasLayer() ? layerFile : null) : null;
  if (capFresh) log('  subtitle: pakai lại lớp teks lượt trước (không đổi)');
  if (gl.length && !todo.length) log(`  đồ hoạ: pakai lại ${gl.length} lớp đồ hoạ (không đổi)`);
  if (!capFresh || todo.length) await step('subtitle', async (pg) => {
    const parts = (capFresh ? 0 : 1) + todo.length; let done = 0;
    const sub = (p) => pg(Math.round(((done + p / 100) / Math.max(1, parts)) * 100), 'HyperFrames');
    if (!capFresh) {
      if (!hasLayer()) { fs.rmSync(layerFile, { force: true, recursive: true }); overlay = null; saveSig(dir, 'layer', lSig); }
      else {
        const sc = writeCaptionScene(capEdl, path.join(dir, 'captions'), { captions: capsOn, accent, style });
        checks.captions = { cards: sc.cards, graphics: (edl.graphics || []).length, overlaps: 0, box: sc.box, safeZone: `${OUT.ratio}: ${Math.round(SAFE.x0 * OUT.width)}–${Math.round(SAFE.x1 * OUT.width)} px ngang, đáy ≤ ${Math.round(captionFloor() * 100)}% khung`, quote: sc.quote, hookText: sc.hookText, ticker: sc.ticker, layer: LAYER.name, gfxLayers: comb ? 0 : gl.length };
        const metaFile = path.join(dir, 'captions.meta.json');
        const prev = readJson(metaFile);
        const ranges = LAYER.name === 'png' && fs.existsSync(layerFile) && sigOk(dir, 'layerMeta', prev ? sha(prev) : '-') ? dirtyRanges(prev, sc) : null;
        fs.rmSync(metaFile, { force: true });
        if (ranges) {
          // chỉ render lại khoảng có thẻ đổi (HyperFrames --start/--end), chép khung đè vào lớp lama
          const t = Date.now();
          for (const [a, b] of ranges) await renderLayerRange(path.join(dir, 'captions'), layerFile, a, b, { onPct: sub });
          log(`  subtitle: render lại ${ranges.map(([a, b]) => `${a.toFixed(2)}–${b.toFixed(2)} s`).join(', ')} (${((Date.now() - t) / 1000).toFixed(1)} s), giữ phần tersisa`);
          overlay = layerFile;
        } else {
          fs.rmSync(layerFile, { force: true, recursive: true });
          overlay = await renderCaptionLayer(path.join(dir, 'captions'), layerFile, { log, onPct: sub, format: LAYER.hf });
        }
        const meta = { global: sc.global, cards: sc.cardsMeta, duration: sc.duration };
        fs.writeFileSync(metaFile, JSON.stringify(meta));
        saveSig(dir, 'layer', lSig); saveSig(dir, 'layerMeta', sha(meta));
      }
      done++;
    }
    for (const x of todo) {
      const scene = path.join(dir, 'gfx-scene');
      fs.rmSync(scene, { recursive: true, force: true }); fs.rmSync(x.dir, { recursive: true, force: true });
      writeGraphicScene(edl, x.g, scene, { accent, from: x.from, dur: x.dur });
      const t = Date.now();
      await renderCaptionLayer(scene, x.dir, { log: () => {}, onPct: sub, format: LAYERS.png.hf });
      log(`  đồ hoạ ${x.g.id} (${x.g.type}) ${x.from.toFixed(2)}–${(x.from + x.dur).toFixed(2)} s: ${((Date.now() - t) / 1000).toFixed(1)} s`);
      done++;
    }
  });
  // dọn lớp đồ hoạ không còn pakai
  try { const keepDirs = new Set(gl.map((x) => path.basename(x.dir))); for (const f of fs.readdirSync(path.join(dir, 'gfx-layers'))) if (!keepDirs.has(f)) fs.rmSync(path.join(dir, 'gfx-layers', f), { recursive: true, force: true }); } catch { /* belum ada */ }
  const glass = glassItems(edl);
  // b-roll: clip benar khung + benar panjang (cache theo file + panjang), đè ở langkah ghép dưới kính/đồ hoạ/subtitle
  const brolls = (edl.broll || []).length ? await prepBroll(dir, edl, { log }) : [];

  const duration = rb.seconds_out;
  let mix;
  if (reuse.mix !== false && sigOk(dir, 'mix', mSig) && fs.existsSync(mixFile)) { mix = { wav: mixFile }; log('  tiếng: pakai lại bản trộn lượt trước (không đổi)'); }
  else {
    mix = await step('tiếng', () => buildEditMix({
      base, duration, workDir: path.join(dir, 'audio'), lufs: edl.output.lufs, log,
      sfx: edl.audio?.sfxOff ? [] : outputSfx(edl), music: edl.music, voiceGainDb: edl.audio?.voiceGainDb || 0,
    }));
    saveSig(dir, 'mix', mSig);
  }

  const out = path.join(dir, outName);
  const enc = await pickEncoder();
  // hình bản ra = nền + lớp teks: cả hai không đổi so với bản trước (chỉ chỉnh tiếng) → chép luồng hình của bản trước, không mã hoá lại
  const sigs = readJson(sigFile(dir), {});
  const vSig = sha([sigs.base || null, lSig, !!overlay, gl.map((x) => [x.sig, x.from]), glass, ...(brolls.length ? [brolls.map((b) => [b.sig, b.t0, b.t1])] : [])]);
  const masks = [];
  for (const gi of glass) masks.push(await glassMask(dir, gi));
  const fx = !!overlay || gl.length > 0 || glass.length > 0 || brolls.length > 0;
  const prevVideo = sigs.video === vSig && sigs.videoFile && sigs.videoFile !== outName && fs.existsSync(path.join(dir, sigs.videoFile)) ? path.join(dir, sigs.videoFile) : null;
  await step('ghép', async () => {
    const tmp = out.replace(/\.mp4$/, '.part.mp4');
    const mux = (kind) => {
      if (kind === 'reuse') {
        return run('ffmpeg', ['-hide_banner', '-y', '-i', prevVideo, '-i', mix.wav, '-map', '0:v:0', '-c:v', 'copy', '-map', '1:a:0', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2',
          '-shortest', '-movflags', '+faststart', tmp], { timeoutMs: 60 * 60e3 });
      }
      const args = ['-hide_banner', '-y', '-i', base];
      const D = (rb.seconds_out + 1).toFixed(2);
      let n = 1; const fc = []; let cur = '[0:v]';
      cur = brollOverlay(brolls, { args, fc, cur, next: () => n++ });
      // kính mờ (vùng ¼ cỡ, gblur σ6, mặt nạ bo góc, alpha mờ vào/ra) — trên nền, dưới thẻ đồ hoạ
      glass.forEach((gi, k) => {
        args.push('-loop', '1', '-framerate', String(OUT.fps), '-t', D, '-i', masks[k]);
        const m = n++; const t1o = Math.max(gi.t0, gi.t1 - 0.22);
        fc.push(`${cur}split[gk${k}][gs${k}]`,
          `[gs${k}]crop=${gi.w}:${gi.h}:${gi.x}:${gi.y},scale=${Math.max(1, Math.floor(gi.w / 4))}:${Math.max(1, Math.floor(gi.h / 4))}:flags=area,gblur=sigma=6,scale=${gi.w}:${gi.h}:flags=bilinear,format=yuva420p[gb${k}]`,
          `[${m}:v]format=gray,scale=${gi.w}:${gi.h}[gm${k}]`,
          `[gb${k}][gm${k}]alphamerge,fade=t=in:st=${gi.t0.toFixed(3)}:d=0.15:alpha=1,fade=t=out:st=${t1o.toFixed(3)}:d=0.22:alpha=1[ga${k}]`,
          `[gk${k}][ga${k}]overlay=${gi.x}:${gi.y}:format=auto:enable='between(t,${gi.t0.toFixed(3)},${gi.t1.toFixed(3)})'[gv${k}]`);
        cur = `[gv${k}]`;
      });
      gl.forEach((x, k) => {
        args.push('-itsoffset', x.from.toFixed(4), ...layerInput(LAYERS.png, x.dir));
        const i = n++; fc.push(`${cur}[${i}:v]overlay=0:0:format=auto:eof_action=pass[ov${k}]`); cur = `[ov${k}]`;
      });
      if (overlay) { args.push(...layerInput(LAYER, overlay)); const i = n++; fc.push(`${cur}[${i}:v]overlay=0:0:format=auto:eof_action=pass[oc]`); cur = '[oc]'; }
      args.push('-i', mix.wav);
      const ai = n;
      if (fx) { fc.push(`${cur}format=yuv420p[v]`); args.push('-filter_complex', fc.join(';'), '-map', '[v]', ...videoArgs(kind, { quality: 18 }), '-pix_fmt', 'yuv420p', '-r', String(OUT.fps)); }
      else args.push('-map', '0:v:0', '-c:v', 'copy');
      args.push('-map', `${ai}:a:0`, '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-shortest', '-movflags', '+faststart', tmp);
      return run('ffmpeg', args, { timeoutMs: 60 * 60e3 });
    };
    let kind = prevVideo ? 'reuse' : fx ? enc.kind : 'copy';
    if (prevVideo) log(`  ghép: hình không đổi, chép luồng hình của ${path.basename(prevVideo)} (không mã hoá lại)`);
    let r = await mux(kind);
    if (r.code !== 0 && kind === 'reuse') { kind = fx ? enc.kind : 'copy'; r = await mux(kind); }
    if (r.code !== 0 && kind === 'gpu') { log(`  ghép bằng NVENC galat (${r.out.trim().split(/\r?\n/).pop()}), làm lại bằng libx264`); kind = 'cpu'; r = await mux('cpu'); }
    if (r.code !== 0) throw new Error('ghép galat: ' + r.out.trim().split(/\r?\n/).slice(-3).join(' | '));
    (checks.encoders ||= {}).mux = kind === 'gpu' ? 'h264_nvenc' : kind === 'cpu' ? 'libx264' : kind === 'reuse' ? 'chép hình bản trước' : 'copy';
    fs.renameSync(tmp, out);
    saveSig(dir, 'video', vSig); saveSig(dir, 'videoFile', outName);
  });

  await step('periksa', async () => {
    const pr = await run('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height,r_frame_rate:format=duration,size', '-of', 'json', out]);
    const j = JSON.parse(pr.out);
    const vs = j.streams.find((s) => s.codec_type === 'video'); const as = j.streams.find((s) => s.codec_type === 'audio');
    checks.file = { width: vs.width, height: vs.height, fps: vs.r_frame_rate, video: vs.codec_name, audio: as?.codec_name || null, duration: +Number(j.format.duration).toFixed(2), bytes: Number(j.format.size) || null };
    checks.file.ok = vs.width === OUT.width && vs.height === OUT.height && vs.r_frame_rate === '30/1' && !!as;
    const loud = await measureLoudness(out);
    checks.loudness = { lufs: +loud.lufs.toFixed(1), truePeak: +loud.truePeak.toFixed(1), ok: Math.abs(loud.lufs - OUT.lufs) <= 1 && loud.truePeak <= -1 };
    const n = 16; const d = checks.file.duration;
    const sel = Array.from({ length: n }, (_, k) => `eq(n\\,${Math.floor(((k + 0.5) / n) * d * OUT.fps)})`).join('+');
    await run('ffmpeg', ['-hide_banner', '-y', '-i', out, '-vf', `select='${sel}',scale=${Math.round(OUT.width / 4)}:${Math.round(OUT.height / 4)},tile=4x4:padding=6:color=0x181818`, '-frames:v', '1', '-q:v', '3', path.join(dir, 'preview-final.jpg')]);
    if (qc) {
      const q = await runLumedit(['qc', out, '--out', path.join(dir, 'qc.json')]);
      if (q.ok) {
        checks.qc = { verdict: q.result.verdict, fails: q.result.findings.filter((f) => f.level === 'fail').map((f) => `${f.check}: ${f.what}`), warns: q.result.findings.filter((f) => f.level === 'warn').map((f) => `${f.check}: ${f.what}`) };
      } else warnings.push('qc-check galat: ' + q.error);
    }
    log(`  file ${checks.file.width}×${checks.file.height} ${checks.file.fps} ${checks.file.duration} s · ${checks.loudness.lufs} LUFS / ${checks.loudness.truePeak} dBTP · qc ${qc ? checks.qc?.verdict || '?' : 'lewati (chỉnh tay)'}`);
    for (const f of checks.qc?.fails || []) log(`    qc FAIL ${f}`);
  });
  timings.total = +Object.entries(timings).filter(([k]) => !k.includes('(') && k !== 'total').reduce((s, [, v]) => s + v, 0).toFixed(1);
  log(`XONG ${out} (${timings.total} s)`);
  return { out, edl: edlFile };
}

/**
 * Sửa bằng lời: không analisis lại. Ra out-r<n>.mp4 baru; EDL lama → versions/edl-<n>.json.
 * opts: {log?, progress?}. Trả như editVideo (+ revision).
 */
export function reviseEdit(id, instruction, opts = {}) {
  return withFrame(ratioOfEdit(id), () => reviseEditIn(id, instruction, opts));
}
/** Tỉ lệ khung saat ini của 1 edit: state.ratio (đổi trong Studio thì tulis lại), tidak ada thì theo edl.json, rồi 9:16. */
export function ratioOfEdit(id, patch = null) {
  if (patch?.ratio) return patch.ratio;
  const dir = editDir(id);
  const st = readJson(path.join(dir, 'state.json'), {});
  if (st.ratio) return st.ratio;
  return frameOf(readJson(path.join(dir, 'edl.json'), null) || '9:16').ratio;
}
async function reviseEditIn(id, instruction, opts) {
  const dir = editDir(id);
  const R = runner(dir, opts);
  const { log, timings, checks, warnings, step } = R;
  const result = { ok: false, id, dir, revision: null, timings, checks, warnings };
  let backup = null;
  try {
    instruction = String(instruction || '').trim();
    if (!instruction) throw new Error('kurang lời ubah');
    if (instruction.length > 1000) throw new Error('lời ubah terlalu panjang (maksimal 1000 karakter)');
    const state = readJson(path.join(dir, 'state.json'));
    const ing = readJson(path.join(dir, 'ingest.json'));
    const analysis = readJson(path.join(dir, 'analysis.json'));
    const curEdl = readJson(path.join(dir, 'edl.json'));
    if (!state || !ing || !analysis || !curEdl) throw new Error('bản dựng này belum selesalah pertama kali (kurang state/ingest/analysis/edl)');
    const style = { ...loadStyle(state.style), sfxNames: SFX_NAMES, hesitations: new Set(analysis.hesitations || []) };
    const words = wordList(analysis);
    const n = (state.revisions?.length || 0) + 1;
    log(`ubah lần ${n}: "${instruction}"`);
    const rev = await step('LLM lập EDL', () => proposeRevision({
      words, edl: curEdl, proposal: state.proposal, style: applyOverrides(style, state.overrides), overrides: state.overrides, instruction, names: state.names, log,
      exclude: new Set(state.exclude || []),
    }));
    const newCuts = rev.cutsOut.flatMap((c) => outputCutToSource(timelineOf(curEdl), c.start, c.end, words));
    log(`  LLM: ${rev.notes || '(không catatan)'}${newCuts.length ? ` · cắt tambah ${newCuts.map((c) => `${c.start.toFixed(2)}–${c.end.toFixed(2)} s nguồn`).join(', ')}` : ''}`);
    // giữ versi lama
    const vdir = path.join(dir, 'versions');
    fs.mkdirSync(vdir, { recursive: true });
    backup = path.join(vdir, `edl-${n}.json`);
    fs.copyFileSync(path.join(dir, 'edl.json'), backup);
    const next = { ...state, proposal: rev.proposal, overrides: rev.overrides, extraCuts: [...(state.extraCuts || []), ...newCuts] };
    if (!fs.existsSync(ing.proxy.file)) {
      // proxy bị dọn sau lượt trước (jobs.cleanupEdit): dựng lại từ nguồn, cùng thông số → cùng file (x264 tất định),
      // nên cache teks/mặt (proxy.words.json, proxy.face.json) pakai lại, không chép lời lại
      if (!fs.existsSync(ing.source.file)) throw new Error('không còn file nguồn ' + ing.source.file);
      const t = Date.now();
      await makeProxy(ing.source.file, ing.info, ing.proxy.file, { log, encoder: ing.encoder || 'cpu' });
      log(`  dựng lại proxy từ nguồn: ${((Date.now() - t) / 1000).toFixed(1)} s`);
    }
    const edl = await buildEdl({ id, dir, ing, analysis, words, style, state: next, checks, warnings, log });
    const outName = `out-r${n}.mp4`;
    next.revisions = [...(state.revisions || []), { n, instruction, notes: rev.notes, at: new Date().toISOString(), previous: state.out || 'out.mp4', out: outName }];
    const repair = cutRepairer({ id, dir, ing, analysis, words, style, state: next, checks, warnings, log });
    const r = await renderEdl({ dir, edl, draft: state.draft, R, outName, repair });
    next.out = outName;
    fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify(next, null, 1));
    Object.assign(result, r, { ok: true, revision: next.revisions[next.revisions.length - 1] });
  } catch (e) {
    result.error = e.message;
    log('GALAT: ' + e.message);
    // galat giữa chừng: kembalikan edl.json về bản trước lần ubah (state.json chỉ tulis khi render xong nên vẫn là versi lama)
    if (backup && fs.existsSync(backup)) fs.copyFileSync(backup, path.join(dir, 'edl.json'));
  }
  const prevResult = readJson(path.join(dir, 'result.json'), {});
  fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify({ ...prevResult, ...(result.ok ? result : {}), lastRevise: { ok: result.ok, error: result.error || null, at: new Date().toISOString() } }, null, 2));
  return result;
}

// cho script periksa thử: dựng lại EDL + render từ state.json sudah ada (không panggil LLM, không analisis lại)
// ---- teks ký từng lớp (render.sig.json): lớp nào chưa đổi so với EDL saat ini thì chỉnh tay pakai lại được -------------
const sha = (x) => crypto.createHash('sha1').update(JSON.stringify(x)).digest('hex');
/**
 * Nền: CHỈ những gì vẽ trong nền — phần cắt, móc, zoom, khung, thu hình của đồ hoạ (squeeze), trích dẫn, subtitle nháp.
 * Chữ/số/giờ đồ hoạ và kính mờ không ở đây (lớp đồ hoạ riêng + kính vẽ lúc ghép) → ubah đồ hoạ không render lại nền.
 */
const squeezes = (edl) => (edl.graphics || []).filter((g) => g.squeeze).map((g) => [g.start, g.end, g.squeeze]);
// rasio khung: chỉ tambah vào teks ký khi khác 9:16 (versi lama 9:16 pertahankan teks ký, không phải render lại)
const fr = (x) => { const r = typeof x === 'string' ? x : x?.output?.ratio || '9:16'; return r === '9:16' ? [] : [r]; };
export const baseSig = (edl, draft) => sha(['nền-v2', edl.proxy.file, edl.keep, edl.hook, edl.zooms, edl.reframe, squeezes(edl), edl.quote, draft ? edl.captions : null, !!draft, ...fr(edl)]);
/** Bản sạch pratinjau: phần cắt + khung. */
export const cleanSig = (edl) => sha(['sạch-v1', edl.proxy.file, edl.keep, edl.hook, edl.reframe, ...fr(edl)]);
/** Lớp subtitle: subtitle + teks móc + trích dẫn (+ đồ hoạ khi kiểu có thanh langkah). */
export const layerSig = (edl, draft, comb = false) => sha([LAYER.name, 'teks-v2', edl.style, edl.keep, edl.hook, edl.captions, comb ? edl.graphics || [] : null, edl.hookText, edl.quote, !!draft, ...fr(edl)]);
/** Lớp 1 đồ hoạ: chính đồ hoạ (teks, số, mốc, posisi) + màu nhấn + khoảng render (+ rasio khung đang pakai). */
export const gfxSig = (g, accent, w) => sha([LAYERS.png.name, 'đh-v1', g, accent || null, w.from, w.dur, ...fr(OUT.ratio)]);
/** Tiếng: suara gốc (theo phần cắt) + musik + sfx + suara/sfx chỉnh tay + LUFS. */
export const mixSig = (edl) => sha([edl.keep, edl.hook, edl.audio, edl.music, edl.audio?.sfxOff ? [] : outputSfx(edl), edl.output.lufs]);
const sigFile = (dir) => path.join(dir, 'render.sig.json');
const sigOk = (dir, k, v) => readJson(sigFile(dir), {})[k] === v;
function saveSig(dir, k, v) { const all = readJson(sigFile(dir), {}); all[k] = v; fs.writeFileSync(sigFile(dir), JSON.stringify(all, null, 1)); }

/** Số detik của video nền (số khung / 30): panjang bản trộn tiếng khi không render lại nền. */
async function baseSeconds(base) {
  const r = await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-count_packets', '-show_entries', 'stream=nb_read_packets', '-of', 'csv=p=0', base]);
  const n = parseInt(r.out, 10);
  if (!Number.isFinite(n) || n <= 0) throw new Error('không baca được video nền ' + path.basename(base));
  return +(n / OUT.fps).toFixed(3);
}

/**
 * Chỉnh tay (edit/manual.mjs): không LLM, không analisis lại, chỉ dựng lại lớp diperlukan —
 * hapus zoom → render nền (không nghe lại); subtitle/look/teks nhấn/đồ hoạ → lớp teks; musik/suara/sfx → trộn tiếng; luôn ghép.
 * Ra out-r<n>.mp4 baru, EDL lama → versions/edl-<n>.json. patch đã qua parseManual. opts: {log?, progress?, uploads?}.
 */
export function manualEdit(id, patch, opts = {}) {
  return withFrame(ratioOfEdit(id, patch), () => manualEditIn(id, patch, opts));
}
async function manualEditIn(id, patch, opts) {
  const dir = editDir(id);
  const R = runner(dir, opts);
  const { log, checks, warnings } = R;
  const result = { ok: false, id, dir, revision: null, timings: R.timings, checks, warnings };
  let backup = null;
  try {
    const state = readJson(path.join(dir, 'state.json'));
    const ing = readJson(path.join(dir, 'ingest.json'));
    const curEdl = readJson(path.join(dir, 'edl.json'));
    if (!state || !ing || !curEdl) throw new Error('bản dựng này belum selesalah pertama kali (kurang state/ingest/edl)');
    let style = null;
    try { style = loadStyle(state.style); } catch { /* kiểu đã bị hapus: default musik −22 dB */ }
    const ap = applyPatch(curEdl, state, patch, { dir, style, uploads: opts.uploads || {} });
    const n = (state.revisions?.length || 0) + 1;
    log(`chỉnh tay lần ${n}: ${ap.summary.join('; ')}`);
    for (const w of ap.warnings) { log('  ' + w); warnings.push(w); }
    const edl = ap.edl;
    const base = path.join(dir, 'base.mp4');
    const ensureProxy = async () => {
      if (fs.existsSync(ing.proxy.file)) return;
      if (!fs.existsSync(ing.source.file)) throw new Error('không còn file nguồn ' + ing.source.file);
      const t = Date.now();
      await makeProxy(ing.source.file, ing.info, ing.proxy.file, { log, encoder: ing.encoder || 'cpu' });
      R.timings['dựng lại proxy'] = +((Date.now() - t) / 1000).toFixed(1); // proxy bị dọn sau lượt trước (jobs.cleanupEdit)
      log(`  dựng lại proxy từ nguồn: ${R.timings['dựng lại proxy']} s`);
    };
    if (ap.relayout) {
      // đổi rasio khung: khung mặt bản ra đổi → đo lại, atur lại đồ hoạ né mặt trên khung baru
      log(`  khung baru ${OUT.ratio} (${OUT.width}×${OUT.height}): reframe lại theo mặt, atur lại subtitle/đồ hoạ`);
      if ((edl.graphics || []).length || fs.existsSync(path.join(dir, 'faces-out.json'))) {
        await ensureProxy();
        const gw = [];
        await placeGraphics(edl, dir, style, gw);
        for (const w of gw) { log('  ' + w); warnings.push(w); }
      }
    }
    // nền chỉ dựng lại khi phần vẽ trong nền đổi (zoom, đồ hoạ có kính mờ) hoặc kurang/không khớp teks ký
    const redoBase = !fs.existsSync(base) || !sigOk(dir, 'base', baseSig(edl, state.draft));
    if (ap.redo.base && !redoBase) log('  nền: không đổi, pakai lại');
    const v = validateEdl(edl, { sfxNames: SFX_NAMES, checkFiles: false });
    if (!v.ok) throw Object.assign(new Error('EDL sau chỉnh tay tidak valid: ' + v.errors.slice(0, 4).map((e) => `${e.code} ${e.path}: ${e.msg}`).join('; ')), { code: 400 });
    if (edl.music && !fs.existsSync(edl.music.file)) throw new Error('file tidak ditemukan musik ' + path.basename(edl.music.file));
    const vdir = path.join(dir, 'versions');
    fs.mkdirSync(vdir, { recursive: true });
    backup = path.join(vdir, `edl-${n}.json`);
    fs.copyFileSync(path.join(dir, 'edl.json'), backup);
    const edlFile = path.join(dir, 'edl.json');
    fs.writeFileSync(edlFile, JSON.stringify(edl, null, 1));
    let rb;
    if (redoBase) {
      await ensureProxy();
      rb = await renderBase({ edlFile, base, draft: state.draft, R, check: false });
    } else rb = { seconds_out: readJson(sigFile(dir), {}).baseSeconds || await baseSeconds(base) };
    // lớp teks / bản trộn pakai lại khi teks ký khớp EDL baru (nền đổi vì zoom thì tiếng gốc vẫn y hệt → trộn lama pakai được)
    const reuse = {};
    const outName = `out-r${n}.mp4`;
    const r = await finishRender({ dir, edl, edlFile, base, rb, draft: state.draft, R, outName, reuse, qc: false });
    const next = {
      ...state, ratio: OUT.ratio, manual: ap.manual, music: ap.music, out: outName, ...(ap.extraCuts?.length ? { extraCuts: [...(state.extraCuts || []), ...ap.extraCuts] } : {}),
      revisions: [...(state.revisions || []), { n, manual: true, instruction: ap.summary.join('; '), notes: ap.warnings.join('; '), at: new Date().toISOString(), previous: state.out || 'out.mp4', out: outName, seconds: R.timings.total }],
    };
    fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify(next, null, 1));
    Object.assign(result, r, { ok: true, revision: next.revisions[next.revisions.length - 1] });
  } catch (e) {
    result.error = e.message;
    log('GALAT: ' + e.message);
    if (backup && fs.existsSync(backup)) fs.copyFileSync(backup, path.join(dir, 'edl.json'));
  }
  const prevResult = readJson(path.join(dir, 'result.json'), {});
  // giữ checks/timings của lần dựng lengkap (qc, lẹm teks…), pembaruan phần file/tiếng/thời gian của versi baru
  const merged = result.ok ? { ...prevResult, out: result.out, edl: result.edl, checks: { ...prevResult.checks, ...checks }, lastManual: { timings: R.timings, warnings } } : prevResult;
  fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify({ ...merged, lastRevise: { ok: result.ok, manual: true, error: result.error || null, at: new Date().toISOString() } }, null, 2));
  return result;
}

/** Bước đầu tiên chỉnh tay phải jalankan (để thanh tiến độ mulai benar chỗ): nền → subtitle → tiếng → ghép. */
export function manualStartStep(dir, edl, draft) {
  return withFrame(edl, () => startStepIn(dir, edl, draft));
}
function startStepIn(dir, edl, draft) {
  if (!fs.existsSync(path.join(dir, 'base.mp4')) || !sigOk(dir, 'base', baseSig(edl, draft))) return STEPS.indexOf('render nền');
  let style = null; try { style = loadStyle(edl.style); } catch { /* lewati */ }
  const comb = gfxInCaptions(style);
  const capOk = sigOk(dir, 'layer', layerSig(edl, draft, comb));
  const gfxOk = comb || (edl.graphics || []).every((g) => {
    const w = gfxWindow(edl, g); const d = path.join(dir, 'gfx-layers', gfxSig(g, style?.graphics?.accent, w).slice(0, 16));
    try { return fs.readdirSync(d).some((f) => /\.png$/i.test(f)); } catch { return false; }
  });
  if (!capOk || !gfxOk) return STEPS.indexOf('subtitle');
  if (!sigOk(dir, 'mix', mixSig(edl))) return STEPS.indexOf('tiếng');
  return STEPS.indexOf('ghép');
}

/** Gọi broll.planBroll với LLM (llm-text: API hoặc Claude Code) và cảnh miễn phí (khi pilih "free"). */
async function planBrollFor(edl, { mode, dir, llmOn, log }) {
  const llmWanted = llmOn && process.env.LUMREELS_BROLL_LLM !== 'off';
  const llm = llmWanted ? async (prompt) => { const { callText } = await import('./llm-text.mjs'); return (await callText(prompt, { log: () => {}, maxTokens: 1500, timeoutMs: 120e3 })).text; } : null;
  let stock = null;
  if (mode === 'free') { const { stockPicker } = await import('./broll-stock.mjs'); stock = stockPicker(); }
  return planBroll(edl, { mode, dir, llm, stock, log });
}

export const _internal = { buildEdl, renderEdl, runner, finishRender, planBrollFor };
