# YouTube Queue Serialization and Cancellation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep YouTube generation to one active video at a time and allow the user to cancel it.

**Architecture:** A process-local serialized worker will serve manual and scheduled starts, while persisted queue items remain queued until the worker starts them. An `AbortSignal` will flow through rewriting, scene generation, preview, and rendering; startup will mark orphaned in-progress items as interrupted rather than leaving them stuck or restarting them.

**Tech Stack:** Node.js ES modules, built-in `node:test`, browser DOM/i18n.

**Spec:** [2026-12-19-youtube-queue-serialization-cancellation-design.md](../specs/2026-12-19-youtube-queue-serialization-cancellation-design.md)

## Global Constraints

- Allow at most one active YouTube generation across manual and scheduled starts.
- Keep additional items in `queued` state so users can build a backlog.
- Cancellation must propagate into the actual long-running process/request; removing the queue row or only changing its displayed status is insufficient.
- Recover persisted `generating` items after server restart as interrupted failures, without silently starting them again.
- Localize new visible copy in the existing English and Bahasa Indonesia locales.

## Review Focus

- Repeated start for the same item must not run rewrite or generation twice; test duplicate `POST /generate`.
- A second item started during active work must not overlap; test worker serialization and eventual FIFO execution.
- Manual and scheduled starts at the same time must share the same guard; test both paths enqueue through the worker.
- Cancelling during rewrite, scene generation, or render must abort underlying work and persist `cancelled`; test abort propagation at each boundary.
- Restart recovery must not leave `generating` items stuck or auto-retry them; test stored active and waiting states.

---

### Task 1: Make Generation Operations Abortable

**Files:**
- Modify: `engine/lib.mjs`
- Modify: `generator/llm.mjs`
- Modify: `generator/claude.mjs`
- Modify: `generator/rewrite.mjs`
- Test: `server/test/youtube-cancellation-check.mjs`

**Interfaces:**
- `acquireSlot({ signal, ...options })`, `run(cmd, args, { signal, ...options })`, and `runHF(args, { signal, ...options })` reject with `AbortError` when the signal aborts; running child processes are terminated.
- `llm.message({ model, maxTokens, content, stream, signal })` passes the signal to the Anthropic SDK or the OpenAI-compatible HTTP request.
- `rewriteScript({ templateId, content, durationS, engine, signal })` propagates cancellation through API and Claude Code paths.
- `runClaude(cwd, prompt, log, { signal, ...options })` terminates Claude Code when aborted.

- [x] **Step 1: Write a failing process-abort test** named `run terminates its child process when its signal aborts`; run a long-lived Node child, abort it, and assert rejection with `name === 'AbortError'`.
- [x] **Step 2: Run** `node --test server/test/youtube-cancellation-check.mjs`; confirm the new assertion fails because the child continues running.
- [x] **Step 3: Add failing tests** for cancelling an occupied HyperFrames slot, an in-flight OpenAI-compatible request, a Claude child, and `rewriteScript` with an already-aborted signal; assert each rejects with `AbortError`.
- [x] **Step 4: Run** `node --test server/test/youtube-cancellation-check.mjs`; confirm all new assertions fail on the current implementation.
- [x] **Step 5: Add signal handling** to `acquireSlot`, `run`, and `runHF` in `engine/lib.mjs`, and to `runClaude` in `generator/claude.mjs`; remove abort listeners on process close.
- [x] **Step 6: Propagate `signal`** through `llm.message`, Anthropic `messages.create/stream`, OpenAI-compatible `postJSON`, `viaApi`, and `viaClaude` in `generator/llm.mjs` and `generator/rewrite.mjs`; rethrow aborts instead of provider error conversion or fallback.
- [x] **Step 7: Run** `node --test server/test/youtube-cancellation-check.mjs server/test/llm-check.mjs`; confirm all cancellation tests pass.

### Task 2: Propagate Cancellation Through Video Generation

**Files:**
- Modify: `generator/api.mjs`
- Modify: `generator/jobs.mjs`
- Modify: `engine/preview.mjs`
- Modify: `engine/render.mjs`
- Modify: `engine/fontcheck.mjs`
- Modify: `engine/audio/mix.mjs`
- Modify: `engine/audio/voice.mjs`
- Test: `server/test/youtube-cancellation-check.mjs`

**Interfaces:**
- `runJob(id, { force, signal })` and `renderJob(id, { signal, ...options })` pass cancellation through generation, preview, render, and audio stages.
- `preview(sceneDir, outFile, log, { signal, ...options })` and `render(sceneDir, outFile, { signal, ...options })` stop child operations on abort.
- `runApi(job, dir, prompt, log, saveUsage, { signal })` passes the signal to each LLM call and preview.
- An aborted `runJob` persists status `cancelled` and does not overwrite that status with `error` or `done`.

- [x] **Step 1: Write a failing test** named `runJob persists cancellation instead of completing an aborted job`; create a YouTube-style job, abort before an external request, and assert status `cancelled`.
- [x] **Step 2: Run** `node --test server/test/youtube-cancellation-check.mjs`; confirm it fails because `runJob` has no cancellation path.
- [x] **Step 3: Add `signal` to `runJob` and `renderJob`**, check aborts between stages, and add `cancelled` to the exported `STATUS` values in `generator/jobs.mjs`.
- [x] **Step 4: Propagate the signal** through `runApi`, `preview`, `render`, font checks, audio synthesis/mixing, and their child-process calls.
- [x] **Step 5: Run** `node --test server/test/youtube-cancellation-check.mjs`; verify an aborted job remains cancelled and never reaches `done`.

### Task 3: Serialize YouTube Queue Starts and Add Cancel API

**Files:**
- Create: `server/youtube-queue-worker.mjs`
- Modify: `server/youtube.mjs`
- Modify: `server/youtube-http.mjs`
- Test: `server/test/youtube-http-check.mjs`

**Interfaces:**
- `createYouTubeGenerationWorker({ listQueue, updateItem, generateItem })` returns `enqueue(id)`, `cancel(id)`, and `isActive()`.
- `generateItem(item, { signal })` receives the worker's abort signal and resolves with the generated item data.
- `POST /api/youtube/queue/:id/generate` submits the item to the shared worker; duplicate submissions are idempotent.
- `POST /api/youtube/queue/:id/cancel` aborts active work or removes a waiting item from the worker and persists status `cancelled`.
- Queue statuses include `waiting` and `cancelled`; `DELETE` must not silently remove active work.

- [x] **Step 1: Write failing worker tests** named `YouTube generation worker runs only one item at a time`, `duplicate item starts are idempotent`, and `cancelling active and waiting items persists cancelled status`.
- [x] **Step 2: Run** `node --test server/test/youtube-http-check.mjs`; confirm these assertions fail before the worker exists.
- [x] **Step 3: Implement** `createYouTubeGenerationWorker` as a FIFO worker with one active controller, duplicate suppression, cancellation, and cleanup after success/error/cancel.
- [x] **Step 4: Route both manual and scheduled generation through the worker** in `server/youtube-http.mjs`; do not consume a scheduler slot unless the item is accepted by the worker.
- [x] **Step 5: Recover persisted states at startup** in `server/youtube.mjs`/`server/youtube-http.mjs`: convert orphaned `generating` items to `error` with an interruption message and orphaned `waiting` items back to `queued`.
- [x] **Step 6: Add route tests** for cancel response, rejecting deletion of active items, scheduler/manual use of the same worker, and startup recovery; run `node --test server/test/youtube-http-check.mjs`.

### Task 4: Expose Waiting and Cancel Actions in the UI

**Files:**
- Modify: `server/public/youtube-panel.js`
- Modify: `server/public/i18n.js`
- Test: `server/test/youtube-panel-check.mjs`

**Interfaces:**
- Queue rows with status `waiting` show a waiting badge and Cancel action.
- Rows with status `generating` show a Cancel action instead of only a generating badge.
- Cancel sends `POST /api/youtube/queue/:id/cancel`, then refreshes the queue; cancelled rows remain visible and can still be deleted.
- New dynamic UI text has English and Bahasa Indonesia translations.

- [x] **Step 1: Write failing panel tests** named `waiting and generating queue rows expose localized cancel actions` and `cancelling a queue item calls the cancel API and refreshes the queue`.
- [x] **Step 2: Run** `node --test server/test/youtube-panel-check.mjs`; confirm the new assertions fail on the current panel.
- [x] **Step 3: Add the waiting, cancelled, and cancel-action translations** to both existing locales and render Cancel for waiting/generating rows.
- [x] **Step 4: Implement the panel cancel request** and keep Delete as a separate action after cancellation.
- [x] **Step 5: Run** `node --test server/test/youtube-panel-check.mjs`; verify both locales show the correct actions and status copy.

### Task 5: Verify the End-to-End Queue Behavior

**Files:**
- Test: `server/test/youtube-check.mjs`
- Test: `server/test/youtube-http-check.mjs`
- Test: `server/test/youtube-panel-check.mjs`
- Test: `server/test/youtube-presets-check.mjs`
- Test: `server/test/youtube-cancellation-check.mjs`

- [x] **Step 1: Run the YouTube regression suite** with `node --test server/test/youtube-check.mjs server/test/youtube-http-check.mjs server/test/youtube-panel-check.mjs server/test/youtube-presets-check.mjs server/test/youtube-cancellation-check.mjs`.
- [x] **Step 2: Run `node --check`** on changed `.mjs` and `.js` files and CRLF-aware `git diff --check`; syntax checks pass for 19 changed JS files.
- [ ] **Step 3: Smoke-test the local YouTube Manager**: queue two topics, confirm only one is generating while the other waits, cancel the active item, and confirm the second proceeds. Not run: this requires a configured external AI provider; equivalent queue, cancellation, and UI behavior is covered by automated tests.
