import fs from 'node:fs';
import path from 'node:path';
import {
  getYouTubeConfig,
  saveYouTubeConfig,
  listYouTubeQueue,
  createYouTubeQueueItem,
  updateYouTubeQueueItem,
  removeYouTubeQueueItem,
  listYouTubePresets,
  createYouTubePreset,
  updateYouTubePreset,
  removeYouTubePreset,
  getDueYouTubeScheduleSlot,
  recoverYouTubeQueue,
} from './youtube.mjs';
import { createJob, readJob, updateJob, deleteJob, runJob, logTo } from '../generator/jobs.mjs';
import { rewriteScript } from '../generator/rewrite.mjs';
import { reAudio } from '../generator/audio-job.mjs';
import { createYouTubeGenerationWorker } from './youtube-queue-worker.mjs';
import puppeteer from 'puppeteer-core';
import { findChrome } from '../engine/fontcheck.mjs';

function escHtml(str) {
  return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

async function generateClickbaitThumbnail(jobId, title, topic) {
  const jobDir = path.join(JOBS_DIR, jobId);
  const thumbPath = path.join(jobDir, 'thumbnail.jpg');
  const previewPath = path.join(jobDir, 'preview.jpg');

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
  @import url('https://fonts.googleapis.com/css2?family=Anton&family=Be+Vietnam+Pro:wght@800&display=swap');
  body {
    margin: 0;
    width: 1080px;
    height: 1920px;
    background: #111;
    font-family: 'Anton', sans-serif;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    padding: 80px;
    box-sizing: border-box;
    position: relative;
    overflow: hidden;
  }
  .bg {
    position: absolute;
    top: 0; left: 0; width: 100%; height: 100%;
    object-fit: cover;
    opacity: 0.55;
    filter: contrast(1.2) saturate(1.3);
  }
  .overlay {
    position: absolute;
    top: 0; left: 0; width: 100%; height: 100%;
    background: linear-gradient(to top, rgba(0,0,0,0.9) 30%, rgba(0,0,0,0.2) 70%);
  }
  .badge {
    position: relative;
    background: #FF6B2C;
    color: #fff;
    font-size: 42px;
    padding: 12px 28px;
    border-radius: 12px;
    align-self: flex-start;
    margin-bottom: 30px;
    text-transform: uppercase;
    letter-spacing: 2px;
    box-shadow: 0 10px 30px rgba(255,107,44,0.4);
  }
  .text {
    position: relative;
    color: #fff;
    font-size: 96px;
    line-height: 1.05;
    text-transform: uppercase;
    text-shadow: 4px 4px 0px #000, 0 20px 40px rgba(0,0,0,0.8);
    margin-bottom: 40px;
  }
</style>
</head>
<body>
  ${fs.existsSync(previewPath) ? `<img class="bg" src="file://${previewPath}" />` : ''}
  <div class="overlay"></div>
  <div class="badge">WAJIB TAHU!</div>
  <div class="text">${escHtml(title || topic)}</div>
</body>
</html>`;

  const htmlPath = path.join(jobDir, 'thumb.html');
  fs.writeFileSync(htmlPath, html);

  const chromePath = findChrome();
  if (!chromePath) return null;

  let browser;
  try {
    browser = await puppeteer.launch({
      executablePath: chromePath,
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--allow-file-access-from-files'],
    });
    const page = await browser.newPage();
    await page.setViewport({ width: 1080, height: 1920, deviceScaleFactor: 1 });
    await page.goto(`file://${htmlPath}`, { waitUntil: 'networkidle0' });
    await page.screenshot({ path: thumbPath, type: 'jpeg', quality: 90 });
    return thumbPath;
  } catch (e) {
    console.error('[thumbnail generator error]', e);
    return null;
  } finally {
    if (browser) await browser.close();
    try { fs.unlinkSync(htmlPath); } catch {}
  }
}

const JOBS_DIR = process.env.LUMREELS_HOME ? path.join(process.env.LUMREELS_HOME, 'jobs') : path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'jobs');

recoverYouTubeQueue();

function normalizeScheduleTimes(times) {
  if (!Array.isArray(times)) throw new Error('Daftar jam jadwal tidak valid');
  const normalized = times.map((time) => {
    if (typeof time !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) {
      throw new Error('Jam jadwal harus menggunakan format HH:MM');
    }
    return time;
  });
  return [...new Set(normalized)].sort();
}

export function chooseYouTubeQueueAction(queue, config, now = new Date()) {
  const slot = getDueYouTubeScheduleSlot(config.schedulerTimes, config.lastSchedulerSlot, now);
  if (!slot) return null;
  const queued = queue.find((item) => item.status === 'queued');
  return queued ? { type: 'generate', item: queued, slot } : null;
}

export async function getYouTubeAccessToken(config = getYouTubeConfig()) {
  const tokens = config.tokens;
  if (!tokens?.access_token && !tokens?.refresh_token) return null;

  const now = Date.now();
  const expiresAt = Number(tokens.expiry_date);
  const hasExpiry = Number.isFinite(expiresAt) && expiresAt > 0;
  const shouldRefresh = !!tokens.refresh_token
    && (!tokens.access_token || !hasExpiry || expiresAt <= now + 60_000);
  if (!shouldRefresh) {
    if (tokens.access_token && (!hasExpiry || expiresAt > now)) return tokens.access_token;
    throw new Error('Token YouTube sudah kedaluwarsa. Hubungkan ulang akun YouTube.');
  }
  if (!config.clientId || !config.clientSecret) {
    throw new Error('Konfigurasi OAuth YouTube tidak lengkap');
  }

  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: tokens.refresh_token,
      grant_type: 'refresh_token',
    }),
  });
  const refreshed = await response.json();
  if (!response.ok || refreshed.error || !refreshed.access_token) {
    throw new Error(refreshed.error_description || refreshed.error || 'Gagal memperbarui token YouTube');
  }

  const expiresIn = Number(refreshed.expires_in);
  const updatedTokens = {
    ...tokens,
    ...refreshed,
    refresh_token: refreshed.refresh_token || tokens.refresh_token,
    expiry_date: now + (Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 3600) * 1000,
  };
  saveYouTubeConfig({ tokens: updatedTokens });
  return updatedTokens.access_token;
}

function abortError(signal) {
  if (signal?.reason instanceof Error) return signal.reason;
  const error = new Error('The operation was aborted');
  error.name = 'AbortError';
  return error;
}

async function generateYouTubeItem(item, { signal, onProgress }) {
  onProgress?.({ stage: 'rewriting', percent: 5 });
  // Keep the original topic intact; outputLang controls the rewritten script and upload title.
  const rw = await rewriteScript({
    templateId: item.templateId,
    content: item.topic,
    durationS: item.durationS,
    guidanceLang: 'auto',
    outputLang: item.outputLang || 'id',
    signal,
  });
  if (signal.aborted) throw abortError(signal);

  onProgress?.({ stage: 'scenes', percent: 15 });
  const script = rw.script || item.topic;
  const titleText = Array.from(rw.title.trim().replace(/\s+/g, ' ')).slice(0, 92).join('');
  const title = `${titleText} #shorts`;
  const description = `${script}\n\n#lumreels #shorts`;
  updateYouTubeQueueItem(item.id, { script, title, description });

  let job;
  if (item.jobId) {
    job = readJob(item.jobId);
  }
  if (!job) {
    job = createJob({
      templateId: item.templateId,
      content: script,
      durationS: item.durationS,
      aspect: item.format === 'shorts' ? '9:16' : '16:9',
      audio: item.audio,
      mode: item.mode || item.audio?.mode || 'auto',
      model: item.model || item.audio?.model || 'auto',
      source: 'youtube-manager',
    });
    updateYouTubeQueueItem(item.id, { jobId: job.id });
  } else {
    updateJob(job.id, {
      content: script,
      durationS: item.durationS,
      aspect: item.format === 'shorts' ? '9:16' : '16:9',
      audio: item.audio,
      mode: item.mode || item.audio?.mode || 'auto',
      model: item.model || item.audio?.model || 'auto',
      status: 'queued',
    });
  }

  const finishedJob = await runJob(job.id, { force: true, signal, onProgress });
  if (finishedJob.status !== 'done') {
    if (finishedJob.status === 'cancelled' || signal.aborted) throw abortError(signal);
    throw new Error(finishedJob.error || 'Pembuatan video gagal');
  }

  if (item.audio) {
    try {
      onProgress?.({ stage: 'finalizing', percent: 85 });
      await reAudio(job.id, item.audio, { log: logTo(finishedJob), exportOut: true });
    } catch (e) {
      console.error('[youtube audio mix error]', e);
    }
  }

  try {
    onProgress?.({ stage: 'finalizing', percent: 95 });
    await generateClickbaitThumbnail(job.id, title, item.topic);
  } catch (e) {
    console.error('[clickbait thumbnail generation error]', e);
  }

  return {
    script,
    title,
    description,
    jobId: job.id,
    videoUrl: `/jobs/${job.id}/out.mp4`,
  };
}

const youtubeGenerationWorker = createYouTubeGenerationWorker({
  listQueue: listYouTubeQueue,
  updateItem: updateYouTubeQueueItem,
  generateItem: generateYouTubeItem,
});

// Loop worker penjadwal latar belakang (pindai setiap 30 detik saat aktif)
let schedulerRunning = false;
async function processYouTubeQueueWorker() {
  if (schedulerRunning) return;
  schedulerRunning = true;
  try {
    const cfg = getYouTubeConfig();
    if (!cfg.schedulerEnabled || (!cfg.tokens?.access_token && !cfg.tokens?.refresh_token)) return;

    const queue = listYouTubeQueue();
    const action = chooseYouTubeQueueAction(queue, cfg);
    if (!action) return;

    if (action.type === 'upload') {
      const nextGenerated = action.item;
      console.log(`[youtube-scheduler] Mulai mengunggah video ke YouTube secara otomatis untuk: ${nextGenerated.topic}`);
      updateYouTubeQueueItem(nextGenerated.id, { status: 'uploading', error: null });
      try {
        const mp4Path = path.join(JOBS_DIR, nextGenerated.jobId, 'out.mp4');
        if (!fs.existsSync(mp4Path)) throw new Error('File out.mp4 tidak ditemukan');
        const fileSize = fs.statSync(mp4Path).size;
        const accessToken = await getYouTubeAccessToken(cfg);
        if (!accessToken) throw new Error('Akun YouTube belum terhubung');

        const initRes = await fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json; charset=UTF-8',
            'X-Upload-Content-Length': fileSize,
            'X-Upload-Content-Type': 'video/mp4',
          },
          body: JSON.stringify({
            snippet: {
              title: nextGenerated.title || nextGenerated.topic,
              description: nextGenerated.description || '',
              tags: ['lumreels', 'shorts'],
              categoryId: '22',
            },
            status: { privacyStatus: 'private', selfDeclaredMadeForKids: false },
          }),
        });

        if (!initRes.ok) throw new Error(`Inisialisasi unggahan gagal: ${await initRes.text()}`);
        const uploadUrl = initRes.headers.get('location');
        if (!uploadUrl) throw new Error('URL unggahan tidak diterima');

        const fileStream = fs.readFileSync(mp4Path);
        const uploadRes = await fetch(uploadUrl, {
          method: 'PUT',
          headers: { 'Content-Length': fileSize, 'Content-Type': 'video/mp4' },
          body: fileStream,
        });

        if (!uploadRes.ok) throw new Error(`Unggahan gagal: ${await uploadRes.text()}`);
        const uploadData = await uploadRes.json();
        updateYouTubeQueueItem(nextGenerated.id, { status: 'uploaded', youtubeVideoId: uploadData.id });
      } catch (e) {
        updateYouTubeQueueItem(nextGenerated.id, { status: 'error', error: e.message });
      }
      return;
    }

    const queued = youtubeGenerationWorker.enqueue(action.item.id);
    if (!queued.accepted) return;
    saveYouTubeConfig({ lastSchedulerSlot: action.slot });
    console.log(`[youtube-scheduler] Queued automatic generation for: ${action.item.topic}`);
  } catch (e) {
    console.error('[youtube-scheduler error]', e);
  } finally {
    schedulerRunning = false;
  }
}

const schedulerTimer = setInterval(processYouTubeQueueWorker, 30000);
schedulerTimer.unref();

export async function handleYouTubeRoute(req, res, p, url, { send, readBody, redirectUri }) {
  if (!p.startsWith('/api/youtube')) return false;

  if (p === '/api/youtube/config' && req.method === 'GET') {
    const cfg = getYouTubeConfig();
    return send(res, 200, {
      hasClient: !!(cfg.clientId && cfg.clientSecret),
      clientId: cfg.clientId || '',
      connected: !!(cfg.tokens?.access_token || cfg.tokens?.refresh_token),
      channelTitle: cfg.channelTitle || '',
      schedulerEnabled: !!cfg.schedulerEnabled,
      schedulerTimes: cfg.schedulerTimes,
      redirectUri,
    });
  }

  if (p === '/api/youtube/presets' && req.method === 'GET') {
    return send(res, 200, listYouTubePresets());
  }

  if (p === '/api/youtube/presets' && req.method === 'POST') {
    const body = await readBody(req);
    try {
      return send(res, 201, createYouTubePreset(body));
    } catch (e) {
      return send(res, 400, { error: e.message });
    }
  }

  let presetMatch = /^\/api\/youtube\/presets\/([\w-]+)$/.exec(p);
  if (presetMatch && req.method === 'PUT') {
    const [id] = presetMatch.slice(1);
    if (!listYouTubePresets().some((preset) => preset.id === id)) {
      return send(res, 404, { error: 'Preset tidak ditemukan: ' + id });
    }
    const body = await readBody(req);
    try {
      return send(res, 200, updateYouTubePreset(id, body));
    } catch (e) {
      return send(res, 400, { error: e.message });
    }
  }

  presetMatch = /^\/api\/youtube\/presets\/([\w-]+)$/.exec(p);
  if (presetMatch && req.method === 'DELETE') {
    const [id] = presetMatch.slice(1);
    if (!listYouTubePresets().some((preset) => preset.id === id)) {
      return send(res, 404, { error: 'Preset tidak ditemukan: ' + id });
    }
    removeYouTubePreset(id);
    return send(res, 200, { ok: true });
  }

  if (p === '/api/youtube/scheduler' && req.method === 'POST') {
    const body = await readBody(req) || {};
    if (typeof body.enabled !== 'boolean') {
      return send(res, 400, { error: 'Status penjadwal tidak valid' });
    }
    let times;
    try {
      times = normalizeScheduleTimes(body.times === undefined ? getYouTubeConfig().schedulerTimes : body.times);
    } catch (e) {
      return send(res, 400, { error: e.message });
    }
    if (body.enabled && times.length === 0) {
      return send(res, 400, { error: 'Tambahkan setidaknya satu jam sebelum mengaktifkan penjadwal' });
    }
    const config = getYouTubeConfig();
    if (body.enabled && !config.tokens?.access_token && !config.tokens?.refresh_token) {
      return send(res, 400, { error: 'Hubungkan akun YouTube sebelum mengaktifkan scheduler' });
    }
    const cfg = saveYouTubeConfig({ schedulerEnabled: body.enabled, schedulerTimes: times });
    return send(res, 200, { ok: true, enabled: cfg.schedulerEnabled, times: cfg.schedulerTimes });
  }

  if (p === '/api/youtube/config' && req.method === 'POST') {
    const body = await readBody(req);
    const cfg = saveYouTubeConfig({
      clientId: String(body.clientId || '').trim(),
      clientSecret: String(body.clientSecret || '').trim(),
    });
    return send(res, 200, { ok: true, hasClient: !!(cfg.clientId && cfg.clientSecret) });
  }

  if (p === '/api/youtube/auth-url' && req.method === 'GET') {
    const cfg = getYouTubeConfig();
    if (!cfg.clientId || !cfg.clientSecret) {
      return send(res, 400, { error: 'Google Client ID dan Client Secret belum dikonfigurasi' });
    }
    const scope = encodeURIComponent('https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly');
    const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${encodeURIComponent(cfg.clientId)}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=${scope}&access_type=offline&prompt=consent`;
    return send(res, 200, { authUrl });
  }

  if (p === '/api/youtube/callback' && req.method === 'GET') {
    const code = url.searchParams.get('code');
    if (!code) return send(res, 400, { error: 'Kode otorisasi OAuth tidak ada' });
    const cfg = getYouTubeConfig();
    try {
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: cfg.clientId,
          client_secret: cfg.clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }),
      });
      const tokens = await tokenRes.json();
      if (!tokenRes.ok || tokens.error) {
        return send(res, 400, { error: tokens.error_description || tokens.error || 'Gagal menukar token Google' });
      }
      tokens.expiry_date = Date.now() + Number(tokens.expires_in || 3600) * 1000;

      // Ambil nama kanal
      const chRes = await fetch('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      });
      let channelTitle = 'Kanal YouTube Saya';
      if (chRes.ok) {
        const chData = await chRes.json();
        if (chData.items?.[0]?.snippet?.title) {
          channelTitle = chData.items[0].snippet.title;
        }
      }

      saveYouTubeConfig({ tokens, channelTitle });
      res.writeHead(302, { Location: '/?youtube=connected' });
      res.end();
      return;
    } catch (e) {
      return send(res, 500, { error: e.message });
    }
  }

  if (p === '/api/youtube/queue' && req.method === 'GET') {
    return send(res, 200, listYouTubeQueue());
  }

  if (p === '/api/youtube/queue' && req.method === 'POST') {
    const body = await readBody(req);
    try {
      const item = createYouTubeQueueItem({
        topic: body.topic,
        templateId: body.templateId,
        format: body.format,
        durationS: body.durationS,
        outputLang: body.outputLang,
        audio: body.audio,
      });
      return send(res, 201, item);
    } catch (e) {
      return send(res, 400, { error: e.message });
    }
  }

  let m = /^\/api\/youtube\/queue\/([\w-]+)$/.exec(p);
  if (m && req.method === 'DELETE') {
    const item = listYouTubeQueue().find((queued) => queued.id === m[1]);
    if (!item) return send(res, 404, { error: 'Item antrean tidak ditemukan' });
    if (item.status === 'generating' || item.status === 'waiting') {
      return send(res, 409, { error: 'Batalkan proses yang berjalan sebelum menghapus item antrean' });
    }
    if (item.jobId) {
      try {
        deleteJob(item.jobId);
      } catch (e) {
        if (e.code !== 404) console.error(`[youtube-delete] Gagal menghapus job ${item.jobId}:`, e.message);
      }
    }
    removeYouTubeQueueItem(m[1]);
    return send(res, 200, { ok: true });
  }

  m = /^\/api\/youtube\/queue\/([\w-]+)\/cancel$/.exec(p);
  if (m && req.method === 'POST') {
    const item = listYouTubeQueue().find((queued) => queued.id === m[1]);
    if (!item) return send(res, 404, { error: 'Item antrean tidak ditemukan' });
    if (!youtubeGenerationWorker.cancel(item.id)) {
      return send(res, 409, { error: 'Item antrean ini tidak dapat dibatalkan saat ini' });
    }
    return send(res, 200, listYouTubeQueue().find((queued) => queued.id === item.id));
  }

  m = /^\/api\/youtube\/queue\/([\w-]+)\/generate$/.exec(p);
  if (m && req.method === 'POST') {
    const item = listYouTubeQueue().find(x => x.id === m[1]);
    if (!item) return send(res, 404, { error: 'Item antrean tidak ditemukan' });
    const queued = youtubeGenerationWorker.enqueue(item.id);
    if (!queued.accepted) return send(res, 409, { error: 'Item antrean ini tidak dapat dimulai saat ini' });
    return send(res, 202, listYouTubeQueue().find((current) => current.id === item.id));
  }

  m = /^\/api\/youtube\/queue\/([\w-]+)\/upload$/.exec(p);
  if (m && req.method === 'POST') {
    const item = listYouTubeQueue().find(x => x.id === m[1]);
    if (!item || !item.jobId) return send(res, 404, { error: 'Belum ada video yang dibuat' });
    const body = await readBody(req).catch(() => ({}));

    const cfg = getYouTubeConfig();
    if (!cfg.tokens?.access_token && !cfg.tokens?.refresh_token) {
      return send(res, 400, { error: 'Akun YouTube belum terhubung' });
    }

    updateYouTubeQueueItem(item.id, { status: 'uploading', error: null });

    (async () => {
      try {
        const mp4Path = path.join(JOBS_DIR, item.jobId, 'out.mp4');
        if (!fs.existsSync(mp4Path)) throw new Error('File out.mp4 tidak ditemukan');

        const fileStats = fs.statSync(mp4Path);
        const fileSize = fileStats.size;
        const accessToken = await getYouTubeAccessToken(cfg);
        if (!accessToken) throw new Error('Akun YouTube belum terhubung');

        const privacyStatus = ['private', 'unlisted', 'public'].includes(body.privacyStatus) ? body.privacyStatus : 'private';
        const publishAt = body.privacyStatus === 'scheduled' && body.publishAt ? new Date(body.publishAt).toISOString() : null;

        // Langkah 1: Inisialisasi sesi unggah resumable
        const initRes = await fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json; charset=UTF-8',
            'X-Upload-Content-Length': fileSize,
            'X-Upload-Content-Type': 'video/mp4',
          },
          body: JSON.stringify({
            snippet: {
              title: item.title || item.topic,
              description: item.description || '',
              tags: ['lumreels', 'shorts'],
              categoryId: '22', // People & Blogs
            },
            status: {
              privacyStatus: publishAt ? 'private' : privacyStatus,
              ...(publishAt ? { publishAt } : {}),
              selfDeclaredMadeForKids: false,
            },
          }),
        });

        if (!initRes.ok) {
          const errText = await initRes.text();
          throw new Error(`Inisialisasi unggahan YouTube gagal (${initRes.status}): ${errText}`);
        }

        const uploadUrl = initRes.headers.get('location');
        if (!uploadUrl) throw new Error('URL unggahan tidak diterima dari YouTube');

        // Langkah 2: Unggah file mp4
        const fileStream = fs.readFileSync(mp4Path);
        const uploadRes = await fetch(uploadUrl, {
          method: 'PUT',
          headers: {
            'Content-Length': fileSize,
            'Content-Type': 'video/mp4',
          },
          body: fileStream,
        });

        if (!uploadRes.ok) {
          const errText = await uploadRes.text();
          throw new Error(`Unggah video ke YouTube gagal (${uploadRes.status}): ${errText}`);
        }

        const uploadData = await uploadRes.json();
        const youtubeVideoId = uploadData.id;

        const thumbPath = path.join(JOBS_DIR, item.jobId, 'thumbnail.jpg');
        if (fs.existsSync(thumbPath)) {
          try {
            await fetch(`https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${youtubeVideoId}`, {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'image/jpeg',
              },
              body: fs.readFileSync(thumbPath),
            });
          } catch (e) {
            console.error('[youtube thumbnail upload error]', e);
          }
        }

        updateYouTubeQueueItem(item.id, {
          status: 'uploaded',
          youtubeVideoId,
        });
      } catch (e) {
        updateYouTubeQueueItem(item.id, { status: 'error', error: e.message });
      }
    })().catch(console.error);

    return send(res, 202, updateYouTubeQueueItem(item.id, { status: 'uploading' }));
  }

  m = /^\/api\/youtube\/queue\/([\w-]+)\/publish$/.exec(p);
  if (m && req.method === 'POST') {
    const item = listYouTubeQueue().find(x => x.id === m[1]);
    if (!item || !item.youtubeVideoId) return send(res, 404, { error: 'Video belum diunggah ke YouTube' });

    const cfg = getYouTubeConfig();
    if (!cfg.tokens?.access_token && !cfg.tokens?.refresh_token) {
      return send(res, 400, { error: 'Akun YouTube belum terhubung' });
    }

    try {
      const accessToken = await getYouTubeAccessToken(cfg);
      if (!accessToken) return send(res, 400, { error: 'Akun YouTube belum terhubung' });
      const pubRes = await fetch(`https://www.googleapis.com/youtube/v3/videos?part=status`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          id: item.youtubeVideoId,
          status: { privacyStatus: 'public' },
        }),
      });

      if (!pubRes.ok) {
        const errText = await pubRes.text();
        throw new Error(`Gagal mempublikasikan video: ${errText}`);
      }

      updateYouTubeQueueItem(item.id, { status: 'published' });
      return send(res, 200, { ok: true });
    } catch (e) {
      return send(res, 500, { error: e.message });
    }
  }

  return send(res, 404, { error: 'API YouTube ini tidak tersedia' });
}
