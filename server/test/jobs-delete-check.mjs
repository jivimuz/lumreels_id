import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createJob, deleteJob, jobDir, readJob } from '../../generator/jobs.mjs';

function makeJob(status) {
  const job = createJob({
    templateId: '011',
    content: 'Test deleting this generated video.',
    durationS: 8,
    mode: 'manual',
  });
  const file = path.join(jobDir(job.id), 'job.json');
  fs.writeFileSync(file, JSON.stringify({ ...job, status }));
  return job;
}

test('deleteJob removes an inactive generated job and its job files', () => {
  const job = makeJob('done');
  const dir = jobDir(job.id);
  try {
    assert.equal(deleteJob(job.id), true);
    assert.equal(readJob(job.id), null);
    assert.equal(fs.existsSync(dir), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('deleteJob refuses queued jobs and preserves their files', () => {
  const job = makeJob('queued');
  const dir = jobDir(job.id);
  try {
    assert.throws(() => deleteJob(job.id), (error) => error.code === 409);
    assert.ok(readJob(job.id));
    assert.equal(fs.existsSync(dir), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('deleteJob refuses a job with a live claim even if its status looks finished', () => {
  const job = makeJob('done');
  const dir = jobDir(job.id);
  try {
    fs.writeFileSync(path.join(dir, '.claim'), String(process.pid));
    assert.throws(() => deleteJob(job.id), (error) => error.code === 409);
    assert.ok(readJob(job.id));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('deleteJob reports a missing job as not found', () => {
  assert.throws(() => deleteJob('missing-job'), (error) => error.code === 404);
});
