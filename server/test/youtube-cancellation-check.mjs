import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { acquireSlot, run } from '../../engine/lib.mjs';
import { createLLM } from '../../generator/llm.mjs';
import { runClaude } from '../../generator/claude.mjs';
import { rewriteScript } from '../../generator/rewrite.mjs';
import { createJob, jobDir, readJob, runJob } from '../../generator/jobs.mjs';
const { parseHyperFramesProgressLine } = await import('../../engine/render.mjs');

test('HyperFrames progress parser accepts bounded progress and ignores malformed markers', () => {
  assert.equal(typeof parseHyperFramesProgressLine, 'function');
  assert.deepEqual(
    parseHyperFramesProgressLine('@hf-progress {"pct":37,"code":"render","done":3,"total":8}'),
    { pct: 37, code: 'render', done: 3, total: 8 },
  );
  assert.equal(parseHyperFramesProgressLine('@hf-progress {"pct":130,"code":"render"}').pct, 100);
  assert.equal(parseHyperFramesProgressLine('@hf-progress {"pct":"bad"}'), null);
});

test('run terminates its child process when its signal aborts', async () => {
  const controller = new AbortController();
  const running = run(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { signal: controller.signal });
  setTimeout(() => controller.abort(), 20);

  await assert.rejects(running, { name: 'AbortError' });
});

test('acquireSlot stops waiting when its signal aborts', () => {
  const moduleUrl = new URL('../../engine/lib.mjs', import.meta.url).href;
  const source = `
    import { acquireSlot } from ${JSON.stringify(moduleUrl)};
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 20);
    try {
      await acquireSlot({ max: 0, signal: controller.signal });
      process.exitCode = 2;
    } catch (error) {
      process.exitCode = error.name === 'AbortError' ? 0 : 3;
    }
  `;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', source], {
    encoding: 'utf8',
    timeout: 500,
  });
  assert.equal(child.status, 0, child.stderr || child.error?.message);
});

test('LLM requests reject with AbortError when their signal aborts', async (t) => {
  let received;
  const requestReceived = new Promise((resolve) => { received = resolve; });
  const server = http.createServer((_req, _res) => received());
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  const { port } = server.address();
  const llm = createLLM({
    cfg: {
      id: 'custom',
      kind: 'openai-compatible',
      label: 'Local test provider',
      host: '127.0.0.1',
      baseURL: `http://127.0.0.1:${port}/v1`,
      local: true,
      models: { gen: 'test-model' },
      maxTokens: 100,
      vision: false,
      key: '',
    },
    timeoutMs: 200,
    maxRetries: 0,
    track: false,
  });
  const controller = new AbortController();
  const request = llm.message({ model: 'test-model', maxTokens: 50, content: 'test', signal: controller.signal });
  await requestReceived;
  controller.abort();

  await assert.rejects(request, { name: 'AbortError' });
});

test('Claude child processes stop when their signal aborts', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lumreels-youtube-cancel-claude-'));
  const jobDir = path.join(dir, 'job');
  fs.mkdirSync(jobDir);
  const fakeClaude = path.join(dir, 'fake-claude');
  fs.writeFileSync(fakeClaude, '#!/usr/bin/env node\nsetInterval(() => {}, 1000);\n');
  fs.chmodSync(fakeClaude, 0o755);
  const previousClaudeBin = process.env.CLAUDE_BIN;
  process.env.CLAUDE_BIN = fakeClaude;
  t.after(() => {
    if (previousClaudeBin === undefined) delete process.env.CLAUDE_BIN;
    else process.env.CLAUDE_BIN = previousClaudeBin;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const controller = new AbortController();
  const running = runClaude(jobDir, 'prompt', () => {}, {
    timeoutMs: 1000,
    signal: controller.signal,
  });
  setTimeout(() => controller.abort(), 20);

  await assert.rejects(running, { name: 'AbortError' });
});

test('rewriteScript preserves an already-aborted signal instead of falling back', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lumreels-youtube-cancel-rewrite-'));
  const fakeClaude = path.join(dir, 'fake-claude');
  const response = JSON.stringify({
    result: '<kich_ban>Test script</kich_ban><ghi_chu>ok</ghi_chu>',
    usage: {},
  });
  fs.writeFileSync(fakeClaude, `#!/usr/bin/env node\nprocess.stdout.write(${JSON.stringify(response)});\n`);
  fs.chmodSync(fakeClaude, 0o755);
  const previousClaudeBin = process.env.CLAUDE_BIN;
  process.env.CLAUDE_BIN = fakeClaude;
  t.after(() => {
    if (previousClaudeBin === undefined) delete process.env.CLAUDE_BIN;
    else process.env.CLAUDE_BIN = previousClaudeBin;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    rewriteScript({
      templateId: '001',
      content: 'A short topic long enough to rewrite',
      durationS: 30,
      engine: 'claude',
      signal: controller.signal,
    }),
    { name: 'AbortError' },
  );
});

test('runJob marks its persistent job cancelled when generation aborts', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lumreels-youtube-cancel-job-'));
  const fakeClaude = path.join(dir, 'fake-claude');
  fs.writeFileSync(fakeClaude, '#!/usr/bin/env node\nsetTimeout(() => process.exit(0), 300);\n');
  fs.chmodSync(fakeClaude, 0o755);
  const previousClaudeBin = process.env.CLAUDE_BIN;
  process.env.CLAUDE_BIN = fakeClaude;
  const job = createJob({
    templateId: '001',
    content: 'A cancellation test video topic',
    mode: 'claude',
  });
  t.after(() => {
    if (previousClaudeBin === undefined) delete process.env.CLAUDE_BIN;
    else process.env.CLAUDE_BIN = previousClaudeBin;
    fs.rmSync(jobDir(job.id), { recursive: true, force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const controller = new AbortController();
  const running = runJob(job.id, { signal: controller.signal });
  setTimeout(() => controller.abort(), 20);
  const result = await running;

  assert.equal(result.status, 'cancelled');
  assert.equal(readJob(job.id).status, 'cancelled');
});
