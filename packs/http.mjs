// REST untuk paket template .lumpack (server/server.mjs memanggil handlePackRoute).
// Host sudah dibatasi di server (cegah DNS rebinding); di sini memblokir Origin asing untuk semua perintah tulis (403).
//   GET    /api/packs                              → gói đã cài: id, tên, phiên bản, tác giả, giấy phép, số mục, nguồn, verified, mục
//   GET    /api/packs/:id                          → 1 paket + teks lengkap tiap item
//   POST   /api/packs/inspect                      → multipart `file` ≤ 12 MB: laporan validasi + item + isi .md + fileSha256.
//                                                    Tidak menulis ke packs/; pratinjau disimpan di RAM 10 menit
//   POST   /api/packs/install                      → {fileSha256, replace?}: pasang versi yang baru dipratinjau
//   DELETE /api/packs/:id                          → hapus paket (local.* tidak bisa dihapus seluruhnya)
//   DELETE /api/packs/:id/items/:kind/:slug        → hapus 1 item lokal (local.*)
//   POST   /api/packs/export                       → {id, version, name, author, license, items:[ref]} → file .lumpack
//   GET    /pack-thumbs/<packId>/<kind>-<slug>.webp   thumbnail item terpasang
//   GET    /pack-preview/<fileSha256>/<kind>-<slug>.webp  thumbnail paket yang sedang dipratinjau
// Tidak ada unduhan paket dari jaringan dan MCP tidak memiliki tool pasang: pemasangan harus melalui aksi pengguna.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readPack, installPack, uninstallPack, removeItem, exportPack, cmpVersion, MAX_FILE_BYTES, LICENSES } from './pack.mjs';
import { listPacks, readPackManifest, validPackId, validSlug, KINDS, RESERVED_AUTHORS, itemFile, thumbFile, packDir } from './registry.mjs';
import { WARN_WORDS, parseFrontmatter, splitStyle } from './lint.mjs';
import { parseMultipart, originOk, sendAndClose } from '../edit/http.mjs';

const httpErr = (code, msg, extra = {}) => Object.assign(new Error(msg), { code, ...extra });
const STAGE_MS = 10 * 60 * 1000;
const STAGE_MAX = 6;
const SHA_RE = /^[0-9a-f]{64}$/;
/** Paket yang sudah dipratinjau, menunggu konfirmasi pasang: fileSha256 → {pack, at}. */
const staged = new Map();
let inspecting = false;

function prune() {
  const now = Date.now();
  for (const [k, v] of staged) if (now - v.at > STAGE_MS) staged.delete(k);
  while (staged.size > STAGE_MAX) staged.delete(staged.keys().next().value);
}

/** Galat baca paket → kode UI: not-pack | engine | rejected. */
function errorCode(errors) {
  if (!errors.length) return null;
  if (errors.some((e) => /(?:cần|memerlukan) LumReels ≥/.test(e))) return 'engine';
  if (errors.some((e) => /bukan (file )?paket|tidak dapat dibaca|^file paket >|bukan file$|không phải (file )?gói|không đọc được file gói|^file gói >|không phải file$/.test(e))) return 'not-pack';
  return 'rejected';
}
/** Bandingkan dengan paket terpasang ber-id sama: new | installed | conflict | older | upgrade. */
function installState(manifest) {
  if (!manifest || !validPackId(manifest.id)) return { state: 'new', installedVersion: null };
  const cur = readPackManifest(manifest.id);
  if (!cur) return { state: 'new', installedVersion: null };
  let c = 0;
  try { c = cmpVersion(manifest.version, cur.version); } catch { return { state: 'conflict', installedVersion: cur.version }; }
  if (c === 0) return { state: cur.contentHash === manifest.contentHash ? 'installed' : 'conflict', installedVersion: cur.version };
  return { state: c < 0 ? 'older' : 'upgrade', installedVersion: cur.version };
}
const itemName = (it) => {
  if (it.kind === 'template') return it.frontmatter?.title || it.slug;
  return it.preset?.name || it.slug;
};
/** Hanya data, tanpa HTML: UI memasukkan semua field via textContent (L9). */
function inspectView(pack) {
  const m = pack.manifest || {};
  const errors = pack.report.errors;
  const st = installState(pack.manifest);
  return {
    fileSha256: pack.fileSha256,
    ok: !errors.length,
    code: errorCode(errors),
    errors, warnings: pack.report.warnings, warnWords: WARN_WORDS,
    install: st,
    canInstall: !errors.length && (st.state === 'new' || st.state === 'upgrade'),
    pack: pack.manifest ? {
      id: m.id, version: m.version, name: m.name, nameEn: m.nameEn || null, description: m.description || '',
      author: m.author && typeof m.author === 'object' ? { name: m.author.name, contact: m.author.contact || null } : null,
      license: m.license, provenance: m.provenance, createdAt: m.createdAt || null, engineMin: m.engine?.min || null,
      community: true, restricted: true,
    } : null,
    items: pack.items.map((it) => ({
      kind: it.kind, slug: it.slug, name: itemName(it), blurb: it.blurb || '', warnings: it.warnings,
      text: it.text, thumb: it.thumbBuf && pack.fileSha256 ? `/pack-preview/${pack.fileSha256}/${it.kind}-${it.slug}.webp` : null,
      ...(it.frontmatter ? { category: it.frontmatter.category || null, technique: it.frontmatter.technique || [] } : {}),
    })),
  };
}

function sourceLabel(packId) { return packId.startsWith('local.') ? 'local' : 'pack'; }
function packSummary(m) {
  return {
    id: m.id, version: m.version, name: m.name, nameEn: m.nameEn || null, description: m.description || '',
    author: m.author ? { name: m.author.name, contact: m.author.contact || null } : null, license: m.license, provenance: m.provenance || null,
    source: sourceLabel(m.id), installSource: m.source || null, verified: !!m.verified, installedAt: m.installedAt || null,
    itemCount: (m.items || []).length,
    items: (m.items || []).map((x) => {
      let name = x.slug;
      try {
        const md = fs.readFileSync(itemFile(m.id, x.kind, x.slug), 'utf8');
        if (x.kind === 'template') name = parseFrontmatter(md.replace(/\r\n/g, '\n'))?.fm?.title || x.slug;
        else { const sp = splitStyle(md.replace(/\r\n/g, '\n')); name = sp ? (JSON.parse(sp.json).name || x.slug) : x.slug; }
      } catch { /* file hilang: pertahankan slug */ }
      return { kind: x.kind, slug: x.slug, ref: `${m.id}/${x.slug}`, name, thumb: thumbFile(m.id, x.kind, x.slug) ? `/pack-thumbs/${m.id}/${x.kind}-${x.slug}.webp` : null };
    }),
  };
}

/** Body JSON kecil, wajib Content-Type JSON. */
async function jsonBody(req, readBody, limit = 32 * 1024) {
  if (!/^application\/json\b/i.test(String(req.headers['content-type'] || ''))) throw httpErr(415, 'perlu Content-Type: application/json');
  return readBody(req, limit);
}

/** Kembalikan true jika route sudah ditangani. */
export async function handlePackRoute(req, res, p, { send, readBody, serveFile, allowedHosts }) {
  const isGet = req.method === 'GET' || req.method === 'HEAD';
  // ---- gambar (L10: hanya webp tervalidasi; serveFile mengirim image/webp + nosniff) ----
  let m = /^\/pack-thumbs\/([a-z0-9.-]{5,49})\/(template|edit-style)-([a-z][a-z0-9-]{1,31})\.webp$/.exec(p);
  if (m && isGet) {
    const f = validPackId(m[1]) && validSlug(m[3]) ? thumbFile(m[1], m[2], m[3]) : null;
    if (!f) { send(res, 404, { error: 'gambar tidak ditemukan' }); return true; }
    serveFile(req, res, path.dirname(f), path.basename(f));
    return true;
  }
  m = /^\/pack-preview\/([0-9a-f]{64})\/(template|edit-style)-([a-z][a-z0-9-]{1,31})\.webp$/.exec(p);
  if (m && isGet) {
    prune();
    const it = staged.get(m[1])?.pack.items.find((x) => x.kind === m[2] && x.slug === m[3]);
    if (!it?.thumbBuf) { send(res, 404, { error: 'gambar tidak ditemukan' }); return true; }
    res.writeHead(200, { 'Content-Type': 'image/webp', 'Content-Length': it.thumbBuf.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(req.method === 'HEAD' ? undefined : it.thumbBuf);
    return true;
  }
  if (!p.startsWith('/api/packs')) return false;
  if (!isGet && !originOk(req, allowedHosts)) { sendAndClose(res, req, send, 403, { error: 'origin tidak valid' }); return true; }

  try {
    if (p === '/api/packs' && isGet) { send(res, 200, { packs: listPacks().map(packSummary), licenses: LICENSES, reservedAuthors: RESERVED_AUTHORS }); return true; }

    if (p === '/api/packs/inspect' && req.method === 'POST') {
      if (!/^multipart\/form-data/i.test(String(req.headers['content-type'] || ''))) { sendAndClose(res, req, send, 415, { error: 'cần multipart/form-data (trường file)' }); return true; }
      const len = Number(req.headers['content-length']);
      if (!Number.isFinite(len) || len <= 0) { sendAndClose(res, req, send, 411, { error: 'perlu Content-Length' }); return true; }
      if (len > MAX_FILE_BYTES + 64 * 1024) { sendAndClose(res, req, send, 413, { error: `file paket > ${MAX_FILE_BYTES / 1024 / 1024} MB`, code: 'not-pack' }); return true; }
      if (inspecting) { sendAndClose(res, req, send, 429, { error: 'sedang membaca paket lain, tunggu sebentar lalu coba lagi' }); return true; }
      inspecting = true;
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lumreels-inspect-'));
      try {
        const { files } = await parseMultipart(req, {
          maxBytes: MAX_FILE_BYTES + 64 * 1024, tooBig: `file paket > ${MAX_FILE_BYTES / 1024 / 1024} MB`,
          fileTarget: (field) => (field === 'file' ? path.join(tmpDir, 'pack.lumpack') : null),
        });
        if (!files.file?.size) throw httpErr(400, 'file paket tidak ada (field file)');
        const pack = readPack(files.file.path, { source: 'file' });
        if (pack.fileSha256) { staged.set(pack.fileSha256, { pack, at: Date.now() }); prune(); }
        send(res, 200, inspectView(pack));
      } catch (e) {
        const code = Number.isInteger(e.code) ? e.code : 400;
        if (!res.headersSent) { if (req.complete) send(res, code, { error: e.message }); else sendAndClose(res, req, send, code, { error: e.message }); }
      } finally {
        inspecting = false;
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
      return true;
    }

    if (p === '/api/packs/install' && req.method === 'POST') {
      const body = await jsonBody(req, readBody);
      const sha = String(body.fileSha256 || '');
      if (!SHA_RE.test(sha)) throw httpErr(400, 'fileSha256 pratinjau tidak ada');
      prune();
      const st = staged.get(sha);
      if (!st) throw httpErr(410, 'pratinjau telah kedaluwarsa (10 menit): pilih ulang file paket', { errCode: 'expired' });
      const view = inspectView(st.pack);
      if (!view.ok) throw httpErr(422, 'paket ditolak: ' + view.errors[0], { errCode: view.code });
      if (view.install.state === 'installed') throw httpErr(409, `paket ${view.pack.id} ${view.install.installedVersion} sudah terpasang`, { errCode: 'installed' });
      if (view.install.state === 'conflict') throw httpErr(409, `đã cài ${view.pack.id} ${view.install.installedVersion}, bản này cùng phiên bản mà nội dung khác`, { errCode: 'conflict' });
      if (view.install.state === 'older') throw httpErr(409, `đã cài ${view.pack.id} ${view.install.installedVersion}, mới hơn bản này`, { errCode: 'older' });
      if (view.install.state === 'upgrade' && body.replace !== true) throw httpErr(409, `đã cài ${view.pack.id} ${view.install.installedVersion}; cài ${view.pack.version} cần xác nhận thay`, { errCode: 'upgrade' });
      let man;
      try { man = installPack(st.pack, { source: 'file', replace: body.replace === true }); } catch (e) { throw httpErr(/sedang memasang|đang cài/.test(e.message) ? 429 : 409, e.message); }
      staged.delete(sha);
      console.log(`[packs] pasang ${man.id} ${man.version} (${man.items.length} item)`);
      send(res, 201, packSummary(man));
      return true;
    }

    if (p === '/api/packs/export' && req.method === 'POST') {
      const body = await jsonBody(req, readBody);
      if (!validPackId(body.id)) throw httpErr(400, 'id paket harus berformat penulis.nama-paket (huruf kecil, angka, tanda hubung)');
      if (RESERVED_AUTHORS.includes(String(body.id).split('.')[0])) throw httpErr(400, `tác giả "${String(body.id).split('.')[0]}" dành riêng, chọn tên khác`, { errCode: 'reserved' });
      if (!Array.isArray(body.items) || !body.items.length || body.items.length > 200) throw httpErr(400, 'pilih 1–200 item untuk diekspor');
      const authorName = typeof body.author === 'string' ? body.author : body.author?.name;
      const r = exportPack({
        id: body.id, version: body.version || '1.0.0', name: body.name, author: { name: authorName, ...(body.contact ? { contact: String(body.contact) } : {}) },
        license: body.license || 'CC-BY-4.0', provenance: 'own-video' === body.provenance ? 'own-video' : 'original', items: body.items.map(String),
        description: body.description || undefined,
      });
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream', 'Content-Length': r.buffer.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': `attachment; filename="${r.manifest.id}-${r.manifest.version}.lumpack"`, 'X-Lumpack-Sha256': r.fileSha256,
      });
      res.end(r.buffer);
      return true;
    }

    m = /^\/api\/packs\/([a-z0-9.-]{5,49})$/.exec(p);
    if (m && isGet) {
      const man = validPackId(m[1]) ? readPackManifest(m[1]) : null;
      if (!man) throw httpErr(404, 'paket ini belum terpasang');
      const v = packSummary(man);
      v.items = v.items.map((x) => { let text = ''; try { text = fs.readFileSync(itemFile(man.id, x.kind, x.slug), 'utf8'); } catch { /* mất file */ } return { ...x, text }; });
      send(res, 200, { ...v, warnWords: WARN_WORDS });
      return true;
    }
    if (m && req.method === 'DELETE') {
      if (!validPackId(m[1])) throw httpErr(400, 'id paket tidak valid');
      if (!readPackManifest(m[1])) throw httpErr(404, 'paket ini belum terpasang');
      try { uninstallPack(m[1]); } catch (e) { throw httpErr(400, e.message); }
      console.log(`[packs] hapus ${m[1]}`);
      send(res, 200, { ok: true, id: m[1] });
      return true;
    }
    m = /^\/api\/packs\/([a-z0-9.-]{5,49})\/items\/(template|edit-style)\/([a-z][a-z0-9-]{1,31})$/.exec(p);
    if (m && req.method === 'DELETE') {
      if (!validPackId(m[1]) || !validSlug(m[3]) || !KINDS[m[2]]) throw httpErr(400, 'item tidak valid');
      packDir(m[1]);
      let r;
      try { r = removeItem(m[1], m[2], m[3]); } catch (e) { throw httpErr(/tidak ditemukan|không thấy/.test(e.message) ? 404 : 400, e.message); }
      send(res, 200, { ok: true, ...r });
      return true;
    }
    send(res, 404, { error: 'API ini tidak tersedia' });
    return true;
  } catch (e) {
    const code = Number.isInteger(e.code) ? e.code : 400;
    if (!res.headersSent) send(res, code, { error: e.message, ...(e.errCode ? { code: e.errCode } : {}) });
    return true;
  }
}
