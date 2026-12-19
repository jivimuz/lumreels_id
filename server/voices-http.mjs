// REST untuk "Suara saya" (suara kloning). server/server.mjs memanggil handleVoiceRoute sebelum route lain.
//   GET    /api/voices/mine                 → {voices[], support{vieneu, whisper}, limits}
//   POST   /api/voices/mine                 → multipart: name, consent=1, refText?, audio=<file> (wav/mp3/m4a/ogg/webm, 10 s – 3 menit, ≤ 30 MB)
//                                             202 + suara ở status "processing"; xong thì "ready" (có sample.wav)
//   PATCH  /api/voices/mine/:id             → JSON {name?, refText?}
//   DELETE /api/voices/mine/:id
//   GET    /api/voices/mine/:id/sample.wav  (câu nghe thử) · /ref.wav (đoạn mẫu đã pilih)
// Perintah tulis memblokir Origin asing. Id hanya menerima format vc-<8 hex>.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { parseMultipart, originOk, sendAndClose } from '../edit/http.mjs';
import { VOICES_DIR, CLONE_ID_RE, NAME_MAX, readClone, listClones, cloneView, cloneDir, renameClone, setRefText, deleteClone, markStaleClones, cleanName } from '../engine/audio/voice-store.mjs';
import { prepareClone, finishClone, activeClones, cloneSupport, CLONE_LIMITS, CLONE_EXT } from '../engine/audio/voice-clone.mjs';

const httpErr = (code, msg) => Object.assign(new Error(msg), { code });
const CONSENT_OK = (v) => v === '1' || v === 'true' || v === 'on';
let uploading = false;

export function initVoices() { markStaleClones(activeClones); }

/** Kembalikan true jika route sudah ditangani. */
export async function handleVoiceRoute(req, res, p, { send, readBody, serveFile, allowedHosts }) {
  if (p !== '/api/voices/mine' && !p.startsWith('/api/voices/mine/')) return false;
  if (['POST', 'DELETE', 'PUT', 'PATCH'].includes(req.method) && !originOk(req, allowedHosts)) { sendAndClose(res, req, send, 403, { error: 'origin tidak valid' }); return true; }

  if (p === '/api/voices/mine') {
    if (req.method === 'GET') {
      const sup = cloneSupport();
      send(res, 200, { voices: listClones().map(cloneView), support: { vieneu: sup.vieneu, whisper: sup.whisper }, limits: { ...CLONE_LIMITS, nameMax: NAME_MAX, ext: [...CLONE_EXT] } });
      return true;
    }
    if (req.method === 'POST') { await createFromUpload(req, res, send); return true; }
    send(res, 405, { error: 'method' });
    return true;
  }

  const m = /^\/api\/voices\/mine\/([^/]*)(?:\/([^/]*))?$/.exec(p);
  if (!m || !CLONE_ID_RE.test(m[1])) { send(res, 400, { error: 'id suara tidak valid' }); return true; }
  const id = m[1];
  if (m[2] !== undefined) {
    if (!['sample.wav', 'ref.wav'].includes(m[2]) || !['GET', 'HEAD'].includes(req.method)) { send(res, 404, { error: 'file tidak ditemukan' }); return true; }
    if (!readClone(id)) { send(res, 404, { error: 'suara tidak ditemukan' }); return true; }
    serveFile(req, res, cloneDir(id), m[2]);
    return true;
  }
  try {
    if (req.method === 'GET') {
      const v = cloneView(readClone(id));
      send(res, v ? 200 : 404, v || { error: 'suara tidak ditemukan' });
    } else if (req.method === 'PATCH') {
      const body = await readBody(req, 8 * 1024);
      if (!readClone(id)) throw httpErr(404, 'suara tidak ditemukan');
      if (body.name === undefined && body.refText === undefined) throw httpErr(400, 'perlu name atau refText');
      if (body.name !== undefined) renameClone(id, body.name);
      if (body.refText !== undefined) setRefText(id, body.refText);
      send(res, 200, cloneView(readClone(id)));
    } else if (req.method === 'DELETE') {
      if (activeClones.has(id)) throw httpErr(409, 'suara sedang diproses, tunggu selesalah sebelum menghapus');
      deleteClone(id);
      send(res, 200, { ok: true, id });
    } else send(res, 405, { error: 'method' });
  } catch (e) {
    send(res, Number.isInteger(e.code) ? e.code : 400, { error: e.message });
  }
  return true;
}

async function createFromUpload(req, res, send) {
  const ct = String(req.headers['content-type'] || '');
  if (!/^multipart\/form-data/i.test(ct)) { sendAndClose(res, req, send, 415, { error: 'perlu multipart/form-data (field audio + name + consent)' }); return; }
  const len = Number(req.headers['content-length']);
  const maxBody = CLONE_LIMITS.maxBytes + 256 * 1024;
  if (!Number.isFinite(len) || len <= 0) { sendAndClose(res, req, send, 411, { error: 'perlu Content-Length (dikirim otomatis oleh browser)' }); return; }
  if (len > maxBody) { sendAndClose(res, req, send, 413, { error: 'File terlalu besar (maksimal 30 MB)' }); return; }
  if (!cloneSupport().vieneu) { sendAndClose(res, req, send, 503, { error: 'Máy belum ada VieNeu-TTS (pip install vieneu) nên chưa nhân bản suara được' }); return; }
  if (uploading) { sendAndClose(res, req, send, 429, { error: 'Sedang menerima suara lain, tunggu selesalah lalu kirim lagi' }); return; }
  uploading = true;
  const tmp = path.join(VOICES_DIR, '_upload-' + crypto.randomBytes(4).toString('hex'));
  try {
    fs.mkdirSync(tmp, { recursive: true });
    const { fields, files } = await parseMultipart(req, {
      maxBytes: maxBody,
      tooBig: 'File terlalu besar (maksimal 30 MB)',
      fileTarget: (field, filename, early) => {
        if (field !== 'audio') return null;
        // field teks dikirim sebelum file → periksa langsung agar tidak menerima seluruh file sebelum gagal
        if (early.name !== undefined) cleanName(early.name);
        if (early.consent !== undefined && !CONSENT_OK(early.consent)) throw httpErr(400, 'Cần tick konfirmasi: đây là suara của bạn, hoặc bạn được người đó cho phép pakai');
        const ext = path.extname(filename).toLowerCase();
        if (!CLONE_EXT.has(ext)) throw httpErr(415, `Format ${ext || '?'} belum didukung (wav, mp3, m4a, ogg, webm)`);
        return path.join(tmp, 'upload' + ext);
      },
    });
    if (!files.audio?.size) throw httpErr(400, 'File audio tidak ada');
    if (files.audio.size > CLONE_LIMITS.maxBytes) throw httpErr(413, 'File terlalu besar (maksimal 30 MB)');
    const meta = await prepareClone({ src: files.audio.path, filename: files.audio.filename, name: fields.name, consent: fields.consent, refText: fields.refText });
    uploading = false;
    finishClone(meta.id, { log: (l) => console.log('[voice] ' + l) }).catch((e) => console.error('[voice]', meta.id, e.message));
    send(res, 202, cloneView(readClone(meta.id)));
  } catch (e) {
    uploading = false;
    const code = Number.isInteger(e.code) ? e.code : 422;
    if (!res.headersSent) { if (req.complete) send(res, code, { error: e.message }); else sendAndClose(res, req, send, code, { error: e.message }); }
  } finally {
    uploading = false;
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
