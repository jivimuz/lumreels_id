# YouTube Manager English Localization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the YouTube Manager and its template names consistently English when the existing English UI locale is selected.

**Architecture:** Reuse the current `window.I18N` English/Vietnamese dictionaries instead of adding a locale. Move static YouTube Manager copy into `data-i18n` keys, route dynamic panel text through the same dictionaries, and select existing English template catalog fields when English is active.

**Tech Stack:** Vanilla JavaScript, existing `server/public/i18n.js`, local Node.js VM tests, browser smoke test.

**Spec:** [docs/superpowers/specs/2026-12-19-youtube-manager-english-localization-design.md](../specs/2026-12-19-youtube-manager-english-localization-design.md)

## Global Constraints

- Keep the existing English/Vietnamese locale values and stored preferences.
- Keep YouTube presets, OAuth, scheduling, queue, and upload behavior unchanged.
- Do not translate AI guidance files or alter generated-video language behavior.
- Do not add dependencies.

## Review Focus

- English must never show Bahasa Indonesia/Indonesian hard-coded YouTube labels; test rendered dynamic states and static markup.
- All 163 built-in templates have an English name; verify the YouTube selector uses that field and preserves the selected template.
- Switching locale after data loads must update dynamic template labels and queue actions; test the language-change event.
- External or user templates may lack `name_en`; test that they still render their original name safely.
- Server API errors should remain visible and pass through the existing `I18N.srv` translator when available; test an error path.

---

### Task 1: Localize YouTube Manager Markup

**Files:**
- Modify: `server/public/index.html`
- Modify: `server/public/i18n.js`
- Test: `server/test/youtube-panel-check.mjs`

**Interfaces:**
- Consumes: Existing `data-i18n`, `data-i18n-placeholder`, `data-i18n-aria`, and `window.I18N` conventions.
- Produces: English and Bahasa Indonesia dictionary keys for all static YouTube Manager labels, descriptions, placeholders, and accessible names.

- [x] **Step 1: Write a failing markup test** named `YouTube Manager navigation and static copy use existing i18n keys`; assert that visible text, placeholders, and aria labels in the YouTube tab and `#youtubeTab` have the appropriate `data-i18n*` attribute.
- [x] **Step 2: Run the panel test** with `node --test server/test/youtube-panel-check.mjs`; confirm it fails on the current hard-coded YouTube markup.
- [x] **Step 3: Add dictionary keys** to both existing locale tables in `server/public/i18n.js`, and apply them to static labels in `server/public/index.html`.
- [x] **Step 4: Run the panel test** and confirm static copy is covered by the existing locale system.

### Task 2: Localize Dynamic YouTube Panel Text and Template Names

**Files:**
- Modify: `server/public/youtube-panel.js`
- Modify: `server/public/i18n.js`
- Test: `server/test/youtube-panel-check.mjs`

**Interfaces:**
- Consumes: Task 1 dictionary keys and the `/api/templates` fields `name`, `name_en`, and `category`.
- Produces: Dynamic panel text using `window.I18N.t`, English built-in template names in English mode, and safe original-name fallback.

- [x] **Step 1: Write failing VM tests** for English template names, missing-English fallback, English queue actions/statuses, and re-rendering after `lumreels:lang`.
- [x] **Step 2: Run** `node --test server/test/youtube-panel-check.mjs`; confirm the new assertions fail on hard-coded Indonesian/Vietnamese text and template names.
- [x] **Step 3: Add the dynamic-copy dictionary keys** to both locales in `i18n.js`, then add a localized text helper in `youtube-panel.js` and render template/queue names from the active locale.
- [x] **Step 4: Pass server-provided errors through `window.I18N.srv` when available**, preserving the original error text when no translation exists.
- [x] **Step 5: Run all YouTube tests** with `node --test server/test/youtube-check.mjs server/test/youtube-presets-check.mjs server/test/youtube-http-check.mjs server/test/youtube-panel-check.mjs`.
- [x] **Step 6: Run `node --check` on changed JavaScript and smoke-test English selection, presets, schedule times, and queue controls in the browser.**
