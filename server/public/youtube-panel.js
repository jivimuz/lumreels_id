const $ = (selector, root = document) => root.querySelector(selector);
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}[char]));
const t = (key, vars) => typeof window.I18N?.t === 'function' ? window.I18N.t(key, vars) : key;
const YT_QUEUE_PAGE_SIZE = 10;
const YOUTUBE_LAST_FORM_KEY = 'lumreels.youtube.lastForm';

function saveYouTubeFormState() {
  try {
    const state = {
      templateId: $('#ytTemplateSelect')?.value || '',
      format: $('#ytFormat')?.value || 'shorts',
      outputLang: $('#ytOutputLang')?.value || 'id',
      duration: $('#ytDuration')?.value || '30',
      audio: getYouTubeAudioSelection(),
      mode: $('#ytMode')?.value || 'auto',
      model: $('#ytModel')?.value || 'auto',
      presetId: $('#ytSavedPresetSelect')?.value || '',
    };
    localStorage.setItem(YOUTUBE_LAST_FORM_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

function restoreYouTubeFormState() {
  try {
    const raw = localStorage.getItem(YOUTUBE_LAST_FORM_KEY);
    if (!raw) return false;
    const state = JSON.parse(raw);
    if (state.templateId && $('#ytTemplateSelect')?.querySelector(`option[value="${state.templateId}"]`)) {
      $('#ytTemplateSelect').value = state.templateId;
    }
    if (state.format) $('#ytFormat').value = state.format;
    if (state.outputLang) $('#ytOutputLang').value = state.outputLang;
    if (state.duration) $('#ytDuration').value = state.duration;
    if (state.audio) applyYouTubeAudioSelection(state.audio);
    if (state.mode && $('#ytMode')) $('#ytMode').value = state.mode;
    if (state.model && $('#ytModel')) $('#ytModel').value = state.model;
    if (state.presetId && $('#ytSavedPresetSelect')?.querySelector(`option[value="${state.presetId}"]`)) {
      $('#ytSavedPresetSelect').value = state.presetId;
      const deleteBtn = $('#ytDeletePreset');
      if (deleteBtn) deleteBtn.disabled = false;
    }
    return true;
  } catch {
    return false;
  }
}
const YT_PROGRESS_STAGES = {
  rewriting: 'yt.queue.stage.rewriting',
  scenes: 'yt.queue.stage.scenes',
  preview: 'yt.queue.stage.preview',
  rendering: 'yt.queue.stage.rendering',
  finalizing: 'yt.queue.stage.finalizing',
};

function serverText(message) {
  const original = String(message ?? '');
  const translate = window.I18N?.srv;
  if (typeof translate !== 'function') return original;
  const translated = translate(original);
  return translated == null ? original : String(translated);
}

let ytConfig = { hasClient: false, clientId: '', connected: false, channelTitle: '', schedulerEnabled: false };
let ytAccountExpanded = false;
let ytQueue = [];
let ytQueuePage = 1;
let ytTemplates = [];
let ytPresets = [];
let ytAudioOptions = null;
let ytAudioPlayer = null;
let ytAudioPlayingBtn = null;
let ytPollTimer = null;

function getYouTubeAudioSelection() {
  return {
    music: $('#ytMusic')?.value || 'auto',
    voice: $('#ytVoice')?.value || 'auto',
    sfx: $('#ytSfx') ? Boolean($('#ytSfx').checked) : true,
    mode: $('#ytMode')?.value || 'auto',
    model: $('#ytModel')?.value || 'auto',
  };
}

function applyYouTubeAudioSelection(audio) {
  const next = audio && typeof audio === 'object' ? audio : {};
  const musicEl = $('#ytMusic');
  const voiceEl = $('#ytVoice');
  const sfxEl = $('#ytSfx');
  const modeEl = $('#ytMode');
  const modelEl = $('#ytModel');
  if (musicEl) musicEl.value = next.music || 'auto';
  if (voiceEl) voiceEl.value = next.voice || 'auto';
  if (sfxEl) sfxEl.checked = next.sfx !== false;
  if (modeEl) modeEl.value = next.mode || 'auto';
  if (modelEl) modelEl.value = next.model || 'auto';
}

function getYouTubeMusicLabel(id) {
  const value = id || 'auto';
  if (value === 'auto') return t('yt.queue.audioAuto');
  if (value === 'none') return t('yt.queue.audioNone');
  const entry = ytAudioOptions?.music?.find((item) => item.id === value);
  return entry ? entry.id : value;
}

function getYouTubeVoiceLabel(id) {
  const value = id || 'auto';
  if (value === 'auto') return t('yt.queue.audioAuto');
  if (value === 'none') return t('yt.queue.audioNone');
  const entry = ytAudioOptions?.voices?.find((item) => item.id === value);
  return entry ? serverText(entry.name) : value;
}

async function loadYouTubeAudioOptions() {
  try {
    const res = await fetch('/api/audio/options');
    if (!res.ok) return;
    ytAudioOptions = await res.json();
  } catch {
    // Keep fallback auto/none options when audio options are unavailable.
  }
  renderYouTubeAudioOptions();
}

function renderYouTubeAudioOptions() {
  const musicEl = $('#ytMusic');
  const voiceEl = $('#ytVoice');
  if (!musicEl && !voiceEl) return;

  const selectedMusic = musicEl?.value || 'auto';
  const selectedVoice = voiceEl?.value || 'auto';

  if (musicEl) {
    const musicList = ytAudioOptions?.music || [
      { id: 'auto', name: t('yt.queue.audioAuto') },
      { id: 'none', name: t('yt.queue.audioNone') },
    ];
    musicEl.innerHTML = musicList.map((item) => {
      const label = item.id === 'auto' || item.id === 'none'
        ? (item.id === 'auto' ? t('yt.queue.audioAuto') : t('yt.queue.audioNone'))
        : (item.desc ? `${item.id} — ${serverText(item.desc)}` : item.id);
      return `<option value="${esc(item.id)}">${esc(label)}</option>`;
    }).join('');
    musicEl.value = musicList.some((item) => item.id === selectedMusic) ? selectedMusic : 'auto';
  }

  if (voiceEl) {
    const allVoices = ytAudioOptions?.voices || [
      { id: 'auto', name: t('yt.queue.audioAuto') },
      { id: 'none', name: t('yt.queue.audioNone') },
    ];
    const langs = ytAudioOptions?.langs || [
      { id: 'en', name: 'English' },
      { id: 'id', name: 'Bahasa Indonesia' },
    ];
    const optionHtml = (voice) => {
      const label = !voice.engine
        ? (voice.id === 'auto' ? t('yt.queue.audioAuto') : voice.id === 'none' ? t('yt.queue.audioNone') : serverText(voice.name))
        : `${serverText(voice.name)}${voice.style ? ` · ${serverText(voice.style)}` : ''}`;
      return `<option value="${esc(voice.id)}">${esc(label)}</option>`;
    };
    const mine = allVoices.filter((voice) => voice.mine);
    const groups = [
      allVoices.filter((voice) => !voice.engine).map(optionHtml).join(''),
      mine.length ? `<optgroup label="${esc(t('vc.title'))}">${mine.map(optionHtml).join('')}</optgroup>` : '',
      ...langs.map((lang) => {
        const entries = allVoices.filter((voice) => voice.engine && !voice.mine && (voice.lang || 'vi') === lang.id);
        return entries.length ? `<optgroup label="${esc(serverText(lang.name))}">${entries.map(optionHtml).join('')}</optgroup>` : '';
      }),
    ];
    voiceEl.innerHTML = groups.join('');
    voiceEl.value = allVoices.some((voice) => voice.id === selectedVoice) ? selectedVoice : 'auto';
  }
}

function setYouTubePreviewButtonState(btn, state) {
  if (!btn) return;
  btn.dataset.state = state;
  btn.textContent = state === 'play' ? '■' : state === 'load' ? '…' : '▶';
  const idleKey = btn.dataset.ytAudioPreview === 'voice' ? 'yt.queue.voicePreview' : 'yt.queue.musicPreview';
  btn.setAttribute('aria-label', state === 'play' ? t('yt.queue.stopPreview') : t(idleKey));
}

async function toggleYouTubeAudioPreview(kind, btn) {
  if (typeof Audio !== 'function') return;
  if (!ytAudioPlayer) {
    ytAudioPlayer = new Audio();
    ytAudioPlayer.addEventListener('ended', () => {
      setYouTubePreviewButtonState(ytAudioPlayingBtn, 'idle');
      ytAudioPlayingBtn = null;
    });
  }
  if (ytAudioPlayingBtn === btn) {
    ytAudioPlayer.pause();
    setYouTubePreviewButtonState(btn, 'idle');
    ytAudioPlayingBtn = null;
    return;
  }
  if (ytAudioPlayingBtn) {
    ytAudioPlayer.pause();
    setYouTubePreviewButtonState(ytAudioPlayingBtn, 'idle');
    ytAudioPlayingBtn = null;
  }

  const value = kind === 'music' ? ($('#ytMusic')?.value || 'auto') : ($('#ytVoice')?.value || 'auto');
  if (!value || value === 'auto' || value === 'none') {
    setYouTubeFeedback('#ytAudioNote', t(kind === 'music' ? 'yt.queue.pickMusic' : 'yt.queue.pickVoice'), 'error');
    return;
  }

  const url = kind === 'music'
    ? `/api/audio/preview?style=${encodeURIComponent(value)}`
    : `/api/audio/preview?voice=${encodeURIComponent(value)}`;
  ytAudioPlayingBtn = btn;
  setYouTubePreviewButtonState(btn, 'load');
  setYouTubeFeedback('#ytAudioNote', kind === 'voice' ? t('yt.queue.previewLoading') : '', '');
  try {
    const res = await fetch(url);
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(serverText(err.error || t('ap.prevFail')));
    }
    const blob = await res.blob();
    if (ytAudioPlayingBtn !== btn) return;
    ytAudioPlayer.src = URL.createObjectURL(blob);
    await ytAudioPlayer.play();
    setYouTubePreviewButtonState(btn, 'play');
    setYouTubeFeedback('#ytAudioNote', '', '');
  } catch (e) {
    setYouTubePreviewButtonState(btn, 'idle');
    if (ytAudioPlayingBtn === btn) ytAudioPlayingBtn = null;
    setYouTubeFeedback('#ytAudioNote', t('yt.queue.previewError', { error: serverText(e.message) }), 'error');
  }
}

async function initYouTubePanel() {
  const tabBtn = document.querySelector('[data-tab="youtube"]');
  if (!tabBtn) return;

  const loadPanel = () => {
    loadYouTubeConfig();
    loadYouTubeQueue();
    Promise.all([loadYouTubeTemplates(), loadYouTubeAudioOptions()]).then(() => {
      loadYouTubePresets();
      restoreYouTubeFormState();
    });
    if (!ytPollTimer) {
      ytPollTimer = setInterval(loadYouTubeQueue, 4000);
    }
  };
  window.addEventListener('lumreels:tab', (event) => {
    if (event.detail?.tab === 'youtube') loadPanel();
  });
  window.addEventListener('lumreels:lang', () => {
    renderYouTubeConfig();
    renderYouTubePresets();
    renderYouTubeTemplates();
    renderYouTubeAudioOptions();
    renderYouTubeQueue();
  });
  if (tabBtn.getAttribute('aria-selected') === 'true') loadPanel();

  const schedulerToggle = $('#ytSchedulerToggle');
  if (schedulerToggle) {
    schedulerToggle.addEventListener('change', async () => {
      const enabled = schedulerToggle.checked;
      const previousEnabled = !!ytConfig.schedulerEnabled;
      try {
        await saveYouTubeScheduler(enabled, ytConfig.schedulerTimes || []);
      } catch (e) {
        schedulerToggle.checked = previousEnabled;
        setYouTubeFeedback('#ytSchedulerFeedback', serverText(e.message), 'error');
      }
    });
  }

  const addScheduleTimeBtn = $('#ytAddScheduleTime');
  if (addScheduleTimeBtn) {
    addScheduleTimeBtn.addEventListener('click', async () => {
      const input = $('#ytScheduleTime');
      const time = input?.value;
      const times = ytConfig.schedulerTimes || [];
      if (!time) {
        setYouTubeFeedback('#ytSchedulerFeedback', t('yt.schedule.timeRequired'), 'error');
        return;
      }
      if (times.includes(time)) {
        setYouTubeFeedback('#ytSchedulerFeedback', t('yt.schedule.duplicate'), 'error');
        return;
      }
      try {
        await saveYouTubeScheduler(!!$('#ytSchedulerToggle')?.checked, [...times, time].sort());
        input.value = '';
      } catch (e) {
        setYouTubeFeedback('#ytSchedulerFeedback', serverText(e.message), 'error');
      }
    });
  }

  const scheduleTimesList = $('#ytScheduleTimesList');
  if (scheduleTimesList) {
    scheduleTimesList.addEventListener('click', async (event) => {
      const removeBtn = event.target.closest('[data-remove-schedule-time]');
      if (!removeBtn) return;
      const time = removeBtn.dataset.removeScheduleTime;
      const times = (ytConfig.schedulerTimes || []).filter((item) => item !== time);
      try {
        const enabled = !!$('#ytSchedulerToggle')?.checked && times.length > 0;
        await saveYouTubeScheduler(enabled, times);
      } catch (e) {
        setYouTubeFeedback('#ytSchedulerFeedback', serverText(e.message), 'error');
      }
    });
  }

  const queueList = $('#ytQueueList');
  if (queueList) {
    queueList.addEventListener('change', (event) => {
      const select = event.target.closest('.yt-privacy-sel');
      if (select) {
        const id = select.dataset.ytPrivacyId;
        const scheduleInp = $(`#ytSchedule-${id}`);
        if (scheduleInp) {
          scheduleInp.style.display = select.value === 'scheduled' ? 'block' : 'none';
        }
      }
    });

    queueList.addEventListener('click', (event) => {
      const logBtn = event.target?.closest?.('[data-log-kind="youtube"]');
      if (logBtn) {
        const id = logBtn.dataset.logId;
        const item = ytQueue.find(x => x.id === id);
        if (item && item.error) {
          alert(serverText(item.error));
        } else {
          alert('Tidak ada log error untuk item ini.');
        }
        return;
      }

      const button = event.target?.closest?.('[data-yt-action]');
      if (!button || button.disabled) return;

      const handlers = {
        generate: window.ytGenerate,
        cancel: window.ytCancel,
        upload: window.ytUpload,
        publish: window.ytPublish,
        delete: window.ytDelete,
      };
      const handler = handlers[button.dataset.ytAction];
      if (typeof handler === 'function' && button.dataset.ytId) {
        if (button.dataset.ytAction === 'upload') {
          const id = button.dataset.ytId;
          const privacyStatus = $(`#ytPrivacy-${id}`)?.value || 'private';
          const publishAt = privacyStatus === 'scheduled' ? $(`#ytSchedule-${id}`)?.value : null;
          return handler(id, { privacyStatus, publishAt });
        }
        return handler(button.dataset.ytId);
      }
    });
  }

  const queuePagination = $('#ytQueuePagination');
  if (queuePagination) {
    queuePagination.addEventListener('click', (event) => {
      const button = event.target?.closest?.('[data-yt-page]');
      if (!button || button.disabled) return;
      ytQueuePage += button.dataset.ytPage === 'next' ? 1 : -1;
      renderYouTubeQueue();
    });
  }

  const saveClientBtn = $('#ytSaveClient');
  if (saveClientBtn) {
    saveClientBtn.addEventListener('click', async () => {
      const clientId = $('#ytClientId').value.trim();
      const clientSecret = $('#ytClientSecret').value.trim();
      try {
        const res = await fetch('/api/youtube/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ clientId, clientSecret }),
        });
        const d = await res.json();
        if (d.ok) {
          alert(t('yt.oauth.saved'));
          loadYouTubeConfig();
        } else {
          alert(serverText(d.error || t('yt.error.saveConfig')));
        }
      } catch (e) {
        alert(serverText(e.message));
      }
    });
  }

  for (const connectBtn of [$('#ytConnect'), $('#ytReconnect')]) {
    if (connectBtn) connectBtn.addEventListener('click', connectYouTube);
  }

  const toggleAccountBtn = $('#ytToggleAccount');
  if (toggleAccountBtn) {
    toggleAccountBtn.addEventListener('click', () => {
      ytAccountExpanded = !ytAccountExpanded;
      renderYouTubeConfig();
    });
  }

  const presetSelect = $('#ytSavedPresetSelect');
  if (presetSelect) {
    presetSelect.addEventListener('change', () => {
      const preset = ytPresets.find((item) => item.id === presetSelect.value);
      const deleteBtn = $('#ytDeletePreset');
      if (deleteBtn) deleteBtn.disabled = !preset;
      if (!preset) {
        $('#ytPresetName').value = '';
        return;
      }
      $('#ytPresetName').value = preset.name;
      $('#ytTemplateSelect').value = preset.templateId;
      $('#ytFormat').value = preset.format;
      $('#ytOutputLang').value = preset.outputLang || 'id';
      $('#ytDuration').value = String(preset.durationS);
      applyYouTubeAudioSelection(preset.audio);
      if (preset.mode && $('#ytMode')) $('#ytMode').value = preset.mode;
      if (preset.model && $('#ytModel')) $('#ytModel').value = preset.model;
      setYouTubeFeedback('#ytPresetFeedback', t('yt.preset.applied'), 'success');
      saveYouTubeFormState();
    });
  }

  for (const id of ['#ytTemplateSelect', '#ytFormat', '#ytOutputLang', '#ytDuration', '#ytMusic', '#ytVoice', '#ytSfx', '#ytMode', '#ytModel']) {
    const el = $(id);
    if (el) {
      el.addEventListener('change', saveYouTubeFormState);
      el.addEventListener('input', saveYouTubeFormState);
    }
  }

  for (const [selector, kind] of [['#ytVoicePreview', 'voice'], ['#ytMusicPreview', 'music']]) {
    const previewBtn = $(selector);
    if (previewBtn) {
      previewBtn.addEventListener('click', () => toggleYouTubeAudioPreview(kind, previewBtn));
    }
  }

  const savePresetBtn = $('#ytSavePreset');
  if (savePresetBtn) {
    savePresetBtn.addEventListener('click', saveYouTubePreset);
  }

  const deletePresetBtn = $('#ytDeletePreset');
  if (deletePresetBtn) {
    deletePresetBtn.addEventListener('click', deleteYouTubePreset);
  }

  const addQueueBtn = $('#ytAddQueue');
  if (addQueueBtn) {
    addQueueBtn.addEventListener('click', async () => {
      const topic = $('#ytTopic').value.trim();
      const templateId = $('#ytTemplateSelect').value;
      const format = $('#ytFormat').value;
      const outputLang = $('#ytOutputLang').value;
      const durationS = parseInt($('#ytDuration').value, 10) || 30;
      const audio = getYouTubeAudioSelection();

      saveYouTubeFormState();

      if (!topic) {
        alert(t('yt.queue.topicRequired'));
        return;
      }
      if (!templateId) {
        alert(t('yt.queue.templateRequired'));
        return;
      }

      try {
        const res = await fetch('/api/youtube/queue', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ topic, templateId, format, durationS, outputLang, audio }),
        });
        if (res.ok) {
          $('#ytTopic').value = '';
          loadYouTubeQueue();
        } else {
          const d = await res.json();
          alert(serverText(d.error || t('yt.error.addQueue')));
        }
      } catch (e) {
        alert(serverText(e.message));
      }
    });
  }

  // Periksa apakah ada parameter youtube=connected di URL
  const urlParams = new URLSearchParams(window.location.search);
  if (urlParams.get('youtube') === 'connected') {
    // Beralih ke tab youtube
    setTimeout(() => {
      document.querySelector('[data-tab="youtube"]')?.click();
      window.history.replaceState({}, document.title, window.location.pathname);
    }, 200);
  }
}

async function connectYouTube() {
  try {
    const res = await fetch('/api/youtube/auth-url');
    const d = await res.json();
    if (d.authUrl) {
      window.location.href = d.authUrl;
    } else {
      setYouTubeFeedback('#ytAuthFeedback', serverText(d.error || t('yt.error.authLink')), 'error');
    }
  } catch (e) {
    setYouTubeFeedback('#ytAuthFeedback', serverText(e.message), 'error');
  }
}

async function loadYouTubeConfig() {
  try {
    const res = await fetch('/api/youtube/config');
    if (!res.ok) throw new Error(t('yt.error.loadConfig'));
    ytConfig = await res.json();
    renderYouTubeConfig();
  } catch (e) {
    setYouTubeFeedback('#ytSchedulerFeedback', serverText(e.message), 'error');
  }
}

function renderYouTubeConfig() {
  const redirectUri = $('#ytRedirectUri');
  if (redirectUri) redirectUri.textContent = ytConfig.redirectUri || '';

  const statusCard = $('#ytStatusCard');
  const setupBox = $('#ytSetupBox');
  const connectedBox = $('#ytConnectedBox');
  const reconnectBtn = $('#ytReconnect');
  const toggleAccountBtn = $('#ytToggleAccount');
  const schedulerToggle = $('#ytSchedulerToggle');
  const schedulerStatus = $('#ytSchedulerStatus');
  const schedulerTimes = ytConfig.schedulerTimes || [];
  const schedulerActive = !!ytConfig.connected && schedulerTimes.length > 0 && !!ytConfig.schedulerEnabled;

  if (schedulerToggle) {
    schedulerToggle.checked = schedulerActive;
    schedulerToggle.disabled = !ytConfig.connected || schedulerTimes.length === 0;
  }
  if (schedulerStatus) {
    schedulerStatus.textContent = !ytConfig.connected
      ? t('yt.schedule.connect')
      : schedulerTimes.length === 0 ? t('yt.schedule.setTimes')
        : schedulerActive ? t('yt.schedule.active') : t('yt.schedule.inactive');
    schedulerStatus.className = 'badge ' + (schedulerActive ? 'success' : '');
  }
  renderYouTubeScheduleTimes();

  if (!setupBox || !connectedBox) return;

  if (ytConfig.connected) {
    const showSetup = ytAccountExpanded;
    if (statusCard) statusCard.classList.toggle('is-compact', !showSetup);
    setupBox.hidden = !showSetup;
    connectedBox.hidden = false;
    if (reconnectBtn) reconnectBtn.hidden = false;
    if (toggleAccountBtn) {
      toggleAccountBtn.textContent = t(showSetup ? 'yt.oauth.hideAccount' : 'yt.oauth.changeAccount');
      toggleAccountBtn.setAttribute('aria-expanded', String(showSetup));
    }
    $('#ytChannelName').textContent = ytConfig.channelTitle || t('yt.channel.fallback');
    if (ytConfig.clientId) {
      $('#ytClientId').value = ytConfig.clientId;
    }
  } else {
    ytAccountExpanded = false;
    if (statusCard) statusCard.classList.remove('is-compact');
    setupBox.hidden = false;
    connectedBox.hidden = true;
    if (reconnectBtn) reconnectBtn.hidden = true;
    if (toggleAccountBtn) toggleAccountBtn.setAttribute('aria-expanded', 'false');
    if (ytConfig.clientId) {
      $('#ytClientId').value = ytConfig.clientId;
    }
  }
}

async function loadYouTubeTemplates() {
  if (ytTemplates.length > 0) return;
  try {
    const res = await fetch('/api/templates');
    if (!res.ok) throw new Error(t('yt.error.loadTemplates'));
    ytTemplates = await res.json();
    renderYouTubeTemplates();
    restoreYouTubeFormState();
    renderYouTubeQueue();
  } catch (e) {
    setYouTubeFeedback('#ytPresetFeedback', serverText(e.message), 'error');
  }
}

function getYouTubeTemplateName(template) {
  const lang = window.I18N?.lang;
  return (lang === 'en' || lang === 'id')
    ? (template.name_en || template.name || template.id)
    : (template.name || template.id);
}

function getYouTubeTemplateCategory(template) {
  const category = template.category;
  if (!category) return '';
  const key = `cat.${category}`;
  const localized = t(key);
  return localized === key ? category : localized;
}

function renderYouTubeTemplates() {
  const select = $('#ytTemplateSelect');
  if (!select) return;
  const selectedId = select.value;
  select.innerHTML = ytTemplates.map((template) => {
    const name = getYouTubeTemplateName(template);
    const category = getYouTubeTemplateCategory(template);
    const label = category ? `${name} (${category})` : name;
    return `<option value="${esc(template.id)}">${esc(label)}</option>`;
  }).join('');
  if (ytTemplates.some((template) => String(template.id) === selectedId)) {
    select.value = selectedId;
  }
}

async function loadYouTubePresets() {
  try {
    const res = await fetch('/api/youtube/presets');
    if (!res.ok) throw new Error(t('yt.error.loadPresets'));
    ytPresets = await res.json();
    renderYouTubePresets();
  } catch (e) {
    setYouTubeFeedback('#ytPresetFeedback', serverText(e.message), 'error');
  }
}

function renderYouTubePresets() {
  const select = $('#ytSavedPresetSelect');
  if (!select) return;
  const selectedId = select.value;
  select.replaceChildren();

  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = t('yt.presets.select');
  select.append(placeholder);

  for (const preset of ytPresets) {
    const option = document.createElement('option');
    option.value = preset.id;
    option.textContent = preset.name;
    select.append(option);
  }
  select.value = ytPresets.some((preset) => preset.id === selectedId) ? selectedId : '';
  const deleteBtn = $('#ytDeletePreset');
  if (deleteBtn) deleteBtn.disabled = !select.value;
}

async function saveYouTubePreset() {
  const name = $('#ytPresetName').value.trim();
  const templateId = $('#ytTemplateSelect').value;
  const format = $('#ytFormat').value;
  const outputLang = $('#ytOutputLang').value || 'id';
  const durationS = parseInt($('#ytDuration').value, 10);
  const audio = getYouTubeAudioSelection();
  const select = $('#ytSavedPresetSelect');
  const id = select?.value;

  if (!name || !templateId) {
    setYouTubeFeedback('#ytPresetFeedback', t('yt.preset.fieldsRequired'), 'error');
    return;
  }

  try {
    const res = await fetch(id ? `/api/youtube/presets/${id}` : '/api/youtube/presets', {
      method: id ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, templateId, format, durationS, outputLang, audio }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(serverText(data.error || t('yt.error.savePreset')));
    await loadYouTubePresets();
    if (select) select.value = data.id;
    const deleteBtn = $('#ytDeletePreset');
    if (deleteBtn) deleteBtn.disabled = false;
    setYouTubeFeedback('#ytPresetFeedback', t('yt.preset.saved'), 'success');
  } catch (e) {
    setYouTubeFeedback('#ytPresetFeedback', serverText(e.message), 'error');
  }
}

async function deleteYouTubePreset() {
  const select = $('#ytSavedPresetSelect');
  const id = select?.value;
  if (!id || !confirm(t('yt.preset.deleteConfirm'))) return;

  try {
    const res = await fetch(`/api/youtube/presets/${id}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) throw new Error(serverText(data.error || t('yt.error.deletePreset')));
    await loadYouTubePresets();
    if (select) select.value = '';
    $('#ytPresetName').value = '';
    const deleteBtn = $('#ytDeletePreset');
    if (deleteBtn) deleteBtn.disabled = true;
    setYouTubeFeedback('#ytPresetFeedback', t('yt.preset.deleted'), 'success');
  } catch (e) {
    setYouTubeFeedback('#ytPresetFeedback', serverText(e.message), 'error');
  }
}

async function saveYouTubeScheduler(enabled, times) {
  if (enabled && !ytConfig.connected) {
    throw new Error(t('yt.schedule.connect'));
  }
  const res = await fetch('/api/youtube/scheduler', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled, times }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(serverText(data.error || t('yt.error.saveSchedule')));
  ytConfig = { ...ytConfig, schedulerEnabled: data.enabled, schedulerTimes: data.times };
  renderYouTubeConfig();
  setYouTubeFeedback('#ytSchedulerFeedback', t('yt.schedule.saved'), 'success');
}

function renderYouTubeScheduleTimes() {
  const list = $('#ytScheduleTimesList');
  if (!list) return;
  list.replaceChildren();
  const times = ytConfig.schedulerTimes || [];
  if (!times.length) {
    list.textContent = t('yt.schedule.noTimes');
    return;
  }

  list.textContent = '';
  for (const time of times) {
    const item = document.createElement('span');
    item.className = 'yt-schedule-time';
    const label = document.createElement('span');
    label.textContent = time;
    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'ghost sm';
    removeBtn.textContent = '×';
    removeBtn.dataset.removeScheduleTime = time;
    removeBtn.setAttribute('aria-label', `${t('yt.schedule.removeTime')} ${time}`);
    item.append(label, removeBtn);
    list.append(item);
  }
}

function setYouTubeFeedback(selector, message, state = '') {
  const feedback = $(selector);
  if (!feedback) return;
  feedback.textContent = message;
  feedback.className = `yt-inline-status${state ? ` ${state}` : ''}`;
}

async function loadYouTubeQueue() {
  try {
    const res = await fetch('/api/youtube/queue');
    ytQueue = await res.json();
    renderYouTubeQueue();
  } catch (e) {
    console.error(e);
  }
}

function renderYouTubeQueue() {
  const listEl = $('#ytQueueList');
  if (!listEl) return;
  const paginationEl = $('#ytQueuePagination');

  if (!ytQueue.length) {
    listEl.innerHTML = `<div class="empty-grid">${esc(t('yt.queue.empty'))}</div>`;
    if (paginationEl) paginationEl.innerHTML = '';
    return;
  }

  const pageCount = Math.max(1, Math.ceil(ytQueue.length / YT_QUEUE_PAGE_SIZE));
  ytQueuePage = Math.max(1, Math.min(ytQueuePage, pageCount));
  if (paginationEl) {
    paginationEl.innerHTML = `
      <nav class="yt-pagination" aria-label="${esc(t('yt.queue.pagination'))}">
        <button type="button" class="btn sm" data-yt-page="previous" aria-label="${esc(t('yt.queue.previousPage'))}" ${ytQueuePage === 1 ? 'disabled' : ''}>${esc(t('yt.queue.previous'))}</button>
        <span aria-live="polite">${esc(t('yt.queue.page', { page: ytQueuePage, total: pageCount }))}</span>
        <button type="button" class="btn sm" data-yt-page="next" aria-label="${esc(t('yt.queue.nextPage'))}" ${ytQueuePage === pageCount ? 'disabled' : ''}>${esc(t('yt.queue.next'))}</button>
      </nav>
    `;
  }

  const pageStart = (ytQueuePage - 1) * YT_QUEUE_PAGE_SIZE;
  const pageItems = ytQueue.slice(pageStart, pageStart + YT_QUEUE_PAGE_SIZE);
  listEl.innerHTML = pageItems.map(item => {
    let actions = '';
    if (item.status === 'queued') {
      actions = `<button type="button" class="btn sm" data-yt-action="generate" data-yt-id="${esc(item.id)}">${esc(t('yt.queue.generate'))}</button>`;
    } else if (item.status === 'waiting') {
      actions = `<span class="badge warning">${esc(t('yt.queue.waiting'))}</span> <button type="button" class="btn sm" data-yt-action="cancel" data-yt-id="${esc(item.id)}">${esc(t('yt.queue.cancel'))}</button>`;
    } else if (item.status === 'generating') {
      actions = `<span class="badge warning">${esc(t('yt.queue.generating'))}</span> <button type="button" class="btn sm" data-yt-action="cancel" data-yt-id="${esc(item.id)}">${esc(t('yt.queue.cancel'))}</button>`;
    } else if (item.status === 'generated') {
      actions = `
        <a href="${item.videoUrl}" target="_blank" class="linkish">${esc(t('yt.queue.viewVideo'))}</a>
        <button type="button" class="btn sm" data-yt-action="generate" data-yt-id="${esc(item.id)}">${esc(t('yt.queue.regenerate'))}</button>
        <div class="yt-upload-box" style="display:flex; gap:6px; align-items:center; margin-top:6px; flex-wrap:wrap;">
          <select id="ytPrivacy-${esc(item.id)}" class="sm yt-privacy-sel" data-yt-privacy-id="${esc(item.id)}" style="padding:4px 8px; border-radius:6px; background:#111; color:#fff; border:1px solid #444;">
            <option value="private">${esc(t('yt.privacy.private'))}</option>
            <option value="unlisted">${esc(t('yt.privacy.unlisted'))}</option>
            <option value="public">${esc(t('yt.privacy.public'))}</option>
            <option value="scheduled">${esc(t('yt.privacy.scheduled'))}</option>
          </select>
          <input type="datetime-local" id="ytSchedule-${esc(item.id)}" class="yt-schedule-inp" style="display:none; padding:4px 8px; border-radius:6px; background:#111; color:#fff; border:1px solid #444;" />
          <button type="button" class="btn sm primary" data-yt-action="upload" data-yt-id="${esc(item.id)}">${esc(t('yt.queue.upload'))}</button>
        </div>
      `;
    } else if (item.status === 'uploading') {
      actions = `<span class="badge warning">${esc(t('yt.queue.uploading'))}</span>`;
    } else if (item.status === 'uploaded') {
      actions = `
        <span class="badge success">${esc(t('yt.queue.uploadedPrivate'))}</span>
        <a href="https://youtu.be/${item.youtubeVideoId}" target="_blank" class="linkish">${esc(t('yt.queue.openYouTube'))}</a>
        <button type="button" class="btn sm success" data-yt-action="publish" data-yt-id="${esc(item.id)}">${esc(t('yt.queue.publishPublic'))}</button>
      `;
    } else if (item.status === 'published') {
      actions = `<span class="badge success">${esc(t('yt.queue.publishedPublic'))}</span> <a href="https://youtu.be/${item.youtubeVideoId}" target="_blank" class="linkish">${esc(t('yt.queue.openLink'))}</a>`;
    } else if (item.status === 'error') {
      actions = `<span class="badge error">${esc(t('yt.queue.failed', { error: serverText(item.error ?? '') }))}</span> <button type="button" class="btn sm" data-yt-action="generate" data-yt-id="${esc(item.id)}">${esc(t('yt.queue.retry'))}</button>`;
    } else if (item.status === 'cancelled') {
      actions = `<span class="badge">${esc(t('yt.queue.cancelled'))}</span> <button type="button" class="btn sm" data-yt-action="generate" data-yt-id="${esc(item.id)}">${esc(t('yt.queue.retry'))}</button>`;
    }

    const template = ytTemplates.find((entry) => entry.id === item.templateId);
    const templateName = template ? getYouTubeTemplateName(template) : item.templateId;
    const category = template ? getYouTubeTemplateCategory(template) : '';
    const templateLabel = category ? `${templateName} (${category})` : templateName;
    const format = item.format === 'shorts' ? t('yt.queue.shorts')
      : item.format === 'video' ? t('yt.queue.landscape') : item.format;
    const statusKey = `yt.queue.status.${item.status}`;
    const localizedStatus = t(statusKey);
    const status = localizedStatus === statusKey ? item.status : localizedStatus;
    const modeLabel = item.mode && item.mode !== 'auto' ? `AI: ${item.mode}` : '';
    const modelLabel = item.model && item.model !== 'auto' ? `Model: ${item.model}` : '';
    const metadata = [
      t('yt.queue.metaTemplate', { template: templateLabel }),
      format,
      `${item.durationS}s`,
      t('yt.queue.metaLanguage', { language: t(`yt.queue.language.${item.outputLang === 'en' ? 'en' : 'id'}`) }),
      ...(item.audio ? [
        t('yt.queue.metaVoice', { voice: getYouTubeVoiceLabel(item.audio.voice) }),
        t('yt.queue.metaMusic', { music: getYouTubeMusicLabel(item.audio.music) }),
      ] : []),
      ...(modeLabel ? [modeLabel] : []),
      ...(modelLabel ? [modelLabel] : []),
      t('yt.queue.metaStatus', { status }),
    ].map(esc).join(' · ');
    const activeGeneration = item.status === 'waiting' || item.status === 'generating';
    const progressValue = Number(item.progress);
    const overallProgress = Number.isFinite(progressValue)
      ? Math.min(100, Math.max(0, Math.round(progressValue)))
      : 0;
    const renderValue = Number(item.renderProgressPct);
    const hasMeasuredRenderProgress = item.renderProgressPct !== null
      && item.renderProgressPct !== undefined
      && Number.isFinite(renderValue);
    const progressStage = t(YT_PROGRESS_STAGES[item.progressStage] || 'yt.queue.stage.generating');
    const progress = item.status === 'generating' ? `
      <div class="yt-progress">
        <progress max="100" value="${overallProgress}" aria-label="${esc(t('yt.queue.progressAria'))}" aria-valuetext="${esc(t('yt.queue.progressEstimate', { percent: overallProgress }))}"></progress>
        <div class="yt-progress-meta">
          <span>${esc(t('yt.queue.progressEstimate', { percent: overallProgress }))}</span>
          ${hasMeasuredRenderProgress ? `<span>${esc(t('yt.queue.renderProgress', { percent: Math.min(100, Math.max(0, Math.round(renderValue))) }))}</span>` : ''}
        </div>
        <div class="yt-progress-stage">${esc(progressStage)}</div>
      </div>
    ` : '';
    const hasError = item.status === 'error';
    const logKind = item.jobId ? 'job' : 'youtube';
    const logId = item.jobId || item.id;
    const logBtnHtml = `<button type="button" class="ghost sm${hasError ? ' bad' : ''}" data-log-kind="${esc(logKind)}" data-log-id="${esc(logId)}">${esc(t(hasError ? 'log.btnErr' : 'log.btn'))}</button>`;

    return `
      <div class="yt-item card">
        <div class="info">
          <b>${esc(item.topic)}</b>
          <div class="meta mono">${metadata}</div>
          ${item.title ? `<div class="yt-meta-title">${esc(t('yt.queue.metaTitle', { title: item.title }))}</div>` : ''}
          ${progress}
          ${activeGeneration ? `<div class="yt-delete-hint">${esc(t('yt.queue.deleteAfterCancel'))}</div>` : ''}
        </div>
        <div class="act">
          ${actions}
          ${logBtnHtml}
          <button type="button" class="ghost sm" data-yt-action="delete" data-yt-id="${esc(item.id)}" ${activeGeneration ? 'disabled' : ''}>${esc(t('yt.queue.delete'))}</button>
        </div>
      </div>
    `;
  }).join('');
}

window.ytGenerate = async function(id) {
  try {
    const res = await fetch(`/api/youtube/queue/${id}/generate`, { method: 'POST' });
    if (res.ok) {
      loadYouTubeQueue();
    } else {
      const d = await res.json();
      alert(serverText(d.error || t('yt.error.startGeneration')));
    }
  } catch (e) {
    alert(serverText(e.message));
  }
};

window.ytCancel = async function(id) {
  try {
    const res = await fetch(`/api/youtube/queue/${id}/cancel`, { method: 'POST' });
    const data = await res.json();
    if (!res.ok) throw new Error(serverText(data.error || t('yt.error.cancelGeneration')));
    await loadYouTubeQueue();
  } catch (e) {
    alert(serverText(e.message));
  }
};

window.ytUpload = async function(id, opts = {}) {
  try {
    const res = await fetch(`/api/youtube/queue/${id}/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(opts),
    });
    if (res.ok) {
      loadYouTubeQueue();
    } else {
      const d = await res.json();
      alert(serverText(d.error || t('yt.error.upload')));
    }
  } catch (e) {
    alert(serverText(e.message));
  }
};

window.ytPublish = async function(id) {
  if (!confirm(t('yt.oauth.publishConfirm'))) return;
  try {
    const res = await fetch(`/api/youtube/queue/${id}/publish`, { method: 'POST' });
    if (res.ok) {
      loadYouTubeQueue();
    } else {
      const d = await res.json();
      alert(serverText(d.error || t('yt.error.publish')));
    }
  } catch (e) {
    alert(serverText(e.message));
  }
};

window.ytDelete = async function(id) {
  if (!confirm(t('yt.queue.deleteConfirm'))) return;
  try {
    const res = await fetch(`/api/youtube/queue/${id}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) throw new Error(serverText(data.error || t('yt.error.deleteQueue')));
    await loadYouTubeQueue();
  } catch (e) {
    alert(serverText(e.message));
  }
};

document.addEventListener('DOMContentLoaded', initYouTubePanel);
