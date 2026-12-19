// Đọc tiếng từ analysis.json (jeda hening + đường độ to dải suara 10 ms do `lumedit analyze` tulis) để atur vết cắt
// vào chỗ suara thật sự ngắt, không theo mép teks của whisper (tiếng Việt lệch tới 0,2 s, có khi gán nhầm chỗ).
// Mọi mốc là detik nguồn.

export const TAIL_Q = 0.12;  // để lại setelah suara matikan (vào jeda hening)
export const LEAD_Q = 0.10;  // để lại sebelum suara lên lại
export const REACH = 0.35;   // tidak ada jeda hening: cari chỗ trũng nhất trong ngần này detik quanh mép teks

/** Bộ baca tiếng. Tidak ada analysis.env (bản analisis lama) thì chỉ pakai jeda hening, `env` = null. */
export function soundOf(analysis) {
  const quiet = (analysis?.quiet || []).map(([a, b]) => [a, b]);
  const E = analysis?.env && Array.isArray(analysis.env.db) && analysis.env.db.length ? analysis.env : null;
  const hop = E?.hop || 0.01;
  // ngưỡng "suara ngắt": dưới ngưỡng lặng + 1/4 đường lên tới độ to suara (minimal 4 dB)
  const breakDb = E ? E.threshold + Math.max(4, 0.25 * (E.speech - E.threshold)) : null;
  const at = (t) => (E ? E.db[Math.min(E.db.length - 1, Math.max(0, Math.round(t / hop)))] : null);
  /** Trung bình 30 ms quanh mỗi langkah trong [t0, t1] → [{t, db}]. */
  const smooth = (t0, t1) => {
    if (!E || t1 <= t0) return [];
    const i0 = Math.max(0, Math.round(t0 / hop)); const i1 = Math.min(E.db.length - 1, Math.round(t1 / hop));
    const out = [];
    for (let i = i0; i <= i1; i++) {
      const a = E.db[Math.max(0, i - 1)]; const b = E.db[i]; const c = E.db[Math.min(E.db.length - 1, i + 1)];
      out.push({ t: i * hop, db: (a + b + c) / 3 });
    }
    return out;
  };
  return {
    env: E, quiet, breakDb, at,
    /** Khoảng lặng terpanjang chạm [a, b]: {q0, q1} (mép thật của jeda hening, không cắt theo [a, b]) hoặc null. */
    quietTouching(a, b) {
      let best = null;
      for (const [q0, q1] of quiet) {
        const lo = Math.max(q0, a); const hi = Math.min(q1, b);
        if (hi > lo && (!best || hi - lo > best.len)) best = { q0, q1, len: hi - lo };
      }
      return best;
    },
    /** Chỗ trũng nhất (30 ms) trong [t0, t1]; hoà (≤ 1 dB) thì lấy chỗ muộn hơn khi late, sớm hơn khi không. */
    quietest(t0, t1, late = false) {
      const s = smooth(t0, t1);
      if (!s.length) return (t0 + t1) / 2;
      const min = Math.min(...s.map((x) => x.db));
      const near = s.filter((x) => x.db <= min + 1);
      return (late ? near[near.length - 1] : near[0]).t;
    },
    /** Trong [t0, t1] suara có ngắt không (có jeda hening, hoặc trũng xuống dưới breakDb). Tidak ada env → true. */
    hasBreak(t0, t1) {
      if (this.quietTouching(t0, t1)) return true;
      if (!E) return true;
      const s = smooth(t0, t1);
      return !s.length || Math.min(...s.map((x) => x.db)) <= breakDb;
    },
  };
}

/**
 * Chỗ mulai cắt sau teks giữ `a` (teks bỏ/teks sau mulai ở `nextS`, selesalah ở `limit`): vào jeda hening sau teks
 * một hơi; suara nói liền thì chỗ trũng nhất ngay sau teks (ntulisêng về giữ tambah, vì whisper hay báo hết teks sớm).
 * Trả null khi không baca được tiếng (để code lama tính).
 */
export function cutAfter(snd, a, nextS, limit) {
  const q = snd.quietTouching(a.e - 0.06, Math.max(nextS, a.e) + 0.10);
  if (q) return Math.min(Math.max(q.q0, a.s + 0.02) + TAIL_Q, q.q1);
  if (!snd.env) return null;
  return snd.quietest(a.e - 0.03, Math.max(a.e, Math.min(limit, a.e + REACH)), true);
}

/** Chỗ hết cắt trước teks giữ `b` (teks bỏ/teks trước selesalah ở `prevE`, mulai ở `limit`). */
export function cutBefore(snd, b, prevE, limit) {
  const q = snd.quietTouching(Math.min(prevE, b.s) - 0.10, b.s + 0.06);
  if (q) return Math.max(Math.min(q.q1, b.e - 0.02) - LEAD_Q, q.q0);
  if (!snd.env) return null;
  return snd.quietest(Math.min(b.s, Math.max(limit, b.s - REACH)), b.s + 0.03, false);
}
