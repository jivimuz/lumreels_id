# YouTube Queue Serialization and Cancellation

## Intent

Prevent multiple YouTube videos from generating at the same time and let the user stop a stuck or unwanted generation. The current generate endpoint starts an independent background task for every request. Queue status is persisted as `generating` without startup recovery, and deleting an item does not stop its generator job.

## Goals

- Allow at most one active YouTube generation across manual and scheduled starts.
- Keep additional items in `queued` state so users can build a backlog.
- Reject duplicate starts and prevent the scheduler from bypassing the single-active limit.
- Add a Cancel action that aborts the active script rewrite, scene generation, preview, or render and leaves the item visibly `cancelled`.
- Recover persisted `generating` items after server restart as interrupted failures, without silently starting them again.
- Localize new visible copy in the existing English and Bahasa Indonesia locales.

## Non-goals

- Limit uploads, publishing, or the total number of queued items.
- Change general video-generation concurrency for non-YouTube jobs.
- Automatically retry cancelled or interrupted work.

## Constraints

- YouTube queue state is persisted in JSON, while in-flight cancellation state is process-local.
- Manual generation and the 30-second scheduler must share the same active-generation guard.
- Cancellation must propagate into the actual long-running process/request; removing the queue row or only changing its displayed status is insufficient.

## Approaches

1. **One active generation, queued backlog retained (chosen):** serialize all YouTube generation entry points and add cancellation through the generation pipeline. This preserves the queue while preventing overlapping work.
2. **One item total:** reject all new queue items while any item exists. This is a stricter cap than needed to prevent concurrent generation and removes useful backlog behavior.
3. **UI-only cancel/delete:** hide or remove a queue row without stopping its job. Rejected because the work and resource use would continue.

## Design

Use one server-owned YouTube generation worker/active item for manual and scheduled starts. A request for an already active item is idempotent; another item remains queued (or receives a clear conflict response if manually started before the active item finishes). The scheduler must check the same guard before claiming a schedule slot.

Track an `AbortController` per active YouTube item. Add a cancellation route and UI button for `generating` items. Propagate its signal through script rewriting, generator jobs, AI/process execution, preview, and rendering. On cancellation, stop the underlying work, persist `cancelled`, and keep the existing Delete action separate. Cancelled items are not retried automatically.

On startup, reconcile persisted `generating` entries that have no live worker as interrupted errors, so they do not remain stuck or restart unexpectedly. Preserve the existing queue and other statuses.

## Validation

Add focused tests proving that only one generation can run at a time across manual and scheduled entry points, duplicate starts do not create extra jobs, cancellation stops active work and is reflected in the queue, interrupted statuses recover on restart, and new UI copy exists in both locales.
