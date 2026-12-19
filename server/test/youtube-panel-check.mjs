import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../public/youtube-panel.js', import.meta.url), 'utf8');
const markup = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const i18nSource = fs.readFileSync(new URL('../public/i18n.js', import.meta.url), 'utf8');

function loadI18n(lang) {
  const document = {
    documentElement: {},
    querySelectorAll: () => [],
    addEventListener() { },
  };
  const window = { dispatchEvent() { } };
  const context = {
    document,
    window,
    localStorage: { getItem: () => lang, setItem() { } },
    navigator: { language: lang },
    CustomEvent: class { },
  };
  vm.runInNewContext(i18nSource, context);
  return window.I18N;
}

class FakeElement {
  constructor() {
    this.listeners = {};
    this.children = [];
    this.value = '';
    this.checked = false;
    this.hidden = false;
    this.disabled = false;
    this.dataset = {};
    this.attributes = {};
    this.textContent = '';
    this.innerHTML = '';
    this.className = '';
    const classes = new Set();
    this.classList = {
      add: (name) => classes.add(name),
      remove: (name) => classes.delete(name),
      toggle: (name, force) => {
        const shouldAdd = force === undefined ? !classes.has(name) : Boolean(force);
        if (shouldAdd) classes.add(name);
        else classes.delete(name);
        return shouldAdd;
      },
      contains: (name) => classes.has(name),
    };
  }

  addEventListener(type, listener) {
    this.listeners[type] = listener;
  }

  async dispatch(type, event = {}) {
    return this.listeners[type]?.({ target: this, ...event });
  }

  append(...children) {
    this.children.push(...children);
  }

  replaceChildren(...children) {
    this.children = children;
  }

  setAttribute(name, value) {
    this.attributes[name] = value;
    this[name] = value;
  }

  getAttribute(name) {
    return this.attributes[name] ?? null;
  }

  closest(selector) {
    if (selector === '[data-remove-schedule-time]' && this.dataset.removeScheduleTime) return this;
    return null;
  }
}

async function bootPanel({
  initialSelected = false,
  clickTab = true,
  lang = 'id',
  queue = [],
  redirectUri = 'http://localhost:3000/api/youtube/callback',
  connected = false,
  channelTitle = '',
  templates = [
    { id: 'ban-tin-nhanh', name: 'Tin nhanh', name_en: 'Quick News', category: 'faceless', genre_en: 'News' },
    { id: 'custom-template', name: 'Mẫu của tôi', category: 'Custom category' },
  ],
} = {}) {
  const selectors = [
    '[data-tab="youtube"]',
    '#ytSchedulerToggle',
    '#ytSaveClient',
    '#ytConnect',
    '#ytReconnect',
    '#ytAddQueue',
    '#ytSavedPresetSelect',
    '#ytPresetName',
    '#ytSavePreset',
    '#ytDeletePreset',
    '#ytScheduleTime',
    '#ytAddScheduleTime',
    '#ytScheduleTimesList',
    '#ytAuthFeedback',
    '#ytRedirectUri',
    '#ytSchedulerFeedback',
    '#ytPresetFeedback',
    '#ytStatusCard',
    '#ytToggleAccount',
    '#ytSchedulerStatus',
    '#ytQueuePagination',
    '#ytSetupBox',
    '#ytConnectedBox',
    '#ytChannelName',
    '#ytClientId',
    '#ytClientSecret',
    '#ytTemplateSelect',
    '#ytFormat',
    '#ytOutputLang',
    '#ytDuration',
    '#ytTopic',
    '#ytQueueList',
    '#ytVoice',
    '#ytMusic',
    '#ytSfx',
    '#ytVoicePreview',
    '#ytMusicPreview',
  ];
  const elements = new Map(selectors.map((selector) => [selector, new FakeElement()]));
  const documentEvents = {};
  const calls = [];
  const alerts = [];
  const confirmMessages = [];
  const state = {
    config: {
      hasClient: false,
      clientId: '',
      connected,
      channelTitle,
      schedulerEnabled: false,
      schedulerTimes: ['09:00'],
      redirectUri,
    },
    presets: [{
      id: 'ytp-1',
      name: 'Morning Shorts',
      templateId: 'ban-tin-nhanh',
      format: 'shorts',
      durationS: 45,
      outputLang: 'id',
    }],
    queue,
    templates,
    generateError: 'server failure',
    serverErrorTranslations: { 'server failure': 'Translated server error' },
  };

  const document = {
    querySelector: (selector) => elements.get(selector) || null,
    createElement: () => new FakeElement(),
    addEventListener: (type, listener) => { documentEvents[type] = listener; },
  };
  if (initialSelected) elements.get('[data-tab="youtube"]').setAttribute('aria-selected', 'true');
  const fetch = async (url, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : null;
    calls.push({ url, method: options.method || 'GET', body });
    if (url === '/api/youtube/config') return { ok: true, json: async () => state.config };
    if (url === '/api/youtube/queue') return { ok: true, json: async () => state.queue };
    if (url.startsWith('/api/youtube/queue/') && options.method === 'DELETE') {
      state.queue = state.queue.filter((item) => item.id !== url.split('/').at(-1));
      return { ok: true, json: async () => ({ ok: true }) };
    }
    if (url === '/api/templates') {
      return { ok: true, json: async () => state.templates };
    }
    if (url.endsWith('/cancel')) {
      const id = url.split('/').at(-2);
      state.queue = state.queue.map((item) => item.id === id ? { ...item, status: 'cancelled' } : item);
      return { ok: true, json: async () => state.queue.find((item) => item.id === id) };
    }
    if (url.endsWith('/generate')) {
      return { ok: false, json: async () => ({ error: state.generateError }) };
    }
    if (url === '/api/youtube/presets' && !options.method) {
      return { ok: true, json: async () => state.presets };
    }
    if (url === '/api/youtube/scheduler') {
      state.config = { ...state.config, schedulerEnabled: body.enabled, schedulerTimes: body.times };
      return { ok: true, json: async () => ({ ok: true, enabled: body.enabled, times: body.times }) };
    }
    if (url === '/api/youtube/presets' && options.method === 'POST') {
      const preset = { id: 'ytp-2', ...body };
      state.presets.push(preset);
      return { ok: true, json: async () => preset };
    }
    if (url.startsWith('/api/youtube/presets/') && options.method === 'PUT') {
      const preset = { id: url.split('/').at(-1), ...body };
      state.presets = state.presets.map((current) => current.id === preset.id ? preset : current);
      return { ok: true, json: async () => preset };
    }
    if (url.startsWith('/api/youtube/presets/') && options.method === 'DELETE') {
      state.presets = state.presets.filter((preset) => preset.id !== url.split('/').at(-1));
      return { ok: true, json: async () => ({ ok: true }) };
    }
    return { ok: false, json: async () => ({ error: 'Unexpected request' }) };
  };
  const windowEvents = {};
  const dictionaries = { en: loadI18n('en'), id: loadI18n('id') };
  let currentLang = lang;
  const window = {
    I18N: {
      get lang() { return currentLang; },
      t(key, vars) { return dictionaries[currentLang].t(key, vars); },
      srv(message) { return state.serverErrorTranslations[message] ?? message; },
    },
    location: { search: '', href: '' },
    history: { replaceState() { } },
    addEventListener: (type, listener) => { windowEvents[type] = listener; },
    dispatchEvent: (event) => windowEvents[event.type]?.(event),
  };
  const context = {
    document,
    window,
    fetch,
    console,
    URLSearchParams,
    setInterval: () => 1,
    setTimeout,
    alert: (message) => alerts.push(message),
    confirm: (message) => { confirmMessages.push(message); return true; },
  };

  vm.runInNewContext(source, context);
  await documentEvents.DOMContentLoaded();
  if (clickTab) {
    await elements.get('[data-tab="youtube"]').dispatch('click');
    window.dispatchEvent({ type: 'lumreels:tab', detail: { tab: 'youtube' } });
  } else if (!initialSelected) {
    window.dispatchEvent({ type: 'lumreels:tab', detail: { tab: 'youtube' } });
  }
  await new Promise((resolve) => setTimeout(resolve, 0));
  const setLanguage = (next) => {
    currentLang = next;
    window.dispatchEvent({ type: 'lumreels:lang', detail: { lang: next } });
  };
  return { elements, calls, state, window, alerts, confirmMessages, setLanguage };
}

function queueClickTarget(selector, data, disabled = false) {
  const button = { dataset: data, disabled };
  return { closest: (candidate) => candidate === selector ? button : null };
}

async function clickQueueAction(elements, action, id, disabled = false) {
  const target = queueClickTarget('[data-yt-action]', { ytAction: action, ytId: id }, disabled);
  return elements.get('#ytQueueList').dispatch('click', { target });
}

async function clickQueuePage(elements, direction, disabled = false) {
  const target = queueClickTarget('[data-yt-page]', { ytPage: direction }, disabled);
  return elements.get('#ytQueuePagination').dispatch('click', { target });
}

test('selecting a saved preset applies its settings and saving updates that preset', async () => {
  const { elements, calls } = await bootPanel();
  const selector = elements.get('#ytSavedPresetSelect');
  selector.value = 'ytp-1';
  await selector.dispatch('change');

  assert.equal(elements.get('#ytTemplateSelect').value, 'ban-tin-nhanh');
  assert.equal(elements.get('#ytFormat').value, 'shorts');
  assert.equal(elements.get('#ytOutputLang').value, 'id');
  assert.equal(elements.get('#ytDuration').value, '45');
  assert.equal(elements.get('#ytPresetName').value, 'Morning Shorts');

  elements.get('#ytFormat').value = 'video';
  elements.get('#ytOutputLang').value = 'en';
  elements.get('#ytDuration').value = '90';
  elements.get('#ytVoice').value = 'auto';
  elements.get('#ytMusic').value = 'auto';
  elements.get('#ytSfx').checked = true;
  await elements.get('#ytSavePreset').dispatch('click');

  const update = calls.find((call) => call.url === '/api/youtube/presets/ytp-1' && call.method === 'PUT');
  assert.deepEqual(update.body, {
    name: 'Morning Shorts',
    templateId: 'ban-tin-nhanh',
    format: 'video',
    durationS: 90,
    outputLang: 'en',
    audio: { music: 'auto', voice: 'auto', sfx: true, mode: 'auto', model: 'auto' },
  });
});

test('adding a Bahasa Indonesia topic sends the selected output language to the YouTube queue', async () => {
  const { elements, calls } = await bootPanel();
  elements.get('#ytTopic').value = 'Nhiều kênh chưa kiếm được tiền từ YouTube.';
  elements.get('#ytTemplateSelect').value = 'ban-tin-nhanh';
  elements.get('#ytOutputLang').value = 'id';
  elements.get('#ytVoice').value = 'auto';
  elements.get('#ytMusic').value = 'auto';
  elements.get('#ytSfx').checked = true;

  await elements.get('#ytAddQueue').dispatch('click');

  const add = calls.find((call) => call.url === '/api/youtube/queue' && call.method === 'POST');
  assert.deepEqual(add.body, {
    topic: 'Nhiều kênh chưa kiếm được tiền từ YouTube.',
    templateId: 'ban-tin-nhanh',
    format: '',
    durationS: 30,
    outputLang: 'id',
    audio: { music: 'auto', voice: 'auto', sfx: true, mode: 'auto', model: 'auto' },
  });
});

test('adding a schedule time persists it and the current auto-schedule state', async () => {
  const { elements, calls } = await bootPanel();
  elements.get('#ytScheduleTime').value = '18:30';
  await elements.get('#ytAddScheduleTime').dispatch('click');

  const update = calls.find((call) => call.url === '/api/youtube/scheduler' && call.method === 'POST');
  assert.deepEqual(update.body, { enabled: false, times: ['09:00', '18:30'] });
});

test('restoring the YouTube tab loads saved presets and schedule times', async () => {
  const { elements } = await bootPanel({ initialSelected: true, clickTab: false });

  assert.deepEqual(elements.get('#ytSavedPresetSelect').children.map((option) => option.textContent), [
    'Pilih preset tersimpan',
    'Morning Shorts',
  ]);
  assert.equal(elements.get('#ytScheduleTimesList').children[0].children[0].textContent, '09:00');
});

test('YouTube settings display the callback URI returned by config', async () => {
  const redirectUri = 'http://localhost:4400/api/youtube/callback';
  const { elements } = await bootPanel({ redirectUri });

  assert.equal(elements.get('#ytRedirectUri').textContent, redirectUri);
  assert.match(markup, /<code id="ytRedirectUri"><\/code>/);
});

test('YouTube connect and reconnect controls use distinct DOM ids', () => {
  const ids = [...markup.matchAll(/\bid="(ytConnect|ytReconnect)"/g)].map((match) => match[1]).sort();
  assert.deepEqual(ids, ['ytConnect', 'ytReconnect']);
});

test('YouTube Manager navigation and static copy use existing i18n keys', () => {
  const tabButton = markup.match(/<button\b[^>]*\bdata-tab="youtube"[^>]*>[\s\S]*?<\/button>/)?.[0];
  const section = markup.match(/<section\b[^>]*\bid="youtubeTab"[^>]*>[\s\S]*?<\/section>/)?.[0];
  assert.ok(tabButton, 'YouTube Manager tab button exists');
  assert.ok(section, 'YouTube Manager section exists');
  const localizationScope = `${tabButton}\n${section}`;

  for (const [, tag, attributes, text] of localizationScope.matchAll(/<([a-z][\w-]*)\b([^>]*)>([^<>]+)<\/\1>/gi)) {
    if (tag.toLowerCase() === 'code' || !text.trim()) continue;
    assert.match(attributes, /\bdata-i18n="/, `static text in <${tag}> needs a data-i18n key`);
  }

  for (const [, tag, attributes] of localizationScope.matchAll(/<([a-z][\w-]*)\b([^>]*)>/gi)) {
    if (/\bplaceholder="/.test(attributes)) {
      assert.match(attributes, /\bdata-i18n-placeholder="/, `<${tag}> placeholder needs an i18n key`);
    }
    if (/\baria-label="/.test(attributes)) {
      assert.match(attributes, /\bdata-i18n-aria="/, `<${tag}> aria-label needs an i18n key`);
    }
    if (/\btitle="/.test(attributes)) {
      assert.match(attributes, /\bdata-i18n-title="/, `<${tag}> title needs an i18n key`);
    }
  }

  const keys = [...localizationScope.matchAll(/\bdata-i18n(?:-(?:placeholder|aria|title))?="([^"]+)"/g)]
    .map((match) => match[1]);
  const english = loadI18n('en');
  const indonesian = loadI18n('id');
  for (const key of keys) {
    assert.notEqual(english.t(key), key, `${key} needs an English translation`);
    assert.notEqual(indonesian.t(key), key, `${key} needs an Indonesian translation`);
    assert.notEqual(english.t(key), indonesian.t(key), `${key} must have locale-specific copy`);
  }
});

test('YouTube Manager dynamic copy has translations in both supported locales', () => {
  const keys = new Set([...source.matchAll(/\bt\('([^']+)'/g)].map((match) => match[1]));
  const english = loadI18n('en');
  const indonesian = loadI18n('id');
  for (const key of keys) {
    assert.notEqual(english.t(key), key, `${key} needs an English translation`);
    assert.notEqual(indonesian.t(key), key, `${key} needs an Indonesian translation`);
  }
});

test('English YouTube templates and queue cards use localized names and status actions', async () => {
  const queue = [
    { id: 'q1', topic: 'Topic one', templateId: 'ban-tin-nhanh', format: 'shorts', durationS: 45, status: 'queued' },
    { id: 'q2', topic: 'Topic two', templateId: 'custom-template', format: 'video', durationS: 90, status: 'generating' },
    { id: 'q3', topic: 'Topic three', templateId: 'ban-tin-nhanh', format: 'video', durationS: 90, status: 'generated', title: 'Video title', videoUrl: '/video.mp4' },
    { id: 'q4', topic: 'Topic four', templateId: 'ban-tin-nhanh', format: 'shorts', durationS: 45, status: 'uploading' },
    { id: 'q5', topic: 'Topic five', templateId: 'ban-tin-nhanh', format: 'shorts', durationS: 45, status: 'uploaded', youtubeVideoId: 'abc123' },
    { id: 'q6', topic: 'Topic six', templateId: 'ban-tin-nhanh', format: 'shorts', durationS: 45, status: 'published', youtubeVideoId: 'def456' },
    { id: 'q7', topic: 'Topic seven', templateId: 'ban-tin-nhanh', format: 'shorts', durationS: 45, status: 'error', error: 'render failed' },
    { id: 'q8', topic: 'Topic eight', templateId: 'ban-tin-nhanh', format: 'shorts', durationS: 45, status: 'error' },
  ];
  const { elements } = await bootPanel({ lang: 'en', queue });
  const templateOptions = elements.get('#ytTemplateSelect').innerHTML;
  const queueMarkup = elements.get('#ytQueueList').innerHTML;

  assert.match(templateOptions, /Quick News \(Faceless\)/);
  assert.match(templateOptions, /Mẫu của tôi \(Custom category\)/);
  assert.doesNotMatch(templateOptions, /Tin nhanh/);
  assert.match(queueMarkup, /Quick News/);
  assert.match(queueMarkup, /Generate Video/);
  assert.match(queueMarkup, /Generating AI scenes and rendering/);
  assert.match(queueMarkup, /View Video/);
  assert.match(queueMarkup, /Upload to YouTube/);
  assert.match(queueMarkup, /Uploading to YouTube \(resumable\)/);
  assert.match(queueMarkup, /Uploaded to YouTube \(Private\)/);
  assert.match(queueMarkup, /Publish Publicly/);
  assert.match(queueMarkup, /Published \(Public\)/);
  assert.match(queueMarkup, /Failed: render failed/);
  assert.doesNotMatch(queueMarkup, /Failed: undefined/);
  assert.match(queueMarkup, /Retry/);
  assert.match(queueMarkup, /Delete/);
});

test('waiting and generating queue rows expose localized cancel actions', async () => {
  const { elements, setLanguage } = await bootPanel({
    lang: 'en',
    queue: [
      { id: 'q-waiting', topic: 'Waiting topic', templateId: 'ban-tin-nhanh', format: 'shorts', durationS: 45, status: 'waiting' },
      { id: 'q-generating', topic: 'Active topic', templateId: 'ban-tin-nhanh', format: 'shorts', durationS: 45, status: 'generating' },
      { id: 'q-cancelled', topic: 'Cancelled topic', templateId: 'ban-tin-nhanh', format: 'shorts', durationS: 45, status: 'cancelled' },
    ],
  });

  assert.match(elements.get('#ytQueueList').innerHTML, /Waiting/);
  assert.match(elements.get('#ytQueueList').innerHTML, /Generating AI scenes and rendering/);
  assert.equal((elements.get('#ytQueueList').innerHTML.match(/data-yt-action="cancel"/g) || []).length, 2);
  assert.match(elements.get('#ytQueueList').innerHTML, /Cancelled/);
  assert.match(elements.get('#ytQueueList').innerHTML, /Retry/);

  setLanguage('id');

  assert.match(elements.get('#ytQueueList').innerHTML, /Menunggu/);
  assert.match(elements.get('#ytQueueList').innerHTML, /Batalkan/);
});

test('YouTube queue paginates ten items in order and keeps the selected page valid after deletion', async () => {
  const queue = Array.from({ length: 12 }, (_, index) => ({
    id: `q${index + 1}`,
    topic: `Topic ${index + 1}`,
    templateId: 'ban-tin-nhanh',
    format: 'shorts',
    durationS: 45,
    status: 'queued',
  }));
  const { elements } = await bootPanel({ lang: 'en', queue });
  const firstPage = elements.get('#ytQueueList').innerHTML;

  assert.match(firstPage, /Topic 1/);
  assert.match(firstPage, /Topic 10/);
  assert.doesNotMatch(firstPage, /Topic 11/);
  assert.match(elements.get('#ytQueuePagination').innerHTML, /1 of 2/);

  await clickQueuePage(elements, 'next');
  const secondPage = elements.get('#ytQueueList').innerHTML;
  assert.match(secondPage, /Topic 11/);
  assert.match(secondPage, /Topic 12/);
  assert.doesNotMatch(secondPage, /Topic 1</);
  assert.match(elements.get('#ytQueuePagination').innerHTML, /2 of 2/);

  await clickQueueAction(elements, 'delete', 'q12');
  await clickQueueAction(elements, 'delete', 'q11');

  assert.match(elements.get('#ytQueuePagination').innerHTML, /1 of 1/);
  assert.match(elements.get('#ytQueueList').innerHTML, /Topic 10/);
  assert.doesNotMatch(elements.get('#ytQueueList').innerHTML, /Topic 11/);
});

test('queue actions use CSP-safe delegated buttons and active items explain cancel-before-delete', async () => {
  const { elements, calls, confirmMessages } = await bootPanel({
    lang: 'en',
    queue: [
      { id: 'q-queued', topic: 'Queued', templateId: 'ban-tin-nhanh', format: 'shorts', durationS: 45, status: 'queued' },
      { id: 'q-active', topic: 'Active', templateId: 'ban-tin-nhanh', format: 'shorts', durationS: 45, status: 'generating' },
      { id: 'q-done', topic: 'Done', templateId: 'ban-tin-nhanh', format: 'shorts', durationS: 45, status: 'generated', videoUrl: '/video.mp4' },
      { id: 'q-uploaded', topic: 'Uploaded', templateId: 'ban-tin-nhanh', format: 'shorts', durationS: 45, status: 'uploaded', youtubeVideoId: 'video-id' },
      { id: 'q-failed', topic: 'Failed', templateId: 'ban-tin-nhanh', format: 'shorts', durationS: 45, status: 'error' },
      { id: 'q-cancelled', topic: 'Cancelled', templateId: 'ban-tin-nhanh', format: 'shorts', durationS: 45, status: 'cancelled' },
    ],
  });
  const queueMarkup = elements.get('#ytQueueList').innerHTML;

  assert.doesNotMatch(queueMarkup, /\bonclick=/);
  assert.match(queueMarkup, /data-yt-action="generate"/);
  assert.match(queueMarkup, /data-yt-action="cancel"/);
  assert.match(queueMarkup, /data-yt-action="upload"/);
  assert.match(queueMarkup, /data-yt-action="publish"/);
  assert.match(queueMarkup, /data-yt-action="delete"/);
  assert.match(queueMarkup, /Cancel this item before deleting it/);
  assert.match(queueMarkup, /data-yt-action="delete"[^>]*disabled/);

  await clickQueueAction(elements, 'delete', 'q-active', true);
  await clickQueueAction(elements, 'cancel', 'q-active');
  assert.ok(calls.some((call) => call.url === '/api/youtube/queue/q-active/cancel' && call.method === 'POST'));
  assert.ok(!calls.some((call) => call.url === '/api/youtube/queue/q-active' && call.method === 'DELETE'));

  await clickQueueAction(elements, 'delete', 'q-done');

  assert.ok(confirmMessages.includes('Remove this item from the queue?'));
  assert.ok(calls.some((call) => call.url === '/api/youtube/queue/q-done' && call.method === 'DELETE'));
});

test('generating queue rows show estimated overall and measured rendering progress in both locales', async () => {
  const { elements, setLanguage } = await bootPanel({
    lang: 'en',
    queue: [{
      id: 'q-progress',
      topic: 'Progress topic',
      templateId: 'ban-tin-nhanh',
      format: 'shorts',
      durationS: 45,
      status: 'generating',
      progress: 73,
      progressStage: 'rendering',
      renderProgressPct: 60,
    }],
  });
  let queueMarkup = elements.get('#ytQueueList').innerHTML;

  assert.match(queueMarkup, /value="73"/);
  assert.match(queueMarkup, /Estimated overall progress: 73%/);
  assert.match(queueMarkup, /Rendering: 60%/);
  assert.match(queueMarkup, /Rendering the video/);

  setLanguage('id');
  queueMarkup = elements.get('#ytQueueList').innerHTML;
  assert.match(queueMarkup, /Estimasi progres keseluruhan: 73%/);
  assert.match(queueMarkup, /Merender: 60%/);
});

test('cancelling a queue item calls the cancel API and reloads the queue', async () => {
  const { calls, state, window } = await bootPanel({
    queue: [{
      id: 'q-active',
      topic: 'Active topic',
      templateId: 'ban-tin-nhanh',
      format: 'shorts',
      durationS: 45,
      status: 'generating',
    }],
  });
  const initialQueueReads = calls.filter((call) => call.url === '/api/youtube/queue').length;

  await window.ytCancel('q-active');

  assert.ok(calls.some((call) => call.url === '/api/youtube/queue/q-active/cancel' && call.method === 'POST'));
  assert.equal(state.queue[0].status, 'cancelled');
  assert.ok(calls.filter((call) => call.url === '/api/youtube/queue').length > initialQueueReads);
});

test('switching to English rerenders templates and queue actions without changing the selection', async () => {
  const { elements, setLanguage } = await bootPanel({
    queue: [{
      id: 'q1',
      topic: 'Topic',
      templateId: 'ban-tin-nhanh',
      format: 'shorts',
      durationS: 45,
      status: 'queued',
    }],
  });
  const selector = elements.get('#ytTemplateSelect');
  selector.value = 'ban-tin-nhanh';
  assert.match(selector.innerHTML, /Quick News \(Tanpa wajah\)/);
  assert.match(elements.get('#ytQueueList').innerHTML, /Buat Video/);
  assert.equal(elements.get('#ytSchedulerStatus').textContent, 'Hubungkan channel');

  setLanguage('en');

  assert.match(selector.innerHTML, /Quick News \(Faceless\)/);
  assert.equal(selector.value, 'ban-tin-nhanh');
  assert.match(elements.get('#ytQueueList').innerHTML, /Generate Video/);
  assert.equal(elements.get('#ytSchedulerStatus').textContent, 'Connect a channel');
});

test('server errors use the i18n translator and preserve untranslated messages', async () => {
  const { state, window, alerts } = await bootPanel({ lang: 'en' });
  await window.ytGenerate('q1');
  assert.deepEqual(alerts, ['Translated server error']);

  state.generateError = 'untranslated server error';
  await window.ytGenerate('q1');
  assert.deepEqual(alerts, ['Translated server error', 'untranslated server error']);
});

test('connected YouTube status card starts minimized and expands only when changing account', async () => {
  const { elements } = await bootPanel({
    lang: 'id',
    connected: true,
    channelTitle: 'Channel Uji',
  });
  const card = elements.get('#ytStatusCard');
  const setupBox = elements.get('#ytSetupBox');
  const connectedBox = elements.get('#ytConnectedBox');
  const reconnectBtn = elements.get('#ytReconnect');
  const toggleBtn = elements.get('#ytToggleAccount');

  assert.equal(card.classList.contains('is-compact'), true);
  assert.equal(setupBox.hidden, true);
  assert.equal(connectedBox.hidden, false);
  assert.equal(elements.get('#ytChannelName').textContent, 'Channel Uji');
  assert.equal(toggleBtn.getAttribute('aria-expanded'), 'false');
  assert.equal(toggleBtn.textContent, 'Ganti Akun');

  await toggleBtn.dispatch('click');
  assert.equal(card.classList.contains('is-compact'), false);
  assert.equal(setupBox.hidden, false);
  assert.equal(connectedBox.hidden, false);
  assert.equal(reconnectBtn.hidden, false);
  assert.equal(toggleBtn.getAttribute('aria-expanded'), 'true');
  assert.equal(toggleBtn.textContent, 'Sembunyikan');

  await toggleBtn.dispatch('click');
  assert.equal(card.classList.contains('is-compact'), true);
  assert.equal(setupBox.hidden, true);
  assert.equal(toggleBtn.getAttribute('aria-expanded'), 'false');
  assert.equal(toggleBtn.textContent, 'Ganti Akun');

  const disconnected = await bootPanel({ lang: 'id', connected: false });
  assert.equal(disconnected.elements.get('#ytStatusCard').classList.contains('is-compact'), false);
  assert.equal(disconnected.elements.get('#ytSetupBox').hidden, false);
  assert.equal(disconnected.elements.get('#ytConnectedBox').hidden, true);
  assert.equal(disconnected.elements.get('#ytReconnect').hidden, true);
});
