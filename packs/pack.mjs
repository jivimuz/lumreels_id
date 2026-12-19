// Format paket template .lumpack (1 file JSON) — baca + validasi (L8, L6, L7, L10, L11), pasang atomik, hapus, ekspor.
// Jangan ambil path dari dalam paket: semua file dirakit dari id/slug yang sudah divalidasi.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { lintGuidance, lintEditStyle, lintWebp } from './lint.mjs';
import {
  packsDir, packDir, validPackId, validSlug, RESERVED_AUTHORS, KINDS, readPackManifest, resolveTemplate, resolveEditStyle,
  parsePackRef, listPacks,
} from './registry.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const ENGINE_VERSION = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version; } catch { return '0.0.0'; } })();
export const MAX_FILE_BYTES = 12 * 1024 * 1024;
export const MAX_ITEMS = 200;
export const LICENSES = ['CC0-1.0', 'CC-BY-4.0', 'CC-BY-SA-4.0', 'MIT'];
export const PROVENANCE = ['original', 'own-video', 'style-study'];
const TOP_KEYS = ['lumpack', 'id', 'version', 'name', 'nameEn', 'description', 'author', 'license', 'engine', 'createdAt', 'provenance', 'items', 'contentHash', 'sig'];
const ITEM_KEYS = ['kind', 'slug', 'spec', 'text', 'blurb', 'thumb'];
const SEMVER = /^(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/;
// eslint-disable-next-line no-control-regex
const PLAIN = /^[^<>{}`\\\u0000-\u001f\u007f]*$/u;

const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
export function cmpVersion(a, b) {
  const x = SEMVER.exec(a).slice(1).map(Number); const y = SEMVER.exec(b).slice(1).map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}
/** sha256 dari "kind\nslug\nsha256(text)\nsha256(byte gambar atau kosong)\n" urut kind, slug. */
export function contentHash(items) {
  const lines = [...items].sort((a, b) => (a.kind === b.kind ? (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0) : a.kind < b.kind ? -1 : 1))
    .map((it) => `${it.kind}\n${it.slug}\n${sha256(Buffer.from(it.text, 'utf8'))}\n${sha256(it.thumb ? Buffer.from(it.thumb, 'base64') : Buffer.alloc(0))}\n`);
  return 'sha256:' + sha256(lines.join(''));
}

/**
 * Đọc + periksa 1 gói. input: Buffer | path file. opts.source: 'file' | 'library' | 'local' | 'export'.
 * Trả {manifest, items:[{kind, slug, text (đã chusembunyikan hoá), blurb, thumbBuf, preset?, frontmatter?, warnings[]}], report:{errors[], warnings[]}, fileSha256}.
 * Có galat thì items vẫn kembalikan (để lihat) nhưng installPack từ chối.
 */
export function readPack(input, { source = 'file' } = {}) {
  const errors = [];
  const warnings = [];
  const fail = (msg) => ({ manifest: null, items: [], report: { errors: [...errors, msg], warnings }, fileSha256: null });
  let buf;
  if (Buffer.isBuffer(input)) buf = input;
  else {
    let st;
    try { st = fs.statSync(input); } catch { return fail('file paket tidak dapat dibaca'); }
    if (!st.isFile()) return fail('bukan file');
    if (st.size > MAX_FILE_BYTES) return fail(`file paket > ${MAX_FILE_BYTES / 1024 / 1024} MB`);
    buf = fs.readFileSync(input);
  }
  if (buf.length > MAX_FILE_BYTES) return fail(`file paket > ${MAX_FILE_BYTES / 1024 / 1024} MB`);
  const fileSha256 = sha256(buf);
  let j;
  try { j = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buf)); } catch { return { ...fail('bukan file gói (.lumpack là JSON UTF-8)'), fileSha256 }; }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return { ...fail('bukan file paket'), fileSha256 };
  if (j.lumpack !== 1) return { ...fail('bukan paket LumReels (kurang "lumpack": 1) atau format lebih baru'), fileSha256 };
  const extra = Object.keys(j).filter((k) => !TOP_KEYS.includes(k));
  if (extra.length) errors.push(`kunci tidak dikenal di paket: ${extra.slice(0, 5).join(', ')}`);
  const str = (v, max, name, { required = true } = {}) => {
    if (v === undefined && !required) return;
    if (typeof v !== 'string' || !v.trim() || v.length > max || !PLAIN.test(v)) errors.push(`${name}: teks 1–${max} karakter, tidak ada < > { } \` \\ hay karakter điều khiển`);
  };
  // id + penulis yang dicadangkan
  if (!validPackId(j.id)) errors.push('id paket harus berformat penulis.nama-paket (huruf kecil, angka, tanda hubung; masing-masing 2–24 karakter)');
  else {
    const author = j.id.split('.')[0];
    if (author === 'local' && source !== 'local') errors.push('penulis "local" hanya untuk template lokal');
    if (['lumreels', 'lumtek'].includes(author) && source !== 'export') errors.push(`penulis "${author}" chỉ nhận khi có teks ký hợp lệ (bản này chưa periksa teks ký)`);
  }
  if (typeof j.version !== 'string' || !SEMVER.test(j.version)) errors.push('version harus berformat 1.0.0');
  str(j.name, 60, 'name'); str(j.nameEn, 60, 'nameEn', { required: false }); str(j.description, 300, 'description', { required: false });
  if (!j.author || typeof j.author !== 'object' || Array.isArray(j.author)) errors.push('author harus berupa {name, contact?}');
  else {
    const ak = Object.keys(j.author).filter((k) => !['name', 'contact'].includes(k));
    if (ak.length) errors.push(`kunci tidak dikenal di author: ${ak.join(', ')}`);
    str(j.author.name, 60, 'author.name'); str(j.author.contact, 100, 'author.contact', { required: false });
  }
  if (!LICENSES.includes(j.license)) errors.push(`license harus salah satu dari ${LICENSES.join(', ')}`);
  if (!j.engine || typeof j.engine !== 'object' || Object.keys(j.engine).some((k) => k !== 'min') || typeof j.engine.min !== 'string' || !SEMVER.test(j.engine.min)) errors.push('engine phải là {min: "x.y.z"}');
  else if (cmpVersion(j.engine.min, ENGINE_VERSION) > 0) errors.push(`paket memerlukan LumReels ≥ ${j.engine.min} (saat ini: ${ENGINE_VERSION})`);
  if (j.createdAt !== undefined && (typeof j.createdAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(j.createdAt))) errors.push('createdAt phải dạng YYYY-MM-DD');
  if (!PROVENANCE.includes(j.provenance)) errors.push(`provenance harus salah satu dari ${PROVENANCE.join(', ')}`);
  if (j.sig !== null && j.sig !== undefined) warnings.push('paket memiliki tanda tangan tetapi versi ini belum memverifikasinya: diabaikan');
  if (!Array.isArray(j.items) || !j.items.length) return { ...fail('paket kosong (tidak ada item)'), fileSha256 };
  if (j.items.length > MAX_ITEMS) return { ...fail(`paket memiliki ${j.items.length} item, maksimal ${MAX_ITEMS}`), fileSha256 };

  const items = [];
  const seen = new Set();
  j.items.forEach((it, i) => {
    const at = `item ${i + 1}`;
    if (!it || typeof it !== 'object' || Array.isArray(it)) { errors.push(`${at}: harus berupa object`); return; }
    const ik = Object.keys(it).filter((k) => !ITEM_KEYS.includes(k));
    if (ik.length) errors.push(`${at}: kunci tidak dikenal ${ik.slice(0, 5).join(', ')}`);
    if (!KINDS[it.kind]) { errors.push(`${at}: kind harus template | edit-style`); return; }
    if (!validSlug(it.slug)) { errors.push(`${at}: slug "${String(it.slug).slice(0, 40)}" tidak valid (huruf kecil/số/gạch hubungkan, 2–32 karakter, không phải tên thiết bị Windows)`); return; }
    const name = `${at} (${it.kind} ${it.slug})`;
    const key = `${it.kind}/${it.slug}`;
    if (seen.has(key)) errors.push(`${name}: slug duplikat`);
    seen.add(key);
    if (it.spec !== 1) errors.push(`${name}: spec harus = 1`);
    if (typeof it.text !== 'string') { errors.push(`${name}: text tidak ada`); return; }
    if (it.blurb !== undefined) str(it.blurb, 140, `${name} blurb`);
    const r = it.kind === 'template' ? lintGuidance(it.text) : lintEditStyle(it.text, { slug: it.slug });
    for (const e of r.errors) errors.push(`${name}: ${e}`);
    let thumbBuf = null;
    if (it.thumb !== undefined && it.thumb !== null) {
      if (typeof it.thumb !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(it.thumb) || it.thumb.length > 300 * 1024) errors.push(`${name}: ảnh phải là base64 ≤ 200 KB`);
      else {
        thumbBuf = Buffer.from(it.thumb, 'base64');
        for (const e of lintWebp(thumbBuf).errors) errors.push(`${name}: ${e}`);
      }
    }
    items.push({ kind: it.kind, slug: it.slug, text: r.text, rawText: it.text, blurb: it.blurb, thumbBuf, preset: r.preset, frontmatter: r.frontmatter, warnings: r.warnings });
    for (const w of r.warnings) warnings.push(`${name}: ${w}`);
  });
  if (typeof j.contentHash !== 'string') errors.push('contentHash tidak ada');
  else if (!errors.length && contentHash(j.items) !== j.contentHash) errors.push('contentHash tidak cocok dengan isi (file berubah?)');
  const { items: _i, ...rest } = j;
  const manifest = { ...rest, items: items.map((x) => ({ kind: x.kind, slug: x.slug, spec: 1, ...(x.blurb ? { blurb: x.blurb } : {}), thumb: !!x.thumbBuf })) };
  return { manifest, items, report: { errors, warnings }, fileSha256 };
}

/** Satu pemasangan pada satu waktu (L12). */
let installing = false;

/**
 * Cài gói đã baca (hasil readPack). opts.replace: cho thay bản đã pasang (versi cao hơn).
 * Nguyên tử: tulis vào packs/.tmp-<rand> rồi rename; galat giữa chừng thì hapus folder tạm. Trả manifest đã pasang.
 */
export function installPack(pack, { source = 'file', replace = false } = {}) {
  if (!pack?.manifest || pack.report.errors.length) throw new Error('gói ditolak: ' + (pack?.report?.errors?.[0] || 'không baca được'));
  if (installing) throw new Error('sedang memasang paket lain');
  installing = true;
  const id = pack.manifest.id;
  const base = packsDir();
  const dest = packDir(id);
  let tmp = null;
  try {
    const cur = readPackManifest(id);
    if (cur) {
      const c = cmpVersion(pack.manifest.version, cur.version);
      if (c === 0 && cur.contentHash === pack.manifest.contentHash) throw new Error(`paket ${id} ${cur.version} sudah terpasang`);
      if (c === 0) throw new Error(`gói ${id} ${cur.version} đã pasang, bản này cùng versi mà konten khác: từ chối`);
      if (c < 0) throw new Error(`đã pasang ${id} ${cur.version}, baru hơn bản này (${pack.manifest.version})`);
      if (!replace) throw new Error(`đã pasang ${id} ${cur.version}; pasang ${pack.manifest.version} cần --replace`);
    }
    fs.mkdirSync(base, { recursive: true });
    tmp = path.join(base, `.tmp-${crypto.randomBytes(6).toString('hex')}`);
    fs.mkdirSync(tmp);
    const inTmp = (...p) => {
      const f = path.resolve(tmp, ...p);
      if (!f.startsWith(tmp + path.sep)) throw new Error('path keluar dari folder paket');
      return f;
    };
    for (const sub of ['templates', 'styles', 'thumbs']) fs.mkdirSync(inTmp(sub));
    for (const it of pack.items) {
      if (!validSlug(it.slug) || !KINDS[it.kind]) throw new Error('item tidak valid');
      fs.writeFileSync(inTmp(KINDS[it.kind], `${it.slug}.md`), it.text, { flag: 'wx' });
      if (it.thumbBuf) fs.writeFileSync(inTmp('thumbs', `${it.kind}-${it.slug}.webp`), it.thumbBuf, { flag: 'wx' });
    }
    const manifest = { ...pack.manifest, installedAt: new Date().toISOString(), source, fileSha256: pack.fileSha256, verified: false };
    fs.writeFileSync(inTmp('pack.json'), JSON.stringify(manifest, null, 2));
    let old = null;
    if (fs.existsSync(dest)) { old = path.join(base, `.old-${crypto.randomBytes(6).toString('hex')}`); fs.renameSync(dest, old); }
    try { fs.renameSync(tmp, dest); } catch (e) { if (old) fs.renameSync(old, dest); throw e; }
    tmp = null;
    if (old) fs.rmSync(old, { recursive: true, force: true });
    return manifest;
  } finally {
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
    installing = false;
  }
}

/** Gỡ cả gói. local.mine (mẫu tự buat) không hapus cả gói được. Job lama vẫn jalankan ulang được (PROMPT.md đã chụp guidance). */
export function uninstallPack(packId) {
  if (packId === 'local.mine') throw new Error('local.mine tidak dapat dihapus seluruhnya, hapus per item');
  const d = packDir(packId);
  if (!fs.existsSync(path.join(d, 'pack.json'))) throw new Error(`paket ${packId} belum terpasang`);
  fs.rmSync(d, { recursive: true, force: true });
  return true;
}

/** Xoá 1 mục của gói tự buat (local.*). Gói cộng đồng chỉ hapus cả gói. Hết mục thì hapus luôn folder gói. */
export function removeItem(packId, kind, slug) {
  if (!String(packId).startsWith('local.')) throw new Error('hapus per item hanya untuk template lokal; untuk paket komunitas hapus seluruh paket');
  if (!KINDS[kind] || !validSlug(slug)) throw new Error('item tidak valid');
  const d = packDir(packId);
  const man = readPackManifest(packId);
  if (!man?.items?.some((x) => x.kind === kind && x.slug === slug)) throw new Error(`item ${kind} ${slug} tidak ditemukan di ${packId}`);
  const items = man.items.filter((x) => !(x.kind === kind && x.slug === slug));
  if (!items.length) { fs.rmSync(d, { recursive: true, force: true }); return { removed: true, packRemoved: true }; }
  const tmp = path.join(d, `.pack-${crypto.randomBytes(4).toString('hex')}.json`);
  fs.writeFileSync(tmp, JSON.stringify({ ...man, items }, null, 2));
  fs.renameSync(tmp, path.join(d, 'pack.json'));
  fs.rmSync(path.join(d, KINDS[kind], `${slug}.md`), { force: true });
  fs.rmSync(path.join(d, 'thumbs', `${kind}-${slug}.webp`), { force: true });
  return { removed: true, packRemoved: false };
}

/** "009" | "template:009" | "style:sach-gon" | "tac-gia.goi/slug" → {kind, ref, file, thumbFile, slug, blurb} */
function resolveItem(spec) {
  const m = /^(template|style|edit-style):(.+)$/.exec(String(spec).trim());
  const want = m ? (m[1] === 'template' ? 'template' : 'edit-style') : null;
  const ref = m ? m[2] : String(spec).trim();
  const t = want !== 'edit-style' ? resolveTemplate(ref) : null;
  const s = want !== 'template' ? resolveEditStyle(ref) : null;
  if (t && s) throw new Error(`"${ref}" vừa là template vừa là gaya edit: tulis rõ template:${ref} hoặc style:${ref}`);
  if (t) {
    if (!t.file) throw new Error(`template ${ref} belum memiliki guidance`);
    const slug = t.source === 'builtin' ? `mau-${t.ref}` : parsePackRef(t.ref).slug;
    return { kind: 'template', ref: t.ref, file: t.file, thumbFile: t.thumbFile, slug, blurb: t.meta.blurb || undefined, packId: t.packId };
  }
  if (s) return { kind: 'edit-style', ref: s.ref, file: s.file, thumbFile: s.thumbFile, slug: s.slug, packId: s.packId };
  throw new Error(`template / gaya edit "${ref}" tidak ditemukan`);
}

/** Xuất gói → {buffer, report}. Gói không qua validator lúc impor thì không ekspor (throw). */
export function exportPack({ id, version = '1.0.0', name, nameEn, description, author, license = 'CC-BY-4.0', provenance = 'original', items, createdAt }) {
  if (!Array.isArray(items) || !items.length) throw new Error('belum ada item yang dipilih untuk diekspor');
  const out = [];
  for (const spec of items) {
    const r = resolveItem(spec);
    const lint = r.kind === 'template' ? lintGuidance(fs.readFileSync(r.file)) : lintEditStyle(fs.readFileSync(r.file), { slug: r.slug });
    if (lint.errors.length) throw new Error(`${r.ref}: ${lint.errors[0]}`);
    // §4.3 luật 3: ảnh của mẫu tự buat phải cắt từ job uji render trên máy (thumbFrom tulis lúc Lưu), không bao giờ từ video tham khảo
    if (r.packId === 'local.mine' && r.thumbFile && !readPackManifest('local.mine')?.items?.find((x) => x.kind === r.kind && x.slug === r.slug)?.thumbFrom) {
      throw new Error(`${r.ref}: gambar mini không tulis nguồn từ job uji render (kurang thumbFrom) — không ekspor`);
    }
    const thumb = r.thumbFile ? fs.readFileSync(r.thumbFile) : null;
    out.push({ kind: r.kind, slug: r.slug, spec: 1, text: lint.text, ...(r.blurb ? { blurb: r.blurb.slice(0, 140) } : {}), ...(thumb ? { thumb: thumb.toString('base64') } : {}) });
  }
  const pack = {
    lumpack: 1, id, version, name, ...(nameEn ? { nameEn } : {}), ...(description ? { description } : {}),
    author: typeof author === 'string' ? { name: author } : author, license, engine: { min: ENGINE_VERSION },
    createdAt: createdAt || new Date().toISOString().slice(0, 10), provenance, items: out, contentHash: contentHash(out), sig: null,
  };
  const buffer = Buffer.from(JSON.stringify(pack, null, 1) + '\n', 'utf8');
  const check = readPack(buffer, { source: 'export' });
  if (check.report.errors.length) throw new Error('paket gagal validasi: ' + check.report.errors.slice(0, 3).join(' | '));
  return { buffer, report: check.report, manifest: check.manifest, fileSha256: check.fileSha256 };
}

/** Mã referensi mọi mục của các gói đã pasang (cho `pack export --mine`). */
export function mineRefs() {
  const m = listPacks().find((p) => p.id === 'local.mine');
  return m ? m.items.map((x) => `${x.kind === 'template' ? 'template' : 'style'}:local.mine/${x.slug}`) : [];
}
