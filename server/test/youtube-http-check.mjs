import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const originalHome = process.env.LUMREELS_HOME;
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'lumreels-youtube-http-'));
process.env.LUMREELS_HOME = home;

const originalSetInterval = globalThis.setInterval;
globalThis.setInterval = (...args) => {
  const timer = originalSetInterval(...args);
  timer.unref();
  return timer;
};
const {
  handleYouTubeRoute,
  chooseYouTubeQueueAction,
} = await import('../youtube-http.mjs?youtube-http-check');
const { saveYouTubeConfig } = await import('../youtube.mjs');
const {
  createYouTubeQueueItem,
  updateYouTubeQueueItem,
  listYouTubeQueue,
} = await import('../youtube.mjs');
const { createYouTubeGenerationWorker } = await import('../youtube-queue-worker.mjs');
globalThis.setInterval = originalSetInterval;

test.after(() => {
  if (originalHome === undefined) delete process.env.LUMREELS_HOME;
  else process.env.LUMREELS_HOME = originalHome;
  fs.rmSync(home, { recursive: true, force: true });
});

async function route(method, pathname, body = {}, { redirectUri } = {}) {
  let response;
  const handled = await handleYouTubeRoute(
    { method },
    {},
    pathname,
    new URL(`http://localhost${pathname}`),
    {
      send(_res, status, data) {
        response = { status, data };
        return response;
      },
      readBody: async () => body,
      redirectUri,
    },
  );
  return handled === false ? { handled: false } : response;
}

test('handleYouTubeRoute returns false for unrelated path', async () => {
  assert.deepEqual(await route('GET', '/api/other'), { handled: false });
});

test('YouTube OAuth config and authorization URL use the configured callback URI', async () => {
  const redirectUri = 'http://localhost:4400/api/youtube/callback';
  await route('POST', '/api/youtube/config', {
    clientId: 'oauth-client-id',
    clientSecret: 'oauth-client-secret',
  });

  const config = await route('GET', '/api/youtube/config', {}, { redirectUri });
  const auth = await route('GET', '/api/youtube/auth-url', {}, { redirectUri });

  assert.equal(new URL(auth.data.authUrl).searchParams.get('redirect_uri'), redirectUri);
  assert.equal(config.data.redirectUri, redirectUri);
});

test('YouTube OAuth callback uses the configured URI when exchanging its code', async () => {
  const redirectUri = 'http://localhost:4400/api/youtube/callback';
  await route('POST', '/api/youtube/config', {
    clientId: 'oauth-client-id',
    clientSecret: 'oauth-client-secret',
  });

  const originalFetch = globalThis.fetch;
  let tokenRequestBody;
  globalThis.fetch = async (url, options = {}) => {
    if (url === 'https://oauth2.googleapis.com/token') {
      tokenRequestBody = options.body;
      return {
        ok: false,
        json: async () => ({ error: 'invalid_grant' }),
      };
    }
    throw new Error(`Unexpected OAuth request: ${url}`);
  };

  let callbackResponse;
  try {
    await handleYouTubeRoute(
      { method: 'GET' },
      {},
      '/api/youtube/callback',
      new URL('http://localhost/api/youtube/callback?code=test-code'),
      {
        send(_res, status, data) { callbackResponse = { status, data }; },
        readBody: async () => ({}),
        redirectUri,
      },
    );

    assert.equal(callbackResponse.status, 400);
    assert.equal(new URLSearchParams(tokenRequestBody).get('redirect_uri'), redirectUri);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('preset routes create, update, list, and delete saved presets', async () => {
  const created = await route('POST', '/api/youtube/presets', {
    name: 'Morning Shorts',
    templateId: 'ban-tin-nhanh',
    format: 'shorts',
    durationS: 45,
  });
  assert.equal(created.status, 201);
  assert.equal(created.data.name, 'Morning Shorts');

  const updated = await route('PUT', `/api/youtube/presets/${created.data.id}`, {
    name: 'Evening Video',
    templateId: 'ke-chuyen',
    format: 'video',
    durationS: 90,
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.data.name, 'Evening Video');

  const listed = await route('GET', '/api/youtube/presets');
  assert.deepEqual(listed.data, [updated.data]);

  const removed = await route('DELETE', `/api/youtube/presets/${created.data.id}`);
  assert.equal(removed.status, 200);
  assert.deepEqual((await route('GET', '/api/youtube/presets')).data, []);
});

test('preset route rejects invalid settings', async () => {
  const response = await route('POST', '/api/youtube/presets', {
    name: ' ',
    templateId: '',
    format: 'square',
    durationS: 200,
  });
  assert.equal(response.status, 400);
});

test('YouTube queue accepts only English or Indonesian output languages', async () => {
  const defaultLanguage = await route('POST', '/api/youtube/queue', {
    topic: 'A first topic in any language',
    templateId: '011',
  });
  assert.equal(defaultLanguage.status, 201);
  assert.equal(defaultLanguage.data.outputLang, 'id');

  const created = await route('POST', '/api/youtube/queue', {
    topic: 'Nhiều kênh chưa kiếm được tiền từ YouTube.',
    templateId: '011',
    format: 'shorts',
    durationS: 30,
    outputLang: 'id',
  });
  assert.equal(created.status, 201);
  assert.equal(created.data.outputLang, 'id');

  const invalid = await route('POST', '/api/youtube/queue', {
    topic: 'A video topic',
    templateId: '011',
    outputLang: 'vi',
  });
  assert.equal(invalid.status, 400);
});

test('scheduler route rejects invalid or empty times when enabling automation', async () => {
  assert.equal((await route('POST', '/api/youtube/scheduler', { enabled: true, times: ['25:70'] })).status, 400);
  assert.equal((await route('POST', '/api/youtube/scheduler', { enabled: true, times: [] })).status, 400);
});

test('scheduler route requires a YouTube access token before enabling automation', async () => {
  const savedWhileDisabled = await route('POST', '/api/youtube/scheduler', {
    enabled: false,
    times: ['09:00'],
  });
  assert.deepEqual(savedWhileDisabled.data, { ok: true, enabled: false, times: ['09:00'] });

  const enabledWithoutToken = await route('POST', '/api/youtube/scheduler', {
    enabled: true,
    times: ['09:00'],
  });
  assert.equal(enabledWithoutToken.status, 400);
  assert.match(enabledWithoutToken.data.error, /Hubungkan/);
});

test('scheduler route saves sorted valid times and reports them in config', async () => {
  await route('POST', '/api/youtube/config', {
    clientId: 'oauth-client-id',
    clientSecret: 'never-return-this-secret',
  });
  saveYouTubeConfig({ tokens: { access_token: 'test-access-token' } });
  const saved = await route('POST', '/api/youtube/scheduler', {
    enabled: true,
    times: ['18:30', '09:00', '09:00'],
  });
  assert.deepEqual(saved.data, { ok: true, enabled: true, times: ['09:00', '18:30'] });

  const config = await route('GET', '/api/youtube/config');
  assert.deepEqual(config.data.schedulerTimes, ['09:00', '18:30']);
  assert.equal(Object.hasOwn(config.data, 'clientSecret'), false);
  assert.equal(Object.hasOwn(config.data, 'tokens'), false);
});

test('scheduler selects one queued item only at its slot and uploads generated items independently', () => {
  const config = {
    schedulerEnabled: true,
    schedulerTimes: ['09:30'],
    lastSchedulerSlot: null,
  };
  const queued = { id: 'queued-1', status: 'queued' };
  const generated = { id: 'generated-1', status: 'generated', jobId: 'job-1' };

  assert.equal(chooseYouTubeQueueAction([queued], config, new Date(2026, 11, 19, 9, 29)), null);
  assert.deepEqual(
    chooseYouTubeQueueAction([queued], config, new Date(2026, 11, 19, 9, 30)),
    { type: 'generate', item: queued, slot: '2026-12-19T09:30' },
  );
  assert.deepEqual(
    chooseYouTubeQueueAction([queued, generated], config, new Date(2026, 11, 19, 9, 29)),
    { type: 'upload', item: generated },
  );
});

function waitFor(predicate) {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + 1000;
    const check = () => {
      if (predicate()) return resolve();
      if (Date.now() >= deadline) return reject(new Error('Timed out waiting for queue worker'));
      setTimeout(check, 5);
    };
    check();
  });
}

function makeTestWorker(ids) {
  const items = new Map(ids.map((id) => [id, { id, status: 'queued' }]));
  const starts = [];
  const gates = new Map();
  const progressCallbacks = new Map();
  let running = 0;
  let maxRunning = 0;
  const worker = createYouTubeGenerationWorker({
    listQueue: () => [...items.values()],
    updateItem: (id, patch) => {
      const item = { ...items.get(id), ...patch };
      items.set(id, item);
      return item;
    },
    generateItem: (item, { signal, onProgress }) => {
      starts.push(item.id);
      progressCallbacks.set(item.id, onProgress);
      running++;
      maxRunning = Math.max(maxRunning, running);
      return new Promise((resolve, reject) => {
        let settled = false;
        const finish = (fn, value) => {
          if (settled) return;
          settled = true;
          running--;
          signal.removeEventListener('abort', onAbort);
          fn(value);
        };
        const onAbort = () => finish(reject, signal.reason);
        gates.set(item.id, () => finish(resolve, { videoUrl: `/jobs/${item.id}/out.mp4` }));
        signal.addEventListener('abort', onAbort, { once: true });
        if (signal.aborted) onAbort();
      });
    },
  });
  return { worker, items, starts, gates, progressCallbacks, get maxRunning() { return maxRunning; } };
}

test('YouTube generation worker runs only one item at a time in FIFO order', async () => {
  const state = makeTestWorker(['first', 'second']);
  const { worker, items, starts, gates } = state;
  worker.enqueue('first');
  worker.enqueue('second');

  await waitFor(() => starts.length === 1);
  assert.deepEqual(starts, ['first']);
  assert.equal(items.get('second').status, 'waiting');
  gates.get('first')();
  await waitFor(() => starts.length === 2);
  assert.deepEqual(starts, ['first', 'second']);
  assert.equal(items.get('first').status, 'generated');
  assert.equal(state.maxRunning, 1);
  gates.get('second')();
  await waitFor(() => items.get('second').status === 'generated');
});

test('duplicate item starts are idempotent', async () => {
  const { worker, items, starts, gates } = makeTestWorker(['same']);
  worker.enqueue('same');
  worker.enqueue('same');

  await waitFor(() => starts.length === 1);
  assert.deepEqual(starts, ['same']);
  gates.get('same')();
  await waitFor(() => items.get('same').status === 'generated');
  assert.deepEqual(starts, ['same']);
});

test('cancelling active and waiting items persists cancelled status', async () => {
  const { worker, items, starts } = makeTestWorker(['active', 'waiting']);
  worker.enqueue('active');
  worker.enqueue('waiting');
  await waitFor(() => starts.length === 1);

  assert.equal(worker.cancel('waiting'), true);
  assert.equal(worker.cancel('active'), true);
  await waitFor(() => items.get('active').status === 'cancelled');

  assert.equal(items.get('waiting').status, 'cancelled');
  assert.deepEqual(starts, ['active']);
});

test('YouTube worker persists stage and renderer progress reported by the generator', async () => {
  const state = makeTestWorker(['active']);
  state.worker.enqueue('active');
  await waitFor(() => state.starts.length === 1);

  state.progressCallbacks.get('active')({ stage: 'rendering', percent: 68, renderPercent: 50 });

  assert.equal(state.items.get('active').progress, 68);
  assert.equal(state.items.get('active').progressStage, 'rendering');
  assert.equal(state.items.get('active').renderProgressPct, 50);

  state.worker.cancel('active');
  await waitFor(() => state.items.get('active').status === 'cancelled');
});

test('cancelling the active item releases the worker for the next queued item', async () => {
  const state = makeTestWorker(['active', 'next']);
  const { worker, items, starts, gates } = state;
  worker.enqueue('active');
  worker.enqueue('next');
  await waitFor(() => starts.length === 1);

  assert.equal(worker.cancel('active'), true);
  await waitFor(() => starts.length === 2);

  assert.deepEqual(starts, ['active', 'next']);
  assert.equal(items.get('active').status, 'cancelled');
  assert.equal(items.get('next').status, 'generating');
  assert.equal(state.maxRunning, 1);
  gates.get('next')();
  await waitFor(() => items.get('next').status === 'generated');
});

test('a cancelled active item can be retried before its worker cleanup finishes', async () => {
  const state = makeTestWorker(['same']);
  const { worker, items, starts, gates } = state;
  worker.enqueue('same');
  await waitFor(() => starts.length === 1);
  worker.cancel('same');

  const retry = worker.enqueue('same');

  assert.equal(retry.accepted, true);
  assert.equal(retry.duplicate, false);
  await waitFor(() => starts.length === 2);
  assert.equal(items.get('same').status, 'generating');
  gates.get('same')();
  await waitFor(() => items.get('same').status === 'generated');
});

test('startup recovery marks generating items interrupted and restores waiting items to queued', async () => {
  const generating = createYouTubeQueueItem({ topic: 'Interrupted', templateId: '001' });
  const waiting = createYouTubeQueueItem({ topic: 'Waiting', templateId: '001' });
  updateYouTubeQueueItem(generating.id, { status: 'generating' });
  updateYouTubeQueueItem(waiting.id, { status: 'waiting' });

  await import('../youtube-http.mjs?youtube-recovery-check');

  const queue = listYouTubeQueue();
  const recoveredGenerating = queue.find((item) => item.id === generating.id);
  const recoveredWaiting = queue.find((item) => item.id === waiting.id);
  assert.equal(recoveredGenerating.status, 'error');
  assert.match(recoveredGenerating.error, /dimulai ulang|khởi động lại/i);
  assert.equal(recoveredWaiting.status, 'queued');
});

test('cancel route cancels a waiting queue item', async () => {
  const item = createYouTubeQueueItem({ topic: 'Cancel while waiting', templateId: '001' });
  updateYouTubeQueueItem(item.id, { status: 'waiting' });

  const response = await route('POST', `/api/youtube/queue/${item.id}/cancel`);

  assert.equal(response.status, 200);
  assert.equal(response.data.status, 'cancelled');
  assert.equal(listYouTubeQueue().find((queued) => queued.id === item.id).status, 'cancelled');
});

test('delete route refuses to remove an actively generating queue item', async () => {
  const item = createYouTubeQueueItem({ topic: 'Do not delete active', templateId: '001' });
  updateYouTubeQueueItem(item.id, { status: 'generating' });

  const response = await route('DELETE', `/api/youtube/queue/${item.id}`);

  assert.equal(response.status, 409);
  assert.ok(listYouTubeQueue().some((queued) => queued.id === item.id));
});

test('manual YouTube upload refreshes an expired access token before upload', async () => {
  const jobId = 'youtube-token-refresh-check';
  const jobDir = path.join(home, 'jobs', jobId);
  fs.mkdirSync(jobDir, { recursive: true });
  fs.writeFileSync(path.join(jobDir, 'out.mp4'), Buffer.from('video'));
  saveYouTubeConfig({
    clientId: 'oauth-client-id',
    clientSecret: 'oauth-client-secret',
    tokens: {
      access_token: 'expired-access-token',
      refresh_token: 'test-refresh-token',
      expiry_date: Date.now() - 1000,
    },
  });
  const item = createYouTubeQueueItem({ topic: 'Test video', templateId: '001' });
  updateYouTubeQueueItem(item.id, { status: 'generated', jobId });

  const originalFetch = globalThis.fetch;
  const calls = [];
  let resolveUpload;
  const uploadFinished = new Promise((resolve) => { resolveUpload = resolve; });
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url, options });
    if (url === 'https://oauth2.googleapis.com/token') {
      return {
        ok: true,
        json: async () => ({ access_token: 'fresh-access-token', expires_in: 3600 }),
      };
    }
    if (url.startsWith('https://www.googleapis.com/upload/youtube/v3/videos')) {
      return {
        ok: true,
        headers: { get: () => 'https://upload.example/session' },
      };
    }
    if (url === 'https://upload.example/session') {
      resolveUpload();
      return { ok: true, json: async () => ({ id: 'youtube-video-id' }) };
    }
    throw new Error(`Unexpected YouTube request: ${url}`);
  };

  try {
    const response = await route('POST', `/api/youtube/queue/${item.id}/upload`);
    assert.equal(response.status, 202);
    await uploadFinished;
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert.equal(calls[0].url, 'https://oauth2.googleapis.com/token');
    assert.equal(new URLSearchParams(calls[0].options.body).get('refresh_token'), 'test-refresh-token');
    assert.equal(calls[1].options.headers.Authorization, 'Bearer fresh-access-token');
    assert.equal(listYouTubeQueue().find((queued) => queued.id === item.id).status, 'uploaded');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('importing the YouTube route module alone does not keep Node alive', () => {
  const moduleUrl = new URL('../youtube-http.mjs', import.meta.url).href;
  const child = spawnSync(
    process.execPath,
    ['--input-type=module', '-e', `import(${JSON.stringify(moduleUrl)})`],
    { env: process.env, encoding: 'utf8', timeout: 1500 },
  );
  assert.equal(child.status, 0, child.stderr || child.error?.message);
});
