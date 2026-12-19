import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const originalHome = process.env.LUMREELS_HOME;
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'lumreels-youtube-presets-'));
process.env.LUMREELS_HOME = home;

const {
  getYouTubeConfig,
  listYouTubePresets,
  createYouTubePreset,
  updateYouTubePreset,
  removeYouTubePreset,
  getDueYouTubeScheduleSlot,
} = await import('../youtube.mjs?youtube-presets-check');

after(() => {
  if (originalHome === undefined) delete process.env.LUMREELS_HOME;
  else process.env.LUMREELS_HOME = originalHome;
  fs.rmSync(home, { recursive: true, force: true });
});

test('YouTube presets can be created, updated, listed, and removed from local storage', () => {
  const preset = createYouTubePreset({
    name: 'Morning Shorts',
    templateId: 'ban-tin-nhanh',
    format: 'shorts',
    durationS: 45,
    outputLang: 'id',
  });

  assert.ok(preset.id);
  assert.equal(preset.outputLang, 'id');
  assert.deepEqual(listYouTubePresets(), [preset]);

  const updated = updateYouTubePreset(preset.id, {
    name: 'Evening Video',
    templateId: 'ke-chuyen',
    format: 'video',
    durationS: 90,
    outputLang: 'en',
  });
  assert.equal(updated.name, 'Evening Video');
  assert.equal(updated.outputLang, 'en');
  assert.equal(listYouTubePresets()[0].templateId, 'ke-chuyen');

  removeYouTubePreset(preset.id);
  assert.deepEqual(listYouTubePresets(), []);
});

test('YouTube presets reject missing fields and out-of-range durations', () => {
  const valid = { name: 'Daily Shorts', templateId: 'ban-tin-nhanh', format: 'shorts', durationS: 30 };

  for (const invalid of [
    { ...valid, name: '  ' },
    { ...valid, templateId: '' },
    { ...valid, format: 'square' },
    { ...valid, durationS: 4 },
    { ...valid, durationS: 181 },
    { ...valid, outputLang: 'vi' },
  ]) {
    assert.throws(() => createYouTubePreset(invalid));
  }
});

test('YouTube config defaults to a disabled scheduler with no times or previous slot', () => {
  assert.deepEqual(getYouTubeConfig(), {
    clientId: '',
    clientSecret: '',
    tokens: null,
    schedulerEnabled: false,
    schedulerTimes: [],
    lastSchedulerSlot: null,
  });
});

test('a configured local-time slot is due once for its date and minute', () => {
  const now = new Date(2026, 11, 19, 9, 30, 15);

  assert.equal(getDueYouTubeScheduleSlot(['09:30'], null, now), '2026-12-19T09:30');
  assert.equal(getDueYouTubeScheduleSlot(['09:30'], '2026-12-19T09:30', now), null);
  assert.equal(getDueYouTubeScheduleSlot(['09:30'], null, new Date(2026, 11, 19, 9, 31)), null);
  assert.equal(getDueYouTubeScheduleSlot(['09:30'], '2026-12-19T09:30', new Date(2026, 11, 20, 9, 30)), '2026-12-20T09:30');
});
