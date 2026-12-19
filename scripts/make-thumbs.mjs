#!/usr/bin/env node
// Cắt 1 khung keyframe làm gambar mini mẫu trong lưới UI (360×640 webp):
//   mẫu gốc "106"            → templates/thumbs/106.webp (có trong repo)
//   mẫu tự buat "local.x/slug" → ~/.lumreels/packs/local.x/thumbs/template-slug.webp (tulis luôn thumb:true vào pack.json)
//   mẫu gói cộng đồng: từ chối (ảnh đi theo gói, không ubah gói của người khác)
//   node scripts/make-thumbs.mjs <mã mẫu> <jobId | file.mp4> [--at 5.5] [--force] [-o file.webp]
//   vd: node scripts/make-thumbs.mjs 106 261128071500-106-ab12      (lấy jobs/<jobId>/out.mp4)
// Default cắt ở detik 5,5 (thường là lúc cảnh đã đủ elemen); video pendek hơn thì lấy gần cuối.
// Cần ffmpeg/ffprobe trong PATH. Đã có ảnh thì không tulis đè, trừ khi --force.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, probe, run } from '../engine/lib.mjs';
import { resolveTemplate, parsePackRef, packDir, readPackManifest, TEMPLATES_DIR } from '../packs/registry.mjs';
import { lintWebp } from '../packs/lint.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const OUT_DIR = path.join(TEMPLATES_DIR, 'thumbs');
const { pos, opt } = parseArgs(process.argv.slice(2));
const [idArg, src] = pos;
if (!idArg || !src) {
  console.log('Pakai: node scripts/make-thumbs.mjs <templateId> <jobId | file.mp4> [--at 5.5] [--force]');
  process.exit(2);
}
const tpl = resolveTemplate(String(idArg));
if (!tpl) {
  if (/^\d{1,3}$/.test(String(idArg))) console.warn(`Peringatan: mẫu ${String(idArg).padStart(3, '0')} belum ada trong catalog.json (jalankan node scripts/sync-catalog.mjs)`);
  else { console.error(`Không thấy mẫu "${idArg}" (mẫu gốc 1–3 teks số hoặc mã gói tac-gia.ten-goi/slug đã pasang)`); process.exit(2); }
}
if (tpl && tpl.source === 'pack') { console.error(`Mẫu ${tpl.ref} thuộc gói cộng đồng: ảnh đi theo gói, không ubah được.`); process.exit(2); }
const id = tpl ? tpl.ref : String(idArg).padStart(3, '0');
const packRef = tpl && tpl.source === 'local' ? parsePackRef(tpl.ref) : null;

let mp4 = src;
if (!/\.mp4$/i.test(src)) {
  if (!/^[\w-]{1,80}$/.test(src)) { console.error('jobId tidak valid'); process.exit(2); }
  mp4 = path.join(ROOT, 'jobs', src, 'out.mp4');
}
if (!fs.existsSync(mp4)) { console.error(`Tidak ditemukan ${mp4} (render job dulu: node cli.mjs render <jobId>)`); process.exit(1); }

const out = typeof opt.o === 'string' ? path.resolve(opt.o)
  : packRef ? path.join(packDir(packRef.packId), 'thumbs', `template-${packRef.slug}.webp`) : path.join(OUT_DIR, `${id}.webp`);
if (fs.existsSync(out) && !opt.force) { console.error(`${out} sudah ada. Tambahkan --force untuk menimpa.`); process.exit(1); }

const dur = Number((await probe(mp4))?.format?.duration) || 0;
let at = opt.at === undefined || opt.at === true ? 5.5 : Number(String(opt.at).replace(',', '.'));
if (!Number.isFinite(at) || at < 0) { console.error('--at harus berupa angka detik'); process.exit(2); }
if (dur && at > dur - 0.1) at = Math.max(0, dur - 0.5);

fs.mkdirSync(path.dirname(out), { recursive: true });
const r = await run('ffmpeg', ['-v', 'error', '-y', '-ss', String(at), '-i', mp4, '-frames:v', '1',
  '-vf', 'scale=360:640:force_original_aspect_ratio=increase:flags=lanczos,crop=360:640', '-c:v', 'libwebp', '-quality', '80', out]);
if (r.code !== 0 || !fs.existsSync(out)) { console.error('galat ffmpeg:\n' + r.out); process.exit(1); }
if (packRef && typeof opt.o !== 'string') {
  const bad = lintWebp(fs.readFileSync(out)).errors;
  if (bad.length) { fs.rmSync(out, { force: true }); console.error('gambar gagal validasi: ' + bad[0]); process.exit(1); }
  const man = readPackManifest(packRef.packId);
  const items = man.items.map((x) => (x.kind === 'template' && x.slug === packRef.slug ? { ...x, thumb: true } : x));
  fs.writeFileSync(path.join(packDir(packRef.packId), 'pack.json'), JSON.stringify({ ...man, items }, null, 2));
}
console.log(`${path.relative(ROOT, out)} (${Math.round(fs.statSync(out).size / 1024)} KB, khung ${at}s của ${path.relative(ROOT, mp4)})`);
