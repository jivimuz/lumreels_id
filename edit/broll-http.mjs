// REST cho b-roll (edit/broll.mjs + edit/broll-stock.mjs):
//   GET    /api/broll/lib                      kho cảnh của tôi {items, count, keys (chỉ 4 karakter cuối), providers, fixture}
//   POST   /api/broll/lib                      multipart, 1 file/lần (trường "file"): video mp4/mov/mkv/webm ≤ 1 GB, ảnh jpg/png/webp ≤ 30 MB
//   PATCH  /api/broll/lib/<tên>                {tags: [..]}   ·   DELETE /api/broll/lib/<tên>   → vào .trash (không hapus hẳn)
//   GET    /broll-lib/files/<tên> · /broll-lib/thumbs/<tên>.jpg
//   GET    /api/broll/keys · POST /api/broll/keys {provider, key} · DELETE /api/broll/keys/<provider>
//   GET    /api/broll/search?q=&ratio=9:16     cảnh miễn phí (Pexels + Pixabay, cache 24 giờ)
//   GET    /api/broll/thumb/<provider>/<id>.jpg   ảnh pratinjau (unduh máy, không hotlink)
//   POST   /api/edits/<id>/broll/suggest       chỗ nên chèn (detik bản ra) + cảnh khớp trong kho
//   POST   /api/edits/<id>/broll/fetch         {provider, id, query} → unduh edits/<id>/broll/ (+ .json nguồn/penulis/lisensi)
//   GET    /edits/<id>/broll/<tên>.mp4|.jpg
//   YouTube (link pengguna tự dán, edit/broll-yt.mjs): GET /api/broll/yt/status · POST /api/broll/yt/info {url}
//          GET /api/broll/yt/search?q=&cc=1|0 (cari ngay trong app, ≤ 20 video, default chỉ Creative Commons)
//          GET /api/broll/yt/thumb/<id>.jpg · POST /api/broll/yt/fetch {url, from, to} → 202 việc
//          GET /api/broll/yt/jobs/<việc> · POST /api/broll/yt/jobs/<việc>/cancel   (pasang yt-dlp: POST /api/long-ytdlp)
//   AI pilih đoạn (edit/broll-ai.mjs): POST /api/edits/<id>/broll/ai {clips (≤ 5), lines?, broll?} → 202 việc
//          (LUMREELS_BROLL_LLM=off / belum ada AI → 409 {llmOff}) · GET /api/broll/ai/jobs/<việc> · POST …/cancel
//          GET /api/broll/ai/frame/<khoá clip>/<n>.jpg · GET /api/broll/ai/sheet/<khoá clip>/<A-E>.jpg
//          POST /api/edits/<id>/broll/ai/take {job, n} (benar đề ekspor số n của lô AI telah selesalah cho edit này) → cảnh miễn phí / cảnh trong kho (cắt thành cảnh baru): 200 mục b-roll;
//          YouTube: 202 việc tải (yt/jobs). Clip: {kind:'yt', id} | {kind:'stock', provider, id} | {kind:'mine', name}
// Ghi (POST/PATCH/DELETE) phải qua originOk; khoá không bao giờ kembalikan về/tulis log.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { parseMultipart, originOk, sendAndClose } from './http.mjs';
import { ID_RE, editDir, readEditJob } from './jobs.mjs';
import { z } from 'zod';
import { withFrame, timelineOf, outputDuration } from './edl.mjs';
import { brollIssue } from './manual.mjs';
import { dimsOf } from '../engine/ratio.mjs';
import {
  listLib, libDir, addToLib, setTags, trashLib, LIB_NAME_RE, STOCK_NAME_RE, MAX_LIB_VIDEO, suggestSpots, VIDEO_EXT, IMAGE_EXT,
  resolveBrollFile, sweepTrash,
} from './broll.mjs';
import { searchStock, thumbFile, fetchStock, providersReady, fixtureOn, PROVIDERS } from './broll-stock.mjs';
import { brollKeyHints, saveBrollKey, removeBrollKey } from '../generator/user-key.mjs';
import { ytInfo, ytThumb, startYtJob, ytJob, cancelYtJob, ytFixture, ytSearch } from './broll-yt.mjs';
import { ytdlpStatus, ytdlpInstallState } from './ytdlp.mjs';
import { checkClips, cleanLines, startAiJob, aiJob, cancelAiJob, aiDir, CLIP_KEY_RE, checkTake, takeStock, takeYt, takeMine, pruneAiCache, fakeAiAnswer, aiFixture } from './broll-ai.mjs';
import { manualView } from './manual.mjs';

const orientationOf = (r) => { const d = dimsOf(r); return d.width < d.height ? 'portrait' : d.width > d.height ? 'landscape' : 'square'; };
const httpErr = (code, msg) => Object.assign(new Error(msg), { code });
let aiCachePruned = false;
let libUploading = 0; // maksimal 2 file unggah bersamaan
const fetching = new Set(); // edit đang tải cảnh

// thùng rác kho: file quá 30 ngày hapus hẳn lúc server khởi động (module này nạp khi server jalankan)
try { sweepTrash(30); } catch { /* lewati */ }

/** b-roll đang có trong Studio (kirim kèm "Tìm b-roll", detik bản ra) — cùng dạng broll.set của chỉnh tay. */
const CurBroll = z.object({ set: z.array(z.object({
  start: z.number().finite().min(0).max(36000), end: z.number().finite().min(0).max(36000), source: z.enum(['mine', 'pexels', 'pixabay']),
  file: z.string().regex(new RegExp(`${LIB_NAME_RE.source}|${STOCK_NAME_RE.source}`)), word: z.string().max(200).optional(),
}).passthrough()).max(60) }).strict();
function currentBroll(raw, edl, dir) {
  if (raw === undefined || raw === null) return null;
  const r = CurBroll.safeParse({ set: raw });
  if (!r.success) throw httpErr(400, brollIssue({ ...r.error.issues[0], path: ['broll', ...r.error.issues[0].path] }));
  const dur = outputDuration(timelineOf(edl));
  return r.data.set.map((b, n) => {
    if (!(b.end > b.start) || b.start >= dur) throw httpErr(400, `B-roll thứ ${n + 1}: mốc thời gian tidak valid.`);
    resolveBrollFile(dir, b.source, b.file); // còn file không (telah dihapus ktanya kho → 404)
    return { start: b.start, end: Math.min(b.end, dur) };
  });
}
/** GET baca data ngoài (cari / ảnh pratinjau): blokir trang web khác panggil qua browser (tốn lượt API của khoá). */
const crossSite = (req, allowedHosts) => String(req.headers['sec-fetch-site'] || '').toLowerCase() === 'cross-site' || !originOk(req, allowedHosts);

const libInfo = () => ({ items: listLib(), keys: brollKeyHints(), providers: providersReady(), fixture: fixtureOn(), folder: path.basename(libDir()) });

async function llmForSpots() {
  if (process.env.LUMREELS_BROLL_LLM === 'off') return null;
  const { textEngine, callText } = await import('./llm-text.mjs');
  if (!textEngine()) return null;
  return async (prompt) => (await callText(prompt, { log: () => {}, maxTokens: 1500, timeoutMs: 120e3 })).text;
}

/**
 * Đường panggil AI có ảnh cho "AI pilih đoạn": cùng lớp với llmForSpots (API key / Claude Code / matikan). Trả {llm, engine} hoặc
 * {off: lời báo} khi matikan / belum ada AI (UI báo rõ, không galat im lặng). Giả lập: jawaban AI giả (vẫn qua langkah periksa).
 */
async function llmForPicks() {
  if (process.env.LUMREELS_BROLL_LLM === 'off') return { off: 'AI pilih cảnh đang matikan (LUMREELS_BROLL_LLM=off): bỏ biến này rồi buka ulang app để pakai "AI pilih đoạn".' };
  if (aiFixture()) return { engine: 'fixture', llm: async (_blocks, ctx) => fakeAiAnswer(ctx) };
  const { visionEngine, textEngine, callVision } = await import('./llm-text.mjs');
  const eng = visionEngine();
  if (!eng) return { off: textEngine() ? 'Nhà cung cấp AI đang pilih không baca được ảnh: pilih nhà có vision trong "Pemeriksaan mesin", hoặc pasang Claude Code.' : 'Belum dikonfigurasi AI: buka "Pemeriksaan mesin" để dán khoá API, hoặc pasang và đăng impor Claude Code.' };
  return { engine: eng, llm: async (blocks) => (await callVision(blocks, { log: () => {} })).text };
}
const AiBody = z.object({
  clips: z.array(z.object({ kind: z.enum(['yt', 'stock', 'mine']), id: z.string().max(20).optional(), name: z.string().max(90).optional(), provider: z.enum(['pexels', 'pixabay']).optional(), title: z.string().max(300).optional() }).strict()).max(20),
  lines: z.array(z.object({ start: z.number().finite().min(0).max(36000), end: z.number().finite().min(0).max(36000), text: z.string().max(400) }).passthrough()).max(2000).optional(),
  broll: z.unknown().optional(),
}).strict();

/** Trả true nếu đã xử lý route. */
export async function handleBrollRoute(req, res, p, url, { send, readBody, serveFile, allowedHosts }) {
  const get = req.method === 'GET' || req.method === 'HEAD';
  // khởi động (lần panggil đầu): dọn cache AI lama hơn 14 ngày + folder rỗng
  if (!aiCachePruned) { aiCachePruned = true; try { pruneAiCache(); } catch { /* lewati */ } }
  // ---- file tĩnh ----
  let m = /^\/broll-lib\/files\/([^/]{1,80})$/.exec(p);
  if (m) { if (get && LIB_NAME_RE.test(m[1])) serveFile(req, res, libDir(), m[1]); else send(res, 404, { error: 'file tidak ditemukan' }); return true; }
  m = /^\/broll-lib\/thumbs\/([a-z0-9][a-z0-9-]{0,70})\.jpg$/.exec(p);
  if (m) { if (get) serveFile(req, res, path.join(libDir(), '.thumbs'), m[1] + '.jpg'); else send(res, 405, { error: 'chỉ GET' }); return true; }
  m = /^\/edits\/([\w-]{1,80})\/broll\/([^/]{1,80})$/.exec(p);
  if (m) {
    const name = m[2];
    const ok = ID_RE.test(m[1]) && (STOCK_NAME_RE.test(name) || STOCK_NAME_RE.test(name.replace(/\.jpg$/, '.mp4')));
    if (get && ok) serveFile(req, res, path.join(editDir(m[1]), 'broll'), name); else send(res, 404, { error: 'file tidak ditemukan' });
    return true;
  }
  const isApi = p.startsWith('/api/broll/') || /^\/api\/edits\/[\w-]{1,80}\/broll\//.test(p);
  if (!isApi) return false;
  if (!get && !originOk(req, allowedHosts)) { sendAndClose(res, req, send, 403, { error: 'origin tidak valid' }); return true; }

  try {
    // ---- kho cảnh của tôi ----
    if (p === '/api/broll/lib' && req.method === 'GET') { send(res, 200, libInfo()); return true; }
    if (p === '/api/broll/lib' && req.method === 'POST') {
      if (!/^multipart\/form-data/i.test(String(req.headers['content-type'] || ''))) { sendAndClose(res, req, send, 415, { error: 'kirim file bằng multipart/form-data (trường "file")' }); return true; }
      const len = Number(req.headers['content-length']);
      if (!Number.isFinite(len) || len <= 0) { sendAndClose(res, req, send, 411, { error: 'cần Content-Length (browser tự kirim)' }); return true; }
      if (len > MAX_LIB_VIDEO + 1024 * 1024) { sendAndClose(res, req, send, 413, { error: 'file terlalu besar (maksimal 1 GB mỗi clip)' }); return true; }
      if (libUploading >= 2) { sendAndClose(res, req, send, 429, { error: 'đang nhận 2 file khác, tunggu xong rồi tambah tiếp' }); return true; }
      const tmps = [];
      libUploading++;
      try {
        const inc = path.join(libDir(), '.incoming'); fs.mkdirSync(inc, { recursive: true });
        const { files } = await parseMultipart(req, {
          maxBytes: MAX_LIB_VIDEO + 1024 * 1024, tooBig: 'file terlalu besar (maksimal 1 GB mỗi clip)',
          fileTarget: (name, filename) => {
            if (name !== 'file') throw httpErr(400, 'chỉ nhận trường "file"');
            const ext = path.extname(filename).toLowerCase();
            if (!VIDEO_EXT.has(ext) && !IMAGE_EXT.has(ext)) throw httpErr(415, `format ${ext || '?'} belum didukung (video mp4/mov/mkv/webm hoặc ảnh jpg/png/webp)`);
            const t = path.join(inc, `${crypto.randomBytes(6).toString('hex')}.part`); tmps.push(t); return t;
          },
        });
        const f = files.file;
        if (!f?.size) throw httpErr(400, 'chưa pilih file');
        const item = await addToLib(f.path, f.filename);
        send(res, 201, { item, count: listLib().length });
      } finally {
        libUploading--;
        for (const t of tmps) fs.rmSync(t, { force: true });
      }
      return true;
    }
    m = /^\/api\/broll\/lib\/([^/]{1,80})$/.exec(p);
    if (m && req.method === 'PATCH') {
      const body = await readBody(req, 8 * 1024).catch(() => { throw httpErr(400, 'JSON tidak valid'); });
      if (!Array.isArray(body.tags)) throw httpErr(400, 'cần {tags: [..]}');
      send(res, 200, { name: m[1], tags: setTags(m[1], body.tags) }); // p đã giải mã 1 lần ở server.mjs: không giải mã lần 2
      return true;
    }
    if (m && req.method === 'DELETE') { trashLib(m[1]); send(res, 200, { ok: true, trashed: true, count: listLib().length }); return true; }

    // ---- khoá cảnh miễn phí ----
    if (p === '/api/broll/keys' && req.method === 'GET') { send(res, 200, { keys: brollKeyHints(), providers: providersReady(), fixture: fixtureOn() }); return true; }
    if (p === '/api/broll/keys' && req.method === 'POST') {
      const body = await readBody(req, 4 * 1024).catch(() => { throw httpErr(400, 'JSON tidak valid'); });
      if (!PROVIDERS.includes(body.provider)) throw httpErr(400, 'provider phải là pexels | pixabay');
      try { saveBrollKey(body.provider, body.key); } catch (e) { throw httpErr(400, e.message); }
      send(res, 200, { keys: brollKeyHints(), providers: providersReady() });
      return true;
    }
    m = /^\/api\/broll\/keys\/(pexels|pixabay)$/.exec(p);
    if (m && req.method === 'DELETE') { removeBrollKey(m[1]); send(res, 200, { keys: brollKeyHints(), providers: providersReady() }); return true; }

    // ---- cari cảnh miễn phí ----
    if ((p === '/api/broll/search' || p.startsWith('/api/broll/thumb/') || p.startsWith('/api/broll/yt/') || p.startsWith('/api/broll/ai/')) && get && crossSite(req, allowedHosts)) { send(res, 403, { error: 'chỉ panggil được từ trang LumReels trên máy này' }); return true; }
    if (p === '/api/broll/search' && req.method === 'GET') {
      if (!providersReady().length) { send(res, 412, { error: 'belum ada khoá Pexels hoặc Pixabay', needKey: true }); return true; }
      const ratio = url.searchParams.get('ratio') || '9:16';
      const orientation = orientationOf(ratio);
      // lang: vi (kata kunci tiếng Việt — luật / nhãn, khi LLM matikan) | en (LLM đã dịch). Không kirim: đoán theo dấu
      const q = url.searchParams.get('q') || '';
      const lq = url.searchParams.get('lang');
      const lang = lq === 'vi' || lq === 'en' ? lq : /[^\x00-\x7f]/.test(q) ? 'vi' : 'en';
      const results = await searchStock(q, { orientation, lang });
      send(res, 200, { results });
      return true;
    }
    m = /^\/api\/broll\/thumb\/(pexels|pixabay)\/(\d{1,14})\.jpg$/.exec(p);
    if (m && get) { const f = await thumbFile(m[1], m[2]); serveFile(req, res, path.dirname(f), path.basename(f)); return true; }

    // ---- YouTube: link pengguna tự dán → tải benar đoạn vào kho ----
    if (p === '/api/broll/yt/status' && get) {
      send(res, 200, { ytdlp: ytFixture() ? { installed: true, ok: true, old: false, version: 'giả lập' } : ytdlpStatus(), install: ytdlpInstallState(), fixture: ytFixture() });
      return true;
    }
    if (p === '/api/broll/yt/info' && req.method === 'POST') {
      const body = await readBody(req, 4 * 1024).catch(() => { throw httpErr(400, 'JSON tidak valid'); });
      try { send(res, 200, { info: await ytInfo(body.url) }); }
      catch (e) { if (e.needYtdlp) { send(res, 412, { error: e.message, needYtdlp: true, ytdlp: ytdlpStatus() }); return true; } throw e; }
      return true;
    }
    if (p === '/api/broll/yt/search' && get) {
      try { send(res, 200, await ytSearch(url.searchParams.get('q') || '', { cc: url.searchParams.get('cc') !== '0' })); }
      catch (e) {
        if (e.needYtdlp) { send(res, 412, { error: e.message, needYtdlp: true, ytdlp: ytdlpStatus() }); return true; }
        if (e.updateHint) { send(res, e.code || 502, { error: e.message, updateHint: true }); return true; }
        throw e;
      }
      return true;
    }
    m = /^\/api\/broll\/yt\/thumb\/([A-Za-z0-9_-]{11})\.jpg$/.exec(p);
    if (m && get) { const f = await ytThumb(m[1]); serveFile(req, res, path.dirname(f), path.basename(f)); return true; }
    if (p === '/api/broll/yt/fetch' && req.method === 'POST') {
      const body = await readBody(req, 4 * 1024).catch(() => { throw httpErr(400, 'JSON tidak valid'); });
      if (!ytFixture()) { const st = ytdlpStatus(); if (!st.installed || !st.ok) { send(res, 412, { error: 'chưa pasang yt-dlp: klik "Cài yt-dlp"', needYtdlp: true, ytdlp: st }); return true; } }
      send(res, 202, { job: startYtJob({ url: body.url, from: body.from, to: body.to }) });
      return true;
    }
    m = /^\/api\/broll\/yt\/jobs\/([0-9a-f]{12})(\/cancel)?$/.exec(p);
    if (m) {
      if (!m[2] && get) { const j = ytJob(m[1]); if (!j) throw httpErr(404, 'không thấy việc tải này'); send(res, 200, { job: j }); return true; }
      if (m[2] && req.method === 'POST') { const j = cancelYtJob(m[1]); if (!j) throw httpErr(404, 'không thấy việc tải này'); send(res, 200, { job: j }); return true; }
    }

    // ---- AI pilih đoạn: việc, khung, contact sheet ----
    m = /^\/api\/broll\/ai\/jobs\/([0-9a-f]{12})(\/cancel)?$/.exec(p);
    if (m) {
      if (!m[2] && get) { const j = aiJob(m[1]); if (!j) throw httpErr(404, 'không thấy việc này'); send(res, 200, { job: j }); return true; }
      if (m[2] && req.method === 'POST') { const j = cancelAiJob(m[1]); if (!j) throw httpErr(404, 'không thấy việc này'); send(res, 200, { job: j }); return true; }
    }
    m = /^\/api\/broll\/ai\/(frame|sheet)\/([\w.-]{4,90})\/(\d{1,3}|[A-E])\.jpg$/.exec(p);
    if (m && get) {
      if (!CLIP_KEY_RE.test(m[2])) throw httpErr(404, 'tidak ada ảnh');
      const name = m[1] === 'frame' ? (/^\d+$/.test(m[3]) ? `f${String(Number(m[3])).padStart(3, '0')}.jpg` : null) : (/^[A-E]$/.test(m[3]) ? `sheet-${m[3]}.jpg` : null);
      if (!name || !fs.existsSync(path.join(aiDir(m[2]), name))) throw httpErr(404, 'tidak ada ảnh');
      serveFile(req, res, aiDir(m[2]), name);
      return true;
    }

    // ---- theo 1 bản edit ----
    m = /^\/api\/edits\/([\w-]{1,80})\/broll\/ai(\/take)?$/.exec(p);
    if (m && req.method === 'POST') {
      const id = m[1];
      if (!ID_RE.test(id) || !readEditJob(id)) throw httpErr(404, 'edit tidak ditemukan ' + id);
      const dir = editDir(id);
      let edl = null; try { edl = JSON.parse(fs.readFileSync(path.join(dir, 'edl.json'), 'utf8')); } catch { /* belum ada */ }
      if (!edl) throw httpErr(409, 'edit này chưa dựng xong pertama kali');
      const body = await readBody(req, 512 * 1024).catch(() => { throw httpErr(400, 'JSON tidak valid'); });
      if (m[2]) {
        const tk = checkTake(id, body.job, body.n);
        if (tk.ref.kind === 'mine') {
          const it = await takeMine(tk);
          send(res, 200, { item: { source: 'mine', file: it.name, url: it.url, thumb: it.thumb, credit: null, kind: 'video', duration: it.duration } });
          return true;
        }
        if (tk.ref.kind === 'yt') {
          if (!aiFixture()) { const st = ytdlpStatus(); if (!st.installed || !st.ok) { send(res, 412, { error: 'chưa pasang yt-dlp: klik "Cài yt-dlp"', needYtdlp: true, ytdlp: st }); return true; } }
          send(res, 202, { job: takeYt(tk) });
          return true;
        }
        if (fetching.has(id)) throw httpErr(429, 'đang tải 1 cảnh khác cho bản này, tunggu chút');
        fetching.add(id);
        try {
          const got = await takeStock(dir, tk, { orientation: orientationOf(edl.output?.ratio || '9:16') });
          const st = fs.statSync(got.file);
          send(res, 200, { item: {
            file: got.name, source: got.source, credit: got.credit, duration: got.duration, kind: 'video',
            url: `/edits/${id}/broll/${got.name}?v=${Math.round(st.mtimeMs)}`,
            thumb: fs.existsSync(got.file.replace(/\.mp4$/, '.jpg')) ? `/edits/${id}/broll/${got.name.replace(/\.mp4$/, '.jpg')}?v=${Math.round(st.mtimeMs)}` : null,
          } });
        } finally { fetching.delete(id); }
        return true;
      }
      const pb = AiBody.safeParse(body);
      if (!pb.success) throw httpErr(400, 'data kirim lên tidak valid: ' + pb.error.issues[0].message);
      const refs = checkClips(pb.data.clips);
      const ai = await llmForPicks();
      if (ai.off) { send(res, 409, { error: ai.off, llmOff: true }); return true; }
      const taken = await withFrame(edl, () => currentBroll(body.broll, edl, dir)) || [];
      const view = await withFrame(edl, () => ({ duration: outputDuration(timelineOf(edl)), lines: manualView(edl, {}).captions.lines }));
      const lines = cleanLines(pb.data.lines || view.lines);
      send(res, 202, { job: startAiJob({ editId: id, refs, lines, duration: view.duration, taken }, { llm: ai.llm, engine: ai.engine }) });
      return true;
    }
    m = /^\/api\/edits\/([\w-]{1,80})\/broll\/(suggest|fetch)$/.exec(p);
    if (m && req.method === 'POST') {
      const id = m[1];
      if (!ID_RE.test(id) || !readEditJob(id)) throw httpErr(404, 'edit tidak ditemukan ' + id);
      const dir = editDir(id);
      let edl = null; try { edl = JSON.parse(fs.readFileSync(path.join(dir, 'edl.json'), 'utf8')); } catch { /* belum ada */ }
      if (!edl) throw httpErr(409, 'edit này chưa dựng xong pertama kali');
      const body = await readBody(req, 64 * 1024).catch(() => { throw httpErr(400, 'JSON tidak valid'); });
      if (m[2] === 'suggest') {
        const taken = await withFrame(edl, () => currentBroll(body.broll, edl, dir));
        const llm = body.llm === false ? null : await llmForSpots();
        const r = await withFrame(edl, () => suggestSpots(edl, { llm, taken }));
        const lib = Object.fromEntries(listLib().map((x) => [x.name, x]));
        send(res, 200, { ...r, spots: r.spots.map((s) => ({ ...s, mine: s.mine.map((n) => lib[n]).filter(Boolean) })), providers: providersReady(), ratio: edl.output?.ratio || '9:16' });
        return true;
      }
      if (!PROVIDERS.includes(body.provider) || !/^\d{1,14}$/.test(String(body.id))) throw httpErr(400, 'cần {provider: pexels|pixabay, id}');
      if (fetching.has(id)) throw httpErr(429, 'đang tải 1 cảnh khác cho bản này, tunggu chút');
      fetching.add(id);
      try {
        const got = await fetchStock(dir, body.provider, String(body.id), { orientation: orientationOf(edl.output?.ratio || '9:16'), query: String(body.query || '') });
        const st = fs.statSync(got.file);
        send(res, 200, {
          file: got.name, source: got.source, credit: got.credit, duration: got.duration, kind: 'video',
          url: `/edits/${id}/broll/${got.name}?v=${Math.round(st.mtimeMs)}`,
          thumb: fs.existsSync(got.file.replace(/\.mp4$/, '.jpg')) ? `/edits/${id}/broll/${got.name.replace(/\.mp4$/, '.jpg')}?v=${Math.round(st.mtimeMs)}` : null,
        });
      } finally { fetching.delete(id); }
      return true;
    }
    send(res, 404, { error: 'tidak ada API này' });
  } catch (e) {
    const code = Number.isInteger(e.code) && e.code >= 400 && e.code < 600 ? e.code : 500;
    if (res.headersSent) { res.destroy(); return true; }
    if (code === 413 || code === 415) sendAndClose(res, req, send, code, { error: e.message });
    else send(res, code, { error: e.message, ...(e.errKey ? { errKey: e.errKey } : {}) });
  }
  return true;
}
