import test from 'node:test';
import assert from 'node:assert';
import { createYouTubeQueueItem, listYouTubeQueue, updateYouTubeQueueItem } from '../youtube.mjs';

test('youtube queue item create and update', () => {
  const item = createYouTubeQueueItem({ topic: 'Test Topic', templateId: '001', format: 'shorts', durationS: 30 });
  assert.ok(item.id);
  assert.strictEqual(item.status, 'queued');
  const listed = listYouTubeQueue();
  assert.ok(listed.some(x => x.id === item.id));
  const updated = updateYouTubeQueueItem(item.id, { status: 'generating' });
  assert.strictEqual(updated.status, 'generating');
});
