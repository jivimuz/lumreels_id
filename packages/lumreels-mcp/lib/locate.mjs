// Cari instalasi LumReels di mesin. Hanya BACA disk: tidak mengunduh, memasang, atau mengubah apa pun.
// Urutan: LUMREELS_DIR → %LOCALAPPDATA%\LumReels\app (pemasang Windows) → ~/.lumreels/app.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const INSTALL_URL = 'https://github.com/lumtekvn/lumreels#install';
export const MIN_NODE_MAJOR = 22;

/** Folder kandidat berdasarkan urutan prioritas: [{ dir, from }]. */
export function candidates(env = process.env) {
  const out = [];
  const custom = expandHome((env.LUMREELS_DIR || '').trim());
  // Abaikan nilai kosong atau placeholder yang belum diganti (mis. ${user_config.lumreels_dir} dari MCPB jika dikosongkan pengguna).
  // Path relatif: biarkan agar inspect() melaporkan galat (cwd klien MCP tidak dapat diprediksi).
  if (custom && !custom.startsWith('${')) out.push({ dir: path.isAbsolute(custom) ? path.resolve(custom) : custom, from: 'LUMREELS_DIR' });
  if (env.LOCALAPPDATA) out.push({ dir: path.join(env.LOCALAPPDATA, 'LumReels', 'app'), from: 'Windows installer' });
  out.push({ dir: path.join(os.homedir(), '.lumreels', 'app'), from: '~/.lumreels/app' });
  return out;
}

/** "~", "~/x", "~\x" → folder home. Shell tidak mengekspansi ~ di dalam file konfigurasi JSON klien MCP. */
export function expandHome(p) {
  if (p === '~') return os.homedir();
  if (p.startsWith('~/') || p.startsWith('~\\')) return path.join(os.homedir(), p.slice(2));
  return p;
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

/** Periksa 1 folder: mengembalikan { ok, dir, from, version, problem }. problem = penjelasan untuk pengguna jika belum bisa dipakai. */
export function inspect(dir, from) {
  if (!path.isAbsolute(dir)) return { ok: false, dir, from, problem: `${from} must be an absolute path (got "${dir}"), e.g. C:\\Users\\you\\LumReels\\app or ~/lumreels` };
  const server = path.join(dir, 'mcp', 'server.mjs');
  if (!fs.existsSync(server)) return { ok: false, dir, from, problem: `no LumReels app at ${dir} (mcp/server.mjs missing)` };
  const pkg = readJson(path.join(dir, 'package.json'));
  if (!pkg || pkg.name !== 'lumreels') return { ok: false, dir, from, problem: `${dir} has mcp/server.mjs but its package.json is not the LumReels app` };
  if (!fs.existsSync(path.join(dir, 'node_modules', '@modelcontextprotocol', 'sdk', 'package.json'))) {
    return { ok: false, dir, from, version: pkg.version, problem: `LumReels ${pkg.version} at ${dir} is not set up yet: run "npm install" in that folder` };
  }
  return { ok: true, dir, from, version: pkg.version, server };
}

/**
 * Instalasi valid pertama. Jika LUMREELS_DIR disetel tetapi salah, JANGAN jatuh ke lokasi lain (hindari salah versi),
 * kembalikan galatnya sendiri. Tidak ditemukan: { ok:false, problems:[...] }.
 */
export function locate(env = process.env) {
  const problems = [];
  for (const { dir, from } of candidates(env)) {
    const r = inspect(dir, from);
    if (r.ok) return r;
    if (from === 'LUMREELS_DIR') return { ...r, problems: [r.problem] };
    // Folder yang tidak ada diabaikan; jika ada tetapi rusak maka dilaporkan.
    if (fs.existsSync(dir)) problems.push(r.problem);
  }
  return { ok: false, problems };
}

export function nodeTooOld(version = process.versions.node) {
  return Number(version.split('.')[0]) < MIN_NODE_MAJOR;
}
