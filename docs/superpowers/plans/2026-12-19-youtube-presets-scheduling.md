# YouTube Presets and Scheduling Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add reusable YouTube video presets and opt-in daily scheduling for queued topics, with automatic private upload.

**Architecture:** Extend the existing file-backed YouTube store with a presets JSON file and persisted scheduler fields. Add validated HTTP APIs and make the worker start at most one queued generation per configured local-time slot while retaining private auto-upload. Extend the existing YouTube Manager panel to save/apply presets and edit schedule times.

**Tech Stack:** Node.js 22+, native HTTP server, vanilla JavaScript, local JSON files, Node's built-in test runner.

**Spec:** [docs/superpowers/specs/2026-12-19-youtube-presets-scheduling-design.md](../specs/2026-12-19-youtube-presets-scheduling-design.md)

## Global Constraints

- Node.js `>=22`; do not add dependencies.
- Keep OAuth tokens and client secrets in user-local configuration; never log them. Refresh expiring access tokens before uploads.
- Keep `data/youtube/` ignored by Git so local OAuth configuration and tokens cannot be committed accidentally.
- Keep automatically uploaded videos private; public publishing remains an explicit user action.
- Interpret configured `HH:MM` schedule times in the server's local timezone; scheduling requires the server to be running.
- Reuse the existing template catalog, queue, generator jobs, and OAuth/upload flow.

## Review Focus

- Invalid schedule values or enabling automation with no times must return a clear client error; test invalid and empty schedules through the API.
- A configured time must not start more than one queued item in the same local date/time slot; test due-slot calculation and persisted slot tracking.
- Presets with blank names, missing template IDs, unsupported formats, or invalid durations must not be stored; test validation and round-trip persistence.
- Deleting or changing a preset must not mutate already-queued work; test that queue items retain their copied generation settings.
- Scheduled work must not publish publicly; preserve the private upload payload and existing explicit publish endpoint behavior.

---

### Task 1: Persist YouTube Presets and Schedule State

**Files:**
- Modify: `server/youtube.mjs`
- Create: `server/test/youtube-presets-check.mjs`

**Interfaces:**
- Consumes: Existing `data/youtube/config.json` and queue helpers.
- Produces: `listYouTubePresets()`, `createYouTubePreset(input)`, `updateYouTubePreset(id, input)`, `removeYouTubePreset(id)`, and `getDueYouTubeScheduleSlot(times, lastSlot, now)`.

- [x] **Step 1: Write failing tests** for preset create/list/update/delete, validation of names/template IDs/formats/durations, persistence under an isolated `LUMREELS_HOME`, and schedule slots that match the local minute only once per day.
- [x] **Step 2: Run the targeted test** with `node --test server/test/youtube-presets-check.mjs`; confirm it fails because the new store/helpers are absent.
- [x] **Step 3: Implement the preset JSON store** beside the existing queue/config files; validate preset fields and add default `schedulerTimes` and `lastSchedulerSlot` config fields.
- [x] **Step 4: Implement due-slot calculation** using local date/time and return the slot key only when the current minute is configured and differs from `lastSlot`.
- [x] **Step 5: Run the targeted test** and confirm all persistence, validation, and slot-boundary assertions pass.

### Task 2: Add Preset APIs and Time-Gated Worker

**Files:**
- Modify: `server/youtube-http.mjs`
- Modify: `server/test/youtube-http-check.mjs`

**Interfaces:**
- Consumes: Task 1 store helpers and existing YouTube queue/OAuth/upload routes.
- Produces: `GET/POST /api/youtube/presets`, `PUT/DELETE /api/youtube/presets/:id`, scheduler settings through `POST /api/youtube/scheduler` with `{ enabled, times }`, and `chooseYouTubeQueueAction(queue, config, now)`.

- [x] **Step 1: Write failing route tests** for preset CRUD, invalid `HH:MM` values, and enabling the scheduler without a configured time.
- [x] **Step 2: Run** `node --test server/test/youtube-http-check.mjs`; confirm the new routes/settings are not supported yet.
- [x] **Step 3: Implement the preset routes and scheduler validation**; normalize times to unique sorted `HH:MM` values and include `schedulerTimes` in the sanitized config response without exposing OAuth tokens or secrets.
- [x] **Step 4: Use `chooseYouTubeQueueAction(queue, config, now)`** to select a generated item for immediate private upload, or one queued item only at a due slot; persist the generation slot before starting work. Unreference the polling timer so importing the route module alone does not keep Node alive; test the action selection and module lifecycle.
- [x] **Step 5: Run the YouTube route and storage tests** and confirm manual generate/upload/publish routes still behave as before.

### Task 3: Add Preset and Schedule Controls to YouTube Manager

**Files:**
- Modify: `server/public/index.html`
- Modify: `server/public/youtube-panel.js`
- Modify: `server/public/youtube-panel.css`
- Modify: `server/public/studio/create.js`
- Create: `server/test/youtube-panel-check.mjs`

**Interfaces:**
- Consumes: Task 2 preset and scheduler APIs.
- Produces: Named-preset controls to save/apply/delete settings, plus an opt-in scheduler toggle with multiple daily `HH:MM` times and visible save/error status.

- [x] **Step 1: Write and run failing panel tests** for applying/updating a preset, persisting a schedule time, unique connect/reconnect IDs, and verify in the browser that the YouTube tab shows its panel.
- [x] **Step 2: Add the preset and schedule controls** to the YouTube Manager markup, retaining the existing topic queue and queue status views.
- [x] **Step 3: Implement panel behavior** to load presets/config, apply preset fields to the queue form, save or delete presets, and persist the enabled state and selected times. Define local `$` and `esc` helpers because `app.js` keeps them inside an IIFE.
- [x] **Step 4: Wire `youtubeTab` into the existing tab switcher** so selecting YouTube Manager shows the panel and stores/restores that tab.
- [x] **Step 5: Add responsive styles** for the preset and time-slot controls, following the current YouTube panel styles.
- [x] **Step 6: Fix the duplicate YouTube connect-button ID** while wiring the existing OAuth action so both setup and reconnect controls work.
- [x] **Step 7: Verify** with `node --test server/test/youtube-panel-check.mjs server/test/youtube-presets-check.mjs server/test/youtube-http-check.mjs`, `node --check` on changed JavaScript files, and a browser smoke test of tab visibility and preset/schedule controls, including reloading a saved YouTube tab.

### Task 4: Protect Local YouTube State and Require a Connected Account

**Files:**
- Modify: `.gitignore`
- Modify: `server/youtube-http.mjs`
- Modify: `server/test/youtube-http-check.mjs`

**Interfaces:**
- Consumes: Existing local YouTube JSON directory and scheduler route.
- Produces: Git-ignored OAuth config/preset state and a scheduler API that rejects enabling without a usable OAuth token.

- [x] **Step 1: Verify the exposure** by confirming the tracked `.gitignore` had no `data/youtube/` rule.
- [x] **Step 2: Add `data/youtube/` to `.gitignore`** and verify `git check-ignore -v data/youtube/config.json data/youtube/presets.json` reports the new rule.
- [x] **Step 3: Write failing API tests** showing automation cannot be enabled without an access token, while times can still be saved disabled.
- [x] **Step 4: Require an access or refresh token when `enabled` is true**; update the valid scheduler test to configure a test token in the isolated store.
- [x] **Step 5: Run all YouTube tests** and confirm the config response still never exposes secrets or tokens.

### Task 5: Keep OAuth Uploads Working for Long-Running Schedules

**Files:**
- Modify: `server/youtube-http.mjs`
- Modify: `server/test/youtube-http-check.mjs`

**Interfaces:**
- Consumes: OAuth access and refresh tokens stored by the existing offline OAuth flow.
- Produces: Uploads that refresh access tokens near expiry and preserve the stored refresh token.

- [x] **Step 1: Write a failing upload test** for an expired access token with a valid refresh token.
- [x] **Step 2: Refresh the access token before manual, scheduled, and publish requests**; persist the updated expiry while retaining the refresh token.
- [x] **Step 3: Run all targeted YouTube tests** and verify private uploads continue to work.
