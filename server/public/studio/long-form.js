// Kiểm form "Cắt clip panjang" (thuần, không DOM): long.js pakai để báo galat ngay dưới ô; edit/test/long-check.mjs test langsung.
export const YT_RE = /^https?:\/\/(?:(?:www\.|m\.|music\.)?youtube\.com|youtu\.be)\//i;

/** "12:30", "1:02:03", "75.5" → detik; salah → NaN. */
export function parseT(s) {
  const m = /^\s*(?:(\d+):)?(\d{1,3}):(\d{1,2}(?:\.\d+)?)\s*$/.exec(s) || /^\s*(\d+(?:\.\d+)?)\s*$/.exec(s);
  if (!m) return NaN;
  if (m.length === 2) return Number(m[1]);
  return (Number(m[1] || 0) * 3600) + Number(m[2]) * 60 + Number(m[3]);
}

/**
 * Galat đầu tiên của form impor: {field, key} (field = 'path'|'url'|'file'|'min'|'max'|'count', key = khoá chuỗi i18n) hoặc null.
 * Nguồn trước, rồi panjang, rồi số reel — benar urutan ô trên trang để focus nhảy tới ô trên cùng còn salah.
 */
export function checkLongForm({ src, path = '', url = '', file = null, min, max, count }) {
  if (src === 'path' && !String(path).trim()) return { field: 'path', key: 'lg.needPath' };
  if (src === 'url') {
    const u = String(url).trim();
    if (!u) return { field: 'url', key: 'lg.needUrl' };
    if (!YT_RE.test(u)) return { field: 'url', key: 'lg.badUrl' };
  }
  if (src === 'upload' && !file) return { field: 'file', key: 'lg.needFile' };
  const a = Number(min); const b = Number(max);
  if (!Number.isFinite(a) || a < 10 || a > 120) return { field: 'min', key: 'lg.badMin' };
  if (!Number.isFinite(b) || b < 15 || b > 180) return { field: 'max', key: 'lg.badMax' };
  if (!(Math.round(b) > Math.round(a))) return { field: 'max', key: 'lg.badLen' };
  const n = Number(count);
  if (!Number.isInteger(n) || n < 1 || n > 40) return { field: 'count', key: 'lg.badCount' };
  return null;
}

/** Ô tambah đoạn tay: {field:'from'|'to', key} hoặc null. */
export function checkAddRange(from, to) {
  const a = parseT(from); const b = parseT(to);
  if (!Number.isFinite(a)) return { field: 'from', key: 'lg.badTime' };
  if (!Number.isFinite(b)) return { field: 'to', key: 'lg.badTime' };
  if (b <= a) return { field: 'to', key: 'lg.badOrder' };
  return null;
}

/** Galat server khi buat hồ sơ thuộc ô nào (để atur dưới ô đó). */
export function serverErrField(msg, src) {
  const m = String(msg || '');
  if (/minSec/.test(m)) return 'min';
  if (/maxSec/.test(m)) return 'max';
  if (/\bcount\b/.test(m)) return 'count';
  return src === 'upload' ? 'file' : src;
}
