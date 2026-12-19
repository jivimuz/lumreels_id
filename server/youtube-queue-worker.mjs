export function createYouTubeGenerationWorker({ listQueue, updateItem, generateItem }) {
  const pending = [];
  const queued = new Set();
  let active = null;
  let draining = false;
  let drainScheduled = false;

  const getItem = (id) => listQueue().find((item) => item.id === id);

  function scheduleDrain() {
    if (draining || drainScheduled) return;
    drainScheduled = true;
    queueMicrotask(() => {
      drainScheduled = false;
      void drain().catch((error) => console.error('[youtube-generation-worker]', error));
    });
  }

  async function drain() {
    if (draining) return;
    draining = true;
    try {
      while (pending.length) {
        const id = pending.shift();
        queued.delete(id);
        const item = getItem(id);
        if (!item || item.status === 'cancelled') continue;
        if (item.status !== 'queued' && item.status !== 'waiting') continue;

        const controller = new AbortController();
        active = { id, controller };
        updateItem(id, {
          status: 'generating',
          error: null,
          progress: 0,
          progressStage: 'rewriting',
          renderProgressPct: null,
        });
        try {
          const onProgress = ({ stage, percent, renderPercent } = {}) => {
            if (controller.signal.aborted || typeof stage !== 'string' || !stage) return;
            const value = Number(percent);
            if (!Number.isFinite(value)) return;
            const current = getItem(id);
            if (!current || current.status === 'cancelled') return;
            const patch = {
              progress: Math.max(Number(current.progress) || 0, Math.min(99, Math.max(0, Math.round(value)))),
              progressStage: stage,
            };
            const measured = Number(renderPercent);
            if (stage === 'rendering' && Number.isFinite(measured)) {
              patch.renderProgressPct = Math.min(100, Math.max(0, Math.round(measured)));
            } else {
              patch.renderProgressPct = null;
            }
            updateItem(id, patch);
          };
          const result = await generateItem(item, { signal: controller.signal, onProgress });
          const current = getItem(id);
          if (controller.signal.aborted || current?.status === 'cancelled') {
            if (!queued.has(id)) updateItem(id, { status: 'cancelled', error: null });
          } else {
            updateItem(id, {
              ...result,
              status: 'generated',
              error: null,
              progress: 100,
              progressStage: 'complete',
              renderProgressPct: 100,
            });
          }
        } catch (error) {
          const current = getItem(id);
          if (controller.signal.aborted || current?.status === 'cancelled') {
            if (!queued.has(id)) updateItem(id, { status: 'cancelled', error: null });
          } else {
            updateItem(id, { status: 'error', error: String(error?.message || error) });
          }
        } finally {
          active = null;
        }
      }
    } finally {
      draining = false;
      if (pending.length) scheduleDrain();
    }
  }

  function enqueue(id) {
    const item = getItem(id);
    if (!item) return { accepted: false, item: null };
    if (active?.id === id) {
      if (!active.controller.signal.aborted || item.status !== 'cancelled' || queued.has(id)) {
        return { accepted: true, duplicate: true, item };
      }
    } else if (queued.has(id) || item.status === 'waiting' || item.status === 'generating') {
      return { accepted: true, duplicate: true, item };
    }
    if (!['queued', 'error', 'cancelled', 'generated', 'uploaded', 'published'].includes(item.status)) {
      return { accepted: false, item };
    }

    pending.push(id);
    queued.add(id);
    const updated = updateItem(id, {
      status: active || pending.length > 1 ? 'waiting' : 'queued',
      error: null,
      progress: 0,
      progressStage: 'queued',
      renderProgressPct: null,
    });
    scheduleDrain();
    return { accepted: true, duplicate: false, item: updated };
  }

  function cancel(id) {
    const item = getItem(id);
    if (!item || !['queued', 'waiting', 'generating'].includes(item.status)) return false;
    if (active?.id === id) {
      active.controller.abort();
    } else if (queued.has(id)) {
      const index = pending.indexOf(id);
      if (index !== -1) pending.splice(index, 1);
      queued.delete(id);
    }
    updateItem(id, { status: 'cancelled', error: null });
    scheduleDrain();
    return true;
  }

  return { enqueue, cancel, isActive: () => !!active };
}
