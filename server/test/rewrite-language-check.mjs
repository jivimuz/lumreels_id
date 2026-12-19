import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRewritePrompt, parseRewrite } from '../../generator/rewrite.mjs';

const sampleTopic = 'Banyak kanal belum menghasilkan uang dari YouTube.';

test('a Vietnamese topic can be rewritten as Indonesian with an Indonesian YouTube title', () => {
  const prompt = buildRewritePrompt({
    templateId: '011',
    content: sampleTopic,
    durationS: 30,
    outputLang: 'id',
  });

  assert.match(prompt, /BAHASA INDONESIA|TIẾNG INDONESIA \(Bahasa Indonesia\)/);
  assert.match(prompt, /<judul_youtube>/);
  assert.doesNotMatch(prompt, /Viết tiếng Việt đủ dấu/);
});

test('a Vietnamese topic can be rewritten as English with an English YouTube title', () => {
  const prompt = buildRewritePrompt({
    templateId: '011',
    content: sampleTopic,
    durationS: 30,
    outputLang: 'en',
  });

  assert.match(prompt, /BAHASA INGGRIS|TIẾNG ANH/);
  assert.match(prompt, /<judul_youtube>/);
  assert.doesNotMatch(prompt, /Viết tiếng Việt đủ dấu/);
});

test('rewrite parser extracts the optional YouTube title without changing script or notes', () => {
  assert.deepEqual(parseRewrite(
    '<judul_youtube>Mulai dari Satu Video</judul_youtube>' +
    '<kich_ban>judul: Satu Video</kich_ban>' +
    '<ghi_chu>CTA dipertahankan</ghi_chu>',
  ), {
    title: 'Mulai dari Satu Video',
    script: 'judul: Satu Video',
    notes: 'CTA dipertahankan',
  });
});
