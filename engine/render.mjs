#!/usr/bin/env node
// node engine/render.mjs <sceneDir> -o out.mp4 [--audio nhac.mp3] [--quality draft|looks|delivery]
// MP4 H.264 30fps qua HyperFrames, cỡ theo #root của cảnh (1080x1920 hoặc khung khác: engine/ratio.mjs). --audio: ghép 1 file audio (narasi/musik) setelah render hình.
// Có <sceneDir>/audio.json thì tự trộn musik + sfx + lời (engine/audio/) và ghép; bản không tiếng giữ ở out.silent.mp4.
// Khoá như preview.mjs: LUMREELS_JAIL (keluar dengan kode 2 nếu cảnh / file ra / --audio ngoài jail), CSP, Chromium không mạng.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { syncLib, lintScene, runHF, run, parseArgs, probe } from './lib.mjs';
import { fontCheck } from './fontcheck.mjs';
import { loadAudioSpec, addAudio } from './audio/mix.mjs';
import { applyAudioPrefs } from './audio/prefs.mjs';
import { assertJail, withCsp, offlineEnv, lockEngine, JailError } from './sandbox.mjs';

function throwIfAborted(signal) {
  if (signal?.aborted) {
    if (signal.reason instanceof Error) throw signal.reason;
    const error = new Error('The operation was aborted');
    error.name = 'AbortError';
    throw error;
  }
}

export function parseHyperFramesProgressLine(line) {
  const marker = String(line).match(/^@hf-progress (.*)$/);
  if (!marker) return null;
  try {
    const data = JSON.parse(marker[1]);
    if (typeof data?.pct !== 'number' && typeof data?.pct !== 'string') return null;
    const pct = Number(data.pct);
    if (!Number.isFinite(pct)) return null;
    return {
      pct: Math.min(100, Math.max(0, pct)),
      code: data.code,
      done: data.done,
      total: data.total,
    };
  } catch {
    return null;
  }
}

export async function render(sceneDir, outFile, { audio, audioPrefs, quality = 'looks', log = console.log, restricted = !!process.env.LUMREELS_JAIL, expect = null, signal, onProgress } = {}) {
  throwIfAborted(signal);
  sceneDir = path.resolve(sceneDir);
  outFile = path.resolve(outFile || path.join(sceneDir, 'out.mp4'));
  assertJail([sceneDir, outFile, audio && path.resolve(audio)]);
  if (!fs.existsSync(path.join(sceneDir, 'index.html'))) return { ok: false, errors: [`Tidak ditemukan ${path.join(sceneDir, 'index.html')}`] };
  syncLib(sceneDir);
  const lint = lintScene(sceneDir, { restricted, expect });
  const lock = lockEngine(restricted);
  for (const w of lint.warnings) log('CẢNH BÁO: ' + w);
  if (lint.errors.length) {
    for (const e of lint.errors) log('GALAT: ' + e);
    return { ok: false, errors: lint.errors };
  }
  const { width, height } = lint.meta;
  if (!expect && (width !== 1080 || height !== 1920)) log(`ukuran ${width}x${height} (bukan 9:16 default)`);
  // scene/audio.json (musik + sfx + lời tự total hợp) → render hình ra out.silent.mp4 rồi trộn + ghép vào out.mp4.
  // --audio file (ghép thẳng 1 file) được ưu tiên hơn audio.json.
  let audioSpec = null;
  if (!audio) {
    // audioPrefs (opsional của job: {music, voice, sfx, fallbackStyle}) tulis đè audio.json; tidak ada audio.json mà có musik fallback thì vẫn có tiếng
    try { audioSpec = applyAudioPrefs(loadAudioSpec(sceneDir), audioPrefs); } catch (e) { log('GALAT: ' + e.message); return { ok: false, errors: [e.message] }; }
  }
  const silent = audio ? outFile.replace(/\.mp4$/i, '.video.mp4') : audioSpec ? outFile.replace(/\.mp4$/i, '.silent.mp4') : outFile;
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  let lastLogBucket = -1;
  let lastProgressBucket = -1;
  const fcP = process.env.VIDEOAI_FONTCHECK !== '0' ? fontCheck(sceneDir, { log, signal }) : Promise.resolve(null);
  const [r, fc] = await Promise.all([
    withCsp(sceneDir, () => runHF(['render', sceneDir, '-o', silent, '-f', '30', '-q', quality], {
      cwd: sceneDir,
      env: offlineEnv(lock),
      signal,
      onLine: (l) => {
        const progress = parseHyperFramesProgressLine(l);
        if (progress) {
          const logBucket = Math.floor(progress.pct / 10);
          if (logBucket !== lastLogBucket) {
            lastLogBucket = logBucket;
            log(`render ${progress.pct}% ${progress.code}${progress.total ? ` ${progress.done}/${progress.total}` : ''}`);
          }
          const progressBucket = Math.floor(progress.pct / 5);
          if (progressBucket !== lastProgressBucket) {
            lastProgressBucket = progressBucket;
            onProgress?.(progress.pct);
          }
        } else if (!String(l).startsWith('@hf-progress ') && /error|galat|fail/i.test(l) && !l.includes('[INFO]')) {
          log(l);
        }
      },
    }), lock),
    fcP,
  ]);
  throwIfAborted(signal);
  if (r.code !== 0 || !fs.existsSync(silent)) {
    log(r.out.slice(-3000));
    return { ok: false, errors: ['Galat render HyperFrames (kode ' + r.code + ')'] };
  }
  if (audio) {
    // Chỗ gắn audio: pertahankan hình, AAC 192k, cắt theo panjang hình.
    const a = await run('ffmpeg', ['-y', '-v', 'error', '-i', silent, '-i', path.resolve(audio), '-map', '0:v:0', '-map', '1:a:0',
      '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', outFile], { signal });
    if (a.code !== 0) return { ok: false, errors: ['galat gabung audio: ' + a.out.slice(-500)] };
    fs.rmSync(silent, { force: true });
  }
  let audioRes = null;
  if (audioSpec) {
    try { audioRes = await addAudio(sceneDir, silent, outFile, { log, spec: audioSpec, signal }); }
    catch (e) {
      if (signal?.aborted || e?.name === 'AbortError') throw e;
      log('PERINGATAN: pencampuran audio gagal, mempertahankan video tanpa suara: ' + e.message);
      fs.copyFileSync(silent, outFile);
      audioRes = { ok: false, error: e.message };
    }
  }
  const info = await probe(outFile, { signal });
  const v = info?.streams?.find((s) => s.codec_name === 'h264') || info?.streams?.[0];
  log(`out: ${outFile}  ${v?.codec_name} ${v?.width}x${v?.height} ${v?.r_frame_rate} ${(+info?.format?.duration).toFixed(2)}s`);
  return { ok: true, file: outFile, probe: info, fonts: fc ? fc.issues : null, audio: audioRes };
}

if (path.resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  const { pos, opt } = parseArgs(process.argv.slice(2));
  if (!pos[0]) { console.error('Pakai: node engine/render.mjs <sceneDir> -o out.mp4 [--audio file] [--quality draft|looks|delivery]'); process.exit(2); }
  const t0 = Date.now();
  let res;
  try { res = await render(pos[0], opt.o || opt.out, { audio: opt.audio, quality: opt.quality || 'looks' }); } catch (e) {
    if (e instanceof JailError) { console.error('GALAT: ' + e.message); process.exit(2); }
    throw e;
  }
  console.log(`${res.ok ? 'OK' : 'FAIL'} sau ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  process.exit(res.ok ? 0 : 1);
}
