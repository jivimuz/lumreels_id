import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { normalizeAudioPrefs } from '../engine/audio/prefs.mjs';

const ROOT = process.env.LUMREELS_HOME || path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const YT_DIR = path.join(ROOT, 'data', 'youtube');
const QUEUE_FILE = path.join(YT_DIR, 'queue.json');
const CONFIG_FILE = path.join(YT_DIR, 'config.json');
const PRESETS_FILE = path.join(YT_DIR, 'presets.json');
const OUTPUT_LANGS = new Set(['en', 'id']);
const DEFAULT_CONFIG = {
  clientId: '',
  clientSecret: '',
  tokens: null,
  schedulerEnabled: false,
  schedulerTimes: [],
  lastSchedulerSlot: null,
};

function ensureDir() {
  if (!fs.existsSync(YT_DIR)) {
    fs.mkdirSync(YT_DIR, { recursive: true });
  }
}

export function getYouTubeConfig() {
  ensureDir();
  if (!fs.existsSync(CONFIG_FILE)) return { ...DEFAULT_CONFIG };
  try {
    const config = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
    return {
      ...DEFAULT_CONFIG,
      ...config,
      schedulerTimes: Array.isArray(config.schedulerTimes) ? config.schedulerTimes : [],
      lastSchedulerSlot: typeof config.lastSchedulerSlot === 'string' ? config.lastSchedulerSlot : null,
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function saveYouTubeConfig(cfg) {
  ensureDir();
  const current = getYouTubeConfig();
  const next = { ...current, ...cfg };
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(next, null, 2));
  return next;
}

export function listYouTubeQueue() {
  ensureDir();
  if (!fs.existsSync(QUEUE_FILE)) return [];
  try {
    return JSON.parse(fs.readFileSync(QUEUE_FILE, 'utf8'));
  } catch {
    return [];
  }
}

export function recoverYouTubeQueue() {
  const queue = listYouTubeQueue();
  const recovered = [];
  for (const item of queue) {
    if (item.status === 'generating') {
      recovered.push(updateYouTubeQueueItem(item.id, {
        status: 'error',
        error: 'Proses pembuatan video terganggu karena server dimulai ulang. Silakan coba lagi.',
      }));
    } else if (item.status === 'waiting') {
      recovered.push(updateYouTubeQueueItem(item.id, { status: 'queued', error: null }));
    }
  }
  return recovered;
}

function saveQueue(queue) {
  ensureDir();
  fs.writeFileSync(QUEUE_FILE, JSON.stringify(queue, null, 2));
}

function listPresetData() {
  ensureDir();
  if (!fs.existsSync(PRESETS_FILE)) return [];
  try {
    const presets = JSON.parse(fs.readFileSync(PRESETS_FILE, 'utf8'));
    return Array.isArray(presets) ? presets : [];
  } catch {
    return [];
  }
}

function savePresets(presets) {
  ensureDir();
  fs.writeFileSync(PRESETS_FILE, JSON.stringify(presets, null, 2));
}

function normalizeOutputLang(value) {
  const lang = String(value ?? 'id').trim().toLowerCase();
  if (!OUTPUT_LANGS.has(lang)) throw new Error('Output language must be English (en) or Indonesian (id)');
  return lang;
}

function normalizePreset(input) {
  const name = String(input.name || '').trim();
  const templateId = String(input.templateId || '').trim();
  const format = input.format === 'video' ? 'video' : input.format === 'shorts' ? 'shorts' : '';
  const durationS = Number(input.durationS);
  const mode = String(input.mode || input.audio?.mode || 'auto').trim();
  const model = String(input.model || input.audio?.model || 'auto').trim();

  if (!name) throw new Error('Nama preset wajib diisi');
  if (!templateId) throw new Error('Template wajib dipilih');
  if (!format) throw new Error('Format video tidak valid');
  if (!Number.isInteger(durationS) || durationS < 5 || durationS > 180) {
    throw new Error('Durasi harus bilangan bulat antara 5 dan 180 detik');
  }

  return {
    name,
    templateId,
    format,
    durationS,
    outputLang: normalizeOutputLang(input.outputLang),
    mode: ['auto', 'api', 'claude', 'manual'].includes(mode) ? mode : 'auto',
    model: ['auto', 'opus', 'sonnet', 'haiku'].includes(model) ? model : 'auto',
    audio: normalizeAudioPrefs(input.audio),
  };
}

export function listYouTubePresets() {
  return listPresetData();
}

export function createYouTubePreset(input) {
  const preset = {
    id: 'ytp-' + crypto.randomBytes(4).toString('hex'),
    ...normalizePreset(input),
  };
  const presets = listPresetData();
  presets.push(preset);
  savePresets(presets);
  return preset;
}

export function updateYouTubePreset(id, input) {
  const presets = listPresetData();
  const index = presets.findIndex((preset) => preset.id === id);
  if (index === -1) throw new Error('Preset tidak ditemukan: ' + id);
  presets[index] = { id, ...normalizePreset(input) };
  savePresets(presets);
  return presets[index];
}

export function removeYouTubePreset(id) {
  const presets = listPresetData();
  savePresets(presets.filter((preset) => preset.id !== id));
  return true;
}

export function getDueYouTubeScheduleSlot(times, lastSlot, now = new Date()) {
  if (!Array.isArray(times)) return null;
  const date = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-');
  const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  if (!times.includes(time)) return null;
  const slot = `${date}T${time}`;
  return slot === lastSlot ? null : slot;
}

export function createYouTubeQueueItem(input) {
  const queue = listYouTubeQueue();
  const id = 'yt-' + crypto.randomBytes(4).toString('hex');
  const mode = String(input.mode || input.audio?.mode || 'auto').trim();
  const model = String(input.model || input.audio?.model || 'auto').trim();
  const item = {
    id,
    topic: String(input.topic || '').trim(),
    templateId: String(input.templateId || '').trim(),
    format: input.format === 'video' ? 'video' : 'shorts',
    durationS: Number(input.durationS) || 30,
    outputLang: normalizeOutputLang(input.outputLang),
    mode: ['auto', 'api', 'claude', 'manual'].includes(mode) ? mode : 'auto',
    model: ['auto', 'opus', 'sonnet', 'haiku'].includes(model) ? model : 'auto',
    audio: normalizeAudioPrefs(input.audio),
    status: 'queued', // queued | waiting | generating | generated | uploading | uploaded | publishing | published | error | cancelled
    progress: 0,
    progressStage: 'queued',
    renderProgressPct: null,
    jobId: null,
    script: '',
    title: '',
    description: '',
    videoUrl: null,
    youtubeVideoId: null,
    error: null,
    createdAt: new Date().toISOString(),
  };
  queue.push(item);
  saveQueue(queue);
  return item;
}

export function updateYouTubeQueueItem(id, patch) {
  const queue = listYouTubeQueue();
  const idx = queue.findIndex(x => x.id === id);
  if (idx === -1) throw new Error('Item antrean tidak ditemukan: ' + id);
  queue[idx] = { ...queue[idx], ...patch };
  saveQueue(queue);
  return queue[idx];
}

export function removeYouTubeQueueItem(id) {
  let queue = listYouTubeQueue();
  queue = queue.filter(x => x.id !== id);
  saveQueue(queue);
  return true;
}
