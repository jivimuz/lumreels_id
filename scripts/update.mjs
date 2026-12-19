#!/usr/bin/env node
// Kiểm versi baru trên GitHub sebelum jalankan app (npm start panggil qua "prestart").
//   node scripts/update.mjs          : periksa, có versi baru thì tanya pembaruan (default Có)
//   node scripts/update.mjs --json   : chỉ periksa, in JSON (server pakai để tampilkan pemberitahuan trong antarmuka)
//   node scripts/update.mjs --yes    : có versi baru thì pembaruan luôn, không tanya
// Lewati: LUMREELS_SKIP_UPDATE=1. Máy tidak ada jaringan / không phải bản clone git thì lewati êm, app vẫn jalankan.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const git = (args, timeout = 15000) => spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', timeout, windowsHide: true });

// npm (bản khác trên máy pengguna) hay tự tulis lại package-lock.json. File này sinh ra từ package.json, nhưng để
// ở status đã ubah thì git pull/checkout diblokir và app không bao giờ lên versi baru → kembalikan về bản đã commit.
const LOCK = 'package-lock.json';
export function restoreLock() {
  if (git(['ls-files', '--error-unmatch', LOCK], 5000).status !== 0) return false;
  if (git(['diff', '--quiet', '--', LOCK], 5000).status === 0) return false;
  return git(['checkout', '--', LOCK], 10000).status === 0;
}

export function checkUpdate({ fetch = true } = {}) {
  if (!fs.existsSync(path.join(ROOT, '.git'))) return { ok: false, reason: 'Không phải bản clone git (tải zip?), không tự periksa được versi baru' };
  if (git(['--version'], 5000).status !== 0) return { ok: false, reason: 'Git belum terpasang' };
  const up = git(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], 5000);
  if (up.status !== 0) return { ok: false, reason: 'Branch saat ini tidak melacak branch remote di GitHub' };
  if (fetch) {
    const f = git(['fetch', '--quiet', '--no-tags'], 20000);
    if (f.status !== 0) return { ok: false, reason: 'Tidak dapat terhubung ke GitHub (tidak ada koneksi?)' };
  }
  const behind = Number(git(['rev-list', '--count', 'HEAD..@{u}']).stdout.trim()) || 0;
  const ahead = Number(git(['rev-list', '--count', '@{u}..HEAD']).stdout.trim()) || 0;
  // package-lock.json bị npm tulis lại không tính là "ubah tay": applyUpdate tự kembalikan nó về sebelum pull
  const dirty = git(['status', '--porcelain', '--untracked-files=no']).stdout.split(/\r?\n/).filter((l) => l.trim() && l.slice(3) !== LOCK).length > 0;
  const changes = behind ? git(['log', '--format=%s', '-n', '8', 'HEAD..@{u}']).stdout.trim().split(/\r?\n/).filter(Boolean) : [];
  return { ok: true, behind, ahead, dirty, upstream: up.stdout.trim(), changes, checkedAt: new Date().toISOString() };
}

export function applyUpdate(log = console.log) {
  const before = git(['rev-parse', 'HEAD']).stdout.trim();
  restoreLock();
  const pull = git(['pull', '--ff-only', '--quiet'], 120000);
  if (pull.status !== 0) return { ok: false, error: (pull.stderr || pull.stdout || '').trim().slice(-400) };
  const changed = git(['diff', '--name-only', before, 'HEAD']).stdout.split(/\r?\n/);
  if (changed.some((f) => f === 'package.json' || f === 'package-lock.json')) {
    log('Dependensi berubah, menjalankan npm install…');
    const npm = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['install', '--no-audit', '--no-fund'], { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32', timeout: 15 * 60 * 1000 });
    if (npm.status !== 0) return { ok: false, error: 'npm install gagal, jalankan manual: npm install' };
    restoreLock(); // giữ bản clone sạch để lần pembaruan sau không diblokir
  }
  return { ok: true, files: changed.filter(Boolean).length };
}

function ask(q) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const t = setTimeout(() => { rl.close(); console.log('(tidak ada jawaban setelah 30 detik, menjalankan versi saat ini)'); resolve(false); }, 30000);
    rl.question(q, (a) => { clearTimeout(t); rl.close(); resolve(!/^\s*(n|no|k|không|khong)\s*$/i.test(a)); });
  });
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--json')) { process.stdout.write(JSON.stringify(checkUpdate())); return; }
  if (process.env.LUMREELS_SKIP_UPDATE === '1') return;
  console.log('LumReels: memeriksa pembaruan di GitHub…');
  const r = checkUpdate();
  if (!r.ok) { console.log(`  Pemeriksaan pembaruan dilewati: ${r.reason}.`); return; }
  if (!r.behind) { console.log('  Sudah menggunakan versi terbaru.'); return; }
  console.log(`\n  ★ Ada ${r.behind} pembaruan baru:`);
  for (const c of r.changes) console.log('    • ' + c);
  if (r.behind > r.changes.length) console.log(`    • … dan ${r.behind - r.changes.length} perubahan lainnya`);
  if (r.dirty || r.ahead) {
    console.log(`\n  Máy có ${r.dirty ? 'file đã ubah tay' : ''}${r.dirty && r.ahead ? ' và ' : ''}${r.ahead ? 'commit riêng belum ada trên GitHub' : ''}, nên không tự pembaruan.`);
    console.log('  Gabungkan manual: git stash && git pull && git stash pop   (lalu npm install jika perlu)\n');
    return;
  }
  const yes = argv.includes('--yes') || process.env.LUMREELS_AUTO_UPDATE === '1' || (process.stdin.isTTY ? await ask('\n  Cập nhật ngay sebelum jalankan? [Y/n] ') : false);
  if (!yes) { console.log('  Menjalankan versi saat ini. Perbarui nanti dengan: git pull && npm install\n'); return; }
  const u = applyUpdate();
  if (u.ok) console.log(`  Diperbarui (${u.files} file). Memulai versi baru…\n`);
  else console.log(`  Pembaruan gagal: ${u.error}\n  Menjalankan versi saat ini. Perbarui manual: git pull && npm install\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.log('  Pemeriksaan pembaruan dilewati: ' + e.message); });
}
