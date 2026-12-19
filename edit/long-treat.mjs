// Cắt clip panjang — "edit tambah nếu gốc chưa sẵn": máy quyết cách xử lý từng ứng viên (decideTreat, bảng mục 7.1 của
// docs/design/cat-clip-dai.md) và áp lên EDL của reel (applyTreat, panggil trong pipeline.buildEdl).
// treat: {reframe: 'face'|'fill'|'none', captions: 'on'|'off', graphics: 'on'|'off', zoom: 'on'|'off', cut: 'tidy'|'keep', why: [mã], multi?}

export const TREAT_KEYS = ['reframe', 'captions', 'graphics', 'zoom', 'cut'];
export const TREAT_VALUES = { reframe: ['face', 'fill', 'none'], captions: ['on', 'off'], graphics: ['on', 'off'], zoom: ['on', 'off'], cut: ['tidy', 'keep'] };
const RATIO_WH = { '9:16': 9 / 16, '16:9': 16 / 9, '4:3': 4 / 3, '3:4': 3 / 4 };

const median = (xs) => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/**
 * Tóm matikan hình trong [start, end] (detik nguồn) từ visual.json: số mặt thường gặp, rasio khung có mặt, cỡ mặt terbesar
 * (theo chiều cao khung konten), số cảnh cắt/menit, bố cục.
 */
export function visualWindow(visual, start, end) {
  if (!visual || !Array.isArray(visual.faces)) return null;
  const fps = Number(visual.fps) || 5;
  const n = Math.max(1, Math.round((end - start) * fps));
  const H = (visual.contentBox?.[3] || visual.frame?.[1] || 1);
  const counts = []; const heights = [];
  for (const [t, boxes] of visual.faces) {
    if (t < start || t > end || !boxes?.length) continue;
    const big = boxes[0][3];
    heights.push(big / H);
    counts.push(boxes.filter((b) => b[3] >= big * 0.45).length);
  }
  const faceShare = Math.min(1, counts.length / n);
  const two = counts.filter((c) => c >= 2).length;
  const faces = counts.length ? (two >= counts.length * 0.4 ? Math.max(2, Math.round(median(counts.filter((c) => c >= 2)))) : 1) : 0;
  const faceHeight = +median(heights).toFixed(3);
  const shots = (visual.shots || []).filter((t) => t > start && t < end).length;
  const shotsPerMin = +(shots / Math.max(1 / 60, (end - start) / 60)).toFixed(1);
  const layout = faceShare < 0.2 ? 'none' : faceHeight < 0.12 ? 'small' : faces >= 2 ? 'two' : shotsPerMin >= 3 ? 'multicam' : 'one';
  return { layout, faces, faceShare: +faceShare.toFixed(2), faceHeight, shotsPerMin };
}

/** Tỉ lệ (rộng/cao) của khung konten (bỏ viền đen) trong visual.json, tidak ada thì của nguồn. */
export function contentAspect(visual, src) {
  const b = visual?.contentBox; if (b && b[2] > 0 && b[3] > 0) return b[2] / b[3];
  return src?.width && src?.height ? src.width / src.height : 16 / 9;
}

/**
 * Bảng quyết định (xét từ trên xuống): subtitle cháy hình + benar khung → pertahankan; subtitle + khác khung → cả hình;
 * benar khung → không cắt khung; không/ít mặt → cả hình, không zoom; 1 người / đa máy quay → bám mặt;
 * 2+ người cùng khung → bám mặt to nhất + cờ multi (giai đoạn 3: theo người nói).
 * sourceCaptions: 'yes' | 'no'. vw: visualWindow(...). Trả treat (why = mã lý do, UI tự dịch).
 */
export function decideTreat({ aspect, ratio = '9:16', sourceCaptions = 'no', vw = null }) {
  const want = RATIO_WH[ratio] || 9 / 16;
  const same = Math.abs(aspect - want) / want < 0.04;
  const caps = sourceCaptions === 'yes';
  if (caps && same) return { reframe: 'none', captions: 'off', graphics: 'off', zoom: 'off', cut: 'keep', why: ['hasCaptions', 'ratioSame'] };
  if (caps) return { reframe: 'fill', captions: 'off', graphics: 'off', zoom: 'off', cut: 'keep', why: ['hasCaptions', 'ratioDiff'] };
  if (same) return { reframe: 'none', captions: 'on', graphics: 'on', zoom: 'on', cut: 'tidy', why: ['ratioSame', 'noCaptions'] };
  const L = vw?.layout || 'one';
  if (L === 'none') return { reframe: 'fill', captions: 'on', graphics: 'on', zoom: 'off', cut: 'tidy', why: ['noFace', 'noCaptions'] };
  if (L === 'small') return { reframe: 'fill', captions: 'on', graphics: 'on', zoom: 'off', cut: 'tidy', why: ['smallFace', 'noCaptions'] };
  if (L === 'two') return { reframe: 'face', captions: 'on', graphics: 'on', zoom: 'on', cut: 'tidy', why: ['multi', 'noCaptions'], multi: true };
  return { reframe: 'face', captions: 'on', graphics: 'on', zoom: 'on', cut: 'tidy', why: [L === 'multicam' ? 'multicam' : 'oneFace', 'noCaptions'] };
}

/** Giá trị pakai khi dựng = máy quyết + pengguna tulis đè (chỉ nhận giá trị hợp lệ). */
export function effectiveTreat(treat, override = {}) {
  const t = { ...treat };
  for (const k of TREAT_KEYS) if (TREAT_VALUES[k].includes(override?.[k])) t[k] = override[k];
  // subtitle matikan mà vẫn cắt keraguan thì subtitle cháy hình sẽ nhảy: pengguna matikan subtitle → không tự đổi cut, chỉ tulis đè gì pakai nấy
  return t;
}

/**
 * Áp cách xử lý lên EDL của reel (sau compileEdl, cùng chỗ keepWhole). range: {start, end} detik trên file nguồn pendek.
 * keep = chỉ cắt benar vào/ra (+ chusembunyikan âm của langkah tiếng), không cắt keraguan di dalam, không móc/sfx.
 */
export function applyTreat(edl, treat, ing, range) {
  if (!treat) return edl;
  const e = { ...edl };
  if (TREAT_VALUES.reframe.includes(treat.reframe)) e.reframe = { mode: treat.reframe };
  if (treat.captions === 'off') { e.captions = { ...e.captions, off: true }; e.hookText = null; e.quote = null; }
  if (treat.graphics === 'off') e.graphics = [];
  if (treat.zoom === 'off') e.zooms = [];
  if (treat.cut === 'keep' && range) {
    // range đã nằm di tengah jeda hening (snapEdges/refineEdges): không đệm lần 2
    const a = Math.max(0, range.start); const b = Math.min(ing.source.duration, range.end);
    e.keep = [{ start: +a.toFixed(3), end: +b.toFixed(3) }]; e.removed = []; e.hook = null; e.sfx = [];
  } else if (range && Array.isArray(e.keep) && e.keep.length) {
    // gọn (tidy): giữa đoạn vẫn cắt lặng/ậm ừ như edit thường, nhưng 2 MÉP NGOÀI lấy benar mép đã đo trên tiếng thật
    // (whisper của reel hay báo teks đầu muộn ~0,4 s → mép "edge" của edit thường lẹm mất âm đầu, vd "Năm" của "5070")
    const dur = ing.source.duration;
    const keep = e.keep.map((k) => ({ ...k }));
    const a = Math.max(0, range.start); const b = Math.min(dur, range.end);
    // chỉ khi mép edit thường nằm sát mép đã đo (≤ 0,6 s): xa hơn là LLM đã chủ ý bỏ mấy teks đầu/cuối → giữ ý đó
    const NEAR = 0.6;
    if (a < keep[0].end && Math.abs(keep[0].start - a) <= NEAR) keep[0].start = +a.toFixed(3);
    const z = keep.length - 1;
    if (b > keep[z].start && Math.abs(keep[z].end - b) <= NEAR) keep[z].end = +b.toFixed(3);
    // mốc teks subtitle lệch ra ngoài mép baru (whisper sớm/muộn vài trăm ms) → batasi vào trong đoạn giữ
    if (Array.isArray(e.captions?.words) && e.captions.words.length) {
      const k0 = keep[0].start; const k1 = keep[z].end;
      e.captions = { ...e.captions, words: e.captions.words.map((w) => {
        let st = w.start; let en = w.end;
        if ((st + en) / 2 < k0 + 0.02) { st = k0; en = Math.max(en, k0 + 0.1); }
        if ((st + en) / 2 > k1 - 0.02) { en = k1; st = Math.min(st, k1 - 0.1); }
        return st === w.start && en === w.end ? w : { ...w, start: +st.toFixed(3), end: +en.toFixed(3) };
      }) };
    }
    const removed = (e.removed || []).filter((r) => r.reason !== 'edge');
    if (keep[0].start > 0.3) removed.unshift({ start: 0, end: keep[0].start, reason: 'edge', words: '' });
    if (dur - keep[keep.length - 1].end > 0.3) removed.push({ start: keep[keep.length - 1].end, end: +dur.toFixed(3), reason: 'edge', words: '' });
    e.keep = keep; e.removed = removed;
  }
  return e;
}

// ---- mép theo tiếng thật (không theo mốc whisper) ----
/** Mức tiếng (dB so với full scale) mỗi khung `frame` detik từ PCM s16le mono. */
export function frameLevels(buf, rate = 16000, frame = 0.02) {
  const n = Math.floor(buf.length / 2); const w = Math.max(1, Math.round(rate * frame));
  const out = new Float32Array(Math.floor(n / w));
  for (let f = 0; f < out.length; f++) {
    let sum = 0;
    for (let k = 0; k < w; k++) { const v = buf.readInt16LE((f * w + k) * 2) / 32768; sum += v * v; }
    out[f] = 20 * Math.log10(Math.sqrt(sum / w) + 1e-9);
  }
  return out;
}
const pct = (arr, q) => { const a = Array.from(arr).sort((x, y) => x - y); return a.length ? a[Math.min(a.length - 1, Math.floor(q * a.length))] : -90; };
/**
 * Chỉnh mép reel vào jeda hening THẬT ngoài teks đầu/teks cuối. whisper hay báo teks mulai muộn (âm đầu "n", "m" ringan)
 * nên giữa khoảng hở theo mốc teks có khi vẫn nằm trong teks. Mép vào: từ mốc teks đầu (ws) lùi tới khung lặng đầu tiên
 * rồi lấy giữa đoạn lặng đó (maksimal 0,4 s trước tiếng); mép ra: từ mốc hết teks cuối (we) tiến tới khung lặng đầu tiên,
 * lấy giữa đoạn lặng (maksimal 0,4 s sau tiếng). Tidak ditemukan lặng trong [lo, hi] (mốc teks liền kề) → giữ start/end lama.
 * levels: dB/khung; mọi mốc tính bằng detik trên cùng trục với levels. Trả {start, end, inQuiet, outQuiet}.
 */
export function refineEdges(levels, frame, { start, end, ws, we, lo = 0, hi = Infinity }) {
  if (!levels?.length) return { start, end, inQuiet: false, outQuiet: false, inDip: false, outDip: false };
  const floor = pct(levels, 0.1); const loud = pct(levels, 0.9);
  const quiet = Math.min(floor + 12, loud - 18);
  const N = levels.length; const fi = (t) => Math.max(0, Math.min(N - 1, Math.floor(t / frame)));
  const isQ = (f) => levels[f] <= quiet;
  let s = start; let e = end; let inQuiet = false; let outQuiet = false;
  // vào: lùi từ ws cari khung lặng cuối (q1), rồi lùi tiếp tới hết đoạn lặng (q0)
  const loF = fi(Math.max(0, lo)); let f = fi(ws);
  while (f >= loF && !isQ(f)) f--;
  if (f >= loF) {
    const q1 = (f + 1) * frame; while (f >= loF && isQ(f)) f--;
    const q0 = Math.max(lo, (f + 1) * frame);
    s = +Math.max(q0 + (q1 - q0) / 2, q1 - 0.4, 0).toFixed(3); inQuiet = true;
  }
  // ra: tiến từ we cari khung lặng đầu (q0), rồi tiến tới hết đoạn lặng (q1)
  const hiF = fi(Math.min(hi, N * frame)); f = fi(we);
  while (f <= hiF && !isQ(f)) f++;
  if (f <= hiF) {
    const q0 = f * frame; while (f <= hiF && isQ(f)) f++;
    const q1 = Math.min(hi, f * frame);
    e = +Math.min(q0 + (q1 - q0) / 2, q0 + 0.4).toFixed(3); outQuiet = true;
  }
  // tidak ada lặng (nói liền, câu bị tách giữa chừng): cắt ở chỗ TRŨNG nhất quanh mốc teks, nếu trũng rõ (≥ 8 dB dưới giữa cửa sổ)
  // — whisper lệch ~0,2–0,4 s nên mốc teks dapat rơi vào đuôi teks trước ("các" của "lamang như các | bên…")
  const dip = (a, b) => {
    const fa = fi(Math.max(0, a)); const fb = fi(b); if (fb - fa < 3) return null;
    const win = Array.from(levels.slice(fa, fb + 1)); const med = pct(win, 0.5);
    let best = fa; for (let k = fa; k <= fb; k++) if (levels[k] < levels[best]) best = k;
    return levels[best] <= med - 8 ? best : null;
  };
  let inDip = false; let outDip = false;
  if (!inQuiet) { const d = dip(Math.max(lo - 0.1, ws - 0.3), ws + 0.25); if (d != null) { s = +(d * frame + frame / 2).toFixed(3); inDip = true; } }
  if (!outQuiet) { const d = dip(we - 0.25, Math.min(hi + 0.1, we + 0.3)); if (d != null) { e = +(d * frame + frame / 2).toFixed(3); outDip = true; } }
  return { start: s, end: e, inQuiet, outQuiet, inDip, outDip };
}

// ---- khớp mép đoạn với lời chép lại của reel ----
const normW = (w) => String(w || '').toLowerCase().normalize('NFC').replace(/[^\p{L}\p{N}]+/gu, '');
const commonPrefix = (a, b) => { let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; return i; };

/**
 * Reel tự chép lời lại trên file nguồn pendek: mốc teks lệch với lời chép của clip panjang, và có khi tách/gộp teks khác
 * ("5070" ↔ "50 70"). Tìm teks đầu/cuối của đoạn trong lời baru theo NỘI DUNG (vài teks đầu/cuối của clip panjang, so theo
 * chuỗi đã bỏ spasi), trong cửa sổ ±2 s quanh mép. Trả {from, to} (chỉ số trong words) hoặc null (không khớp).
 * words: [{w, s, e}] của reel; range: {start, end, head?: [teks], tail?: [teks]}.
 */
export function alignRange(words, range, { win = 2 } = {}) {
  if (!range || !words?.length) return null;
  const head = normW((range.head || []).join('')).slice(0, 14);
  const tail = normW((range.tail || []).join('')).slice(-14);
  const near = (t) => words.map((w, i) => i).filter((i) => words[i].e >= t - win && words[i].s <= t + win);
  let from = null; let to = null;
  if (head.length >= 2) {
    let best = -1; let bd = Infinity;
    for (const i of near(range.start)) {
      const sc = commonPrefix(normW(words.slice(i, i + 8).map((w) => w.w).join('')), head);
      const d = Math.abs(words[i].s - range.start);
      if (sc > best || (sc === best && d < bd)) { best = sc; bd = d; from = i; }
    }
    if (best < Math.min(4, head.length)) from = null;
  }
  if (tail.length >= 2) {
    let best = -1; let bd = Infinity;
    const rev = (x) => [...x].reverse().join('');
    for (const i of near(range.end)) {
      const sc = commonPrefix(rev(normW(words.slice(Math.max(0, i - 7), i + 1).map((w) => w.w).join(''))), rev(tail));
      const d = Math.abs(words[i].e - range.end);
      if (sc > best || (sc === best && d < bd)) { best = sc; bd = d; to = i; }
    }
    if (best < Math.min(4, tail.length)) to = null;
  }
  // không khớp konten: teks có tâm trong đoạn (cách lama)
  if (from === null) { from = words.findIndex((w) => (w.s + w.e) / 2 >= range.start); if (from < 0) return null; }
  if (to === null) { to = -1; for (let i = words.length - 1; i >= 0; i--) if ((words[i].s + words[i].e) / 2 <= range.end) { to = i; break; } if (to < 0) return null; }
  return from <= to ? { from, to } : null;
}
