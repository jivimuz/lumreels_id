// Mode "claude": jalankan Claude Code headless (claude -p) di folder job dengan izin terbatas.
// JANGAN pakai flag lewati izin. Mode terkunci (default, lihat engine/sandbox.mjs restrictMode): Read/Write/Edit hanya di
// folder job (./**) dan hanya 1 perintah preview; env tidak membawa kunci/token; LUMREELS_JAIL = folder job untuk preview.mjs.
// LUMREELS_RESTRICT=off (atau community dengan template bawaan): set tool lama (Read/Write/Edit polos + preview/render).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { stripSecrets } from '../engine/sandbox.mjs';

export function findClaude() {
  if (process.env.CLAUDE_BIN && fs.existsSync(process.env.CLAUDE_BIN)) return process.env.CLAUDE_BIN;
  const which = spawnSync(process.platform === 'win32' ? 'where.exe' : 'which', ['claude'], { encoding: 'utf8' });
  const hits = (which.stdout || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  // Windows: `where claude` mencantumkan shim bash npm tanpa ekstensi (spawn ENOENT) → prioritaskan .exe, lalu .cmd
  const hit = hits.find((h) => /\.exe$/i.test(h)) || hits.find((h) => /\.cmd$/i.test(h)) || hits[0];
  if (hit) return hit;
  const home = os.homedir();
  const cands = [path.join(home, '.local', 'bin', 'claude.exe'), path.join(home, '.local', 'bin', 'claude')];
  return cands.find((c) => fs.existsSync(c)) || null;
}

/**
 * Perintah sebenarnya untuk menjalankan Claude Code: { cmd, pre }. Di Windows, Node tidak dapat spawn shim .cmd / tanpa ekstensi
 * dari npm tanpa shell (ENOENT / EINVAL). Jadi baca shim untuk mendapatkan target sebenarnya:
 * cli.js → jalankan dengan node LumReels saat ini; .exe → jalankan langsung.
 */
export function claudeCommand() {
  const bin = findClaude();
  if (!bin) return null;
  if (process.platform !== 'win32' || /\.exe$/i.test(bin)) return { cmd: bin, pre: [] };
  const dir = path.dirname(bin);
  const asCmd = (t) => (/\.exe$/i.test(t) ? { cmd: t, pre: [] } : { cmd: process.execPath, pre: [t] });
  const base = bin.replace(/\.(cmd|ps1)$/i, '');
  for (const shim of [base + '.cmd', base + '.ps1', base]) {
    let txt = '';
    try { txt = fs.readFileSync(shim, 'utf8'); } catch { continue; }
    // npm cmd-shim: "%dp0%\node_modules\...\cli.js" | ps1/sh: "$basedir/node_modules/.../cli.js"
    const m = txt.match(/(?:%~?dp0%?|\$basedir)[\\/]([^"'\r\n%]+?\.(?:c?js|mjs|exe))/i);
    if (m) {
      const t = path.join(dir, ...m[1].split(/[\\/]/));
      if (fs.existsSync(t)) return asCmd(t);
    }
  }
  for (const rel of [['node_modules', '@anthropic-ai', 'claude-code', 'cli.js'], ['node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe']]) {
    const t = path.join(dir, ...rel);
    if (fs.existsSync(t)) return asCmd(t);
  }
  return { cmd: bin, pre: [] };
}

/** spawn Claude Code dengan argumen yang diberikan (melalui claudeCommand). */
export function spawnClaude(args, opts) {
  const c = claudeCommand();
  if (!c) throw new Error('Perintah claude tidak ditemukan (pasang Claude Code atau atur CLAUDE_BIN)');
  return spawn(c.cmd, [...c.pre, ...args], opts);
}

/** Set tool mode terkunci (L1): baca/tulis/ubah hanya di cwd = folder job, Bash hanya perintah preview. */
export const ALLOWED_TOOLS = [
  'Read(./**)',
  'Write(./**)',
  'Edit(./**)',
  'Bash(node ../../engine/preview.mjs:*)',
];
/** Set tool lama (LUMREELS_RESTRICT=off, atau template bawaan saat flag = community). */
export const LEGACY_TOOLS = [
  'Read',
  'Write',
  'Edit',
  'Bash(node ../../engine/preview.mjs:*)',
  'Bash(node ../../engine/render.mjs:*)',
];

/** Env untuk proses Claude dengan tool: hapus semua variabel berisi KEY/TOKEN/SECRET/PASSWORD (L2), pertahankan token login Claude Code. */
export function claudeEnv(extra = {}) {
  return { ...stripSecrets(process.env, { keep: ['CLAUDE_CODE_OAUTH_TOKEN'] }), ...extra };
}

function abortError(signal) {
  if (signal?.reason instanceof Error) return signal.reason;
  const error = new Error('The operation was aborted');
  error.name = 'AbortError';
  return error;
}

export function claudeArgs({ maxTurns = 40, model, restricted = true } = {}) {
  return [
    ...(model ? ['--model', model] : []),
    '-p',
    '--output-format', 'stream-json', '--verbose',
    '--permission-mode', 'default',
    // mode terkunci: hanya muat 4 tool inti (sembunyikan Artifact/WebFetch/… agar tidak dicoba lalu ditolak)
    ...(restricted ? ['--tools', 'Read,Write,Edit,Bash'] : []),
    '--allowedTools', ...(restricted ? ALLOWED_TOOLS : LEGACY_TOOLS),
    '--disallowedTools', 'WebFetch', 'WebSearch', 'Agent', 'NotebookEdit',
    '--setting-sources', 'project',
    '--strict-mcp-config',
    '--no-session-persistence',
    '--max-turns', String(maxTurns),
  ];
}

/** Jalankan claude headless, prompt lewat stdin. Mengembalikan {ok, error?, result?}. */
export function runClaude(cwd, prompt, log = console.log, { timeoutMs = 25 * 60 * 1000, model, restricted = true, signal } = {}) {
  if (signal?.aborted) return Promise.reject(abortError(signal));
  const bin = findClaude();
  if (!bin) return Promise.resolve({ ok: false, error: 'Perintah claude tidak ditemukan (atur CLAUDE_BIN atau tambahkan ke PATH)' });
  return new Promise((resolve, reject) => {
    log(`claude: ${bin}${model ? ' · model ' + model : ''}${restricted ? ' · mode terkunci' : ''} (cwd ${cwd})`);
    const env = restricted ? claudeEnv({ LUMREELS_JAIL: path.resolve(cwd) }) : (({ ANTHROPIC_API_KEY, LUMREELS_JAIL, ...e }) => e)(process.env);
    const p = spawnClaude(claudeArgs({ model, restricted }), { cwd, windowsHide: true, env });
    const raw = fs.createWriteStream(path.join(cwd, 'claude.stream.jsonl'));
    let buf = '';
    let result = null;
    let errText = '';
    const timer = setTimeout(() => { log('claude: waktu habis, dihentikan'); p.kill(); }, timeoutMs);
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      raw.end();
    };
    const stop = () => p.kill();
    signal?.addEventListener('abort', stop, { once: true });
    if (signal?.aborted) stop();
    p.stdout.on('data', (d) => {
      raw.write(d);
      buf += d.toString();
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        try {
          const ev = JSON.parse(line);
          if (ev.type === 'assistant') {
            for (const c of ev.message?.content || []) {
              if (c.type === 'tool_use') log(`claude → ${c.name} ${JSON.stringify(c.input).slice(0, 140)}`);
              else if (c.type === 'text' && c.text.trim()) log('claude: ' + c.text.trim().slice(0, 300));
            }
          } else if (ev.type === 'result') result = ev;
        } catch { /* baris bukan JSON */ }
      }
    });
    p.stderr.on('data', (d) => { errText += d.toString(); });
    p.on('error', (e) => {
      cleanup();
      if (signal?.aborted) return reject(abortError(signal));
      resolve({ ok: false, error: 'galat spawn claude: ' + e.message });
    });
    p.on('close', (code) => {
      cleanup();
      if (signal?.aborted) return reject(abortError(signal));
      if (errText.trim()) log('claude stderr: ' + errText.trim().slice(-1500));
      for (const d of result?.permission_denials || []) log(`claude: ditolak ${d.tool_name} ${JSON.stringify(d.tool_input || {}).slice(0, 200)}`);
      const sceneOk = fs.existsSync(path.join(cwd, 'scene', 'index.html'));
      if (code !== 0 || result?.is_error) {
        return resolve({ ok: false, error: `claude keluar dengan kode ${code}: ${(result?.result || errText || '').toString().trim().slice(-800)}` });
      }
      if (!sceneOk) return resolve({ ok: false, error: 'claude selesai tetapi scene/index.html tidak ditemukan' });
      resolve({ ok: true, result: result?.result });
    });
    p.stdin.end(prompt);
  });
}
