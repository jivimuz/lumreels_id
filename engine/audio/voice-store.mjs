// Kho "Suara saya" (suara nhân bản): mỗi suara 1 folder ngoài repo, default ~/.lumreels/voices/<id>/
//   meta.json  tên, status (processing | ready | error), đoạn mẫu đã pilih, konfirmasi quyền pakai suara
//   ref.wav    đoạn mẫu sạch 8–15 s, mono 48 kHz (VieNeu v3 Turbo lấy 8 s đầu để học suara)
//   ref.npz    referensi đã mã hoá sẵn (speaker embedding + mã âm), tts_vieneu.py tự tulis pertama kali pakai
//   ref.txt    lời của đoạn mẫu (whisper chép, hoặc pengguna gõ). v3 Turbo không cần, giữ cho bản VieNeu khác
//   sample.wav câu nghe thử
// Đổi chỗ simpan: LUMREELS_VOICES_DIR. Module này chỉ baca/tulis file, không panggil mô hình (lihat voice-clone.mjs).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

export const VOICES_DIR = process.env.LUMREELS_VOICES_DIR || path.join(os.homedir(), '.lumreels', 'voices');
/** Id suara nhân bản: "vc-" + 8 hex. Chỉ dạng này baru thành path (không lọt ../). */
export const CLONE_ID_RE = /^vc-[a-f0-9]{8}$/;
export const isCloneVoice = (v) => CLONE_ID_RE.test(String(v || ''));
export const NAME_MAX = 40;

const httpErr = (code, msg) => Object.assign(new Error(msg), { code });

export function cloneDir(id) {
  if (!isCloneVoice(id)) throw httpErr(400, 'id suara tidak valid');
  return path.join(VOICES_DIR, id);
}
export function newCloneId() {
  for (;;) {
    const id = 'vc-' + crypto.randomBytes(4).toString('hex');
    if (!fs.existsSync(path.join(VOICES_DIR, id))) return id;
  }
}

/** Tên suara: bỏ spasi berlebih + karakter điều khiển, 1–40 karakter. */
export function cleanName(name) {
  const s = String(name ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) throw httpErr(400, 'Beri nama suara (1–40 karakter)');
  if ([...s].length > NAME_MAX) throw httpErr(400, `Nama suara maksimal ${NAME_MAX} karakter`);
  return s;
}
/** Lời đoạn mẫu pengguna gõ: maksimal 600 karakter. Trống → null. */
export function cleanRefText(t) {
  const s = String(t ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (s.length > 600) throw httpErr(400, 'Teks sampel maksimal 600 karakter');
  return s || null;
}

export function readClone(id) {
  if (!isCloneVoice(id)) return null;
  try { return JSON.parse(fs.readFileSync(path.join(VOICES_DIR, id, 'meta.json'), 'utf8')); } catch { return null; }
}
export function writeClone(id, patch) {
  const dir = cloneDir(id);
  fs.mkdirSync(dir, { recursive: true });
  const cur = readClone(id) || {};
  const next = { ...cur, ...patch, id, updatedAt: new Date().toISOString() };
  const f = path.join(dir, 'meta.json');
  fs.writeFileSync(f + '.tmp', JSON.stringify(next, null, 2));
  fs.renameSync(f + '.tmp', f);
  return next;
}

/** Daftar suara (terbaru dulu). */
export function listClones() {
  let ids = [];
  try { ids = fs.readdirSync(VOICES_DIR).filter((d) => CLONE_ID_RE.test(d)); } catch { return []; }
  return ids.map(readClone).filter(Boolean).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}
export const cloneReady = (id) => readClone(id)?.status === 'ready';

/** Đường dẫn referensi cho TTS. Giọng belum selesalah / telah dihapus → galat jelas. */
export function cloneRef(id) {
  const m = readClone(id);
  if (!m) throw new Error(`Suara kloning "${id}" tidak ada lagi (sudah dihapus?). Pilih suara lain.`);
  const dir = cloneDir(id);
  const wav = path.join(dir, 'ref.wav');
  if (!fs.existsSync(wav)) throw new Error(`Suara "${m.name}" belum memiliki sampel (sedang diproses atau gagal).`);
  const txt = path.join(dir, 'ref.txt');
  return { id, name: m.name, wav, npz: path.join(dir, 'ref.npz'), text: fs.existsSync(txt) ? fs.readFileSync(txt, 'utf8').trim() : '', stamp: m.refHash || m.createdAt };
}

export function renameClone(id, name) {
  if (!readClone(id)) throw httpErr(404, 'không thấy suara');
  return writeClone(id, { name: cleanName(name) });
}
export function setRefText(id, text) {
  if (!readClone(id)) throw httpErr(404, 'không thấy suara');
  const t = cleanRefText(text);
  const f = path.join(cloneDir(id), 'ref.txt');
  if (t) fs.writeFileSync(f, t + '\n'); else fs.rmSync(f, { force: true });
  return writeClone(id, { refText: t, refTextSource: t ? 'user' : null });
}
export function deleteClone(id) {
  if (!readClone(id)) throw httpErr(404, 'không thấy suara');
  fs.rmSync(cloneDir(id), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

/** Giọng đang "processing" khi proses đã matikan → galat, để pengguna tải lại. */
export function markStaleClones(activeIds = new Set()) {
  for (const c of listClones()) {
    if (c.status === 'processing' && !activeIds.has(c.id)) writeClone(c.id, { status: 'error', error: 'Bị ngắt giữa chừng (app matikan). Xoá rồi tải lại file.' });
  }
}

/** Dạng kirim cho UI/API (không lộ path máy). */
export function cloneView(m) {
  if (!m) return null;
  const has = (f) => fs.existsSync(path.join(VOICES_DIR, m.id, f));
  return {
    id: m.id, name: m.name, status: m.status, step: m.step || null, error: m.error || null, createdAt: m.createdAt, updatedAt: m.updatedAt,
    refText: m.refText || null, refTextSource: m.refTextSource || null, ref: m.ref || null, sourceDurS: m.source?.durS ?? null,
    lang: 'vi',
    sample: has('sample.wav') ? `/api/voices/mine/${m.id}/sample.wav` : null,
    refAudio: has('ref.wav') ? `/api/voices/mine/${m.id}/ref.wav` : null,
  };
}
