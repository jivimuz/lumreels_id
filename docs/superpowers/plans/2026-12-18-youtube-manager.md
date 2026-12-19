# YouTube Manager Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a YouTube Manager module and navigation tab to LumReels, enabling users to connect a YouTube channel via OAuth, queue topics with selected templates, generate AI scripts/metadata and video files, and upload videos as private for review and manual publishing.

**Architecture:** Add a new server module for YouTube OAuth and Data API resumable upload (`server/youtube-http.mjs`), add a UI panel (`server/public/youtube-panel.js` and CSS/HTML updates), and extend the studio layout and router to support the new tab and workflow while reusing LumReels' existing generator and render queue.

**Tech Stack:** Node.js HTTP server, Google OAuth2 / YouTube Data API v3, vanilla JS web client, file-backed queue storage.

**Spec:** [docs/superpowers/specs/2026-12-18-youtube-manager-design.md](/Users/jivimuz/Codes/tools/lumreels/docs/superpowers/specs/2026-12-18-youtube-manager-design.md)

## Global Constraints

- Use the minimum OAuth scopes needed to upload and manage videos created by this app (`https://www.googleapis.com/auth/youtube.upload`, `https://www.googleapis.com/auth/youtube.readonly`).
- Never log access tokens, refresh tokens, or client secrets.
- Keep created generator jobs linked to YouTube queue items so failed uploads can reuse rendered `out.mp4` files.
- Default uploaded videos to private status; require explicit user action to publish.
- Respect local app security conventions (Origin checks, host headers, JSON body parsing limits).

## Review Focus

1. **OAuth token revocation or expiration mid-queue:** The app should surface an actionable error prompt without crashing or making videos public.
2. **Quota limits or file size rejections from YouTube API:** Handled as explicit queue states with retry options.
3. **Simultaneous background generation and upload:** Ensure multiple items in the queue execute reliably without interfering with existing generator jobs.
4. **Invalid or missing Google client ID / secret configuration:** Clear instructions to configure credentials without crashing server startup.
5. **Special characters and length limits in AI-generated titles/descriptions:** Properly sanitized before sending to YouTube Data API.

---

### Task 1: YouTube Manager Storage & State Backend

**Files:**
- Create: `server/youtube.mjs`
- Test: `server/test/youtube-check.mjs`

**Interfaces:**
- Consumes: LumReels configuration and job system.
- Produces: `getYouTubeConfig()`, `saveYouTubeConfig(cfg)`, `listYouTubeQueue()`, `createYouTubeQueueItem(input)`, `updateYouTubeQueueItem(id, patch)`, `removeYouTubeQueueItem(id)`.

- [ ] **Step 1: Write failing test for YouTube queue storage and config**

```javascript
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/youtube-check.mjs`
Expected: FAIL because `server/youtube.mjs` does not exist.

- [ ] **Step 3: Implement `server/youtube.mjs`**

Implement store initialization, JSON persistence in a dedicated folder (e.g. `data/youtube`), and queue helpers.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/youtube-check.mjs`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add server/youtube.mjs server/test/youtube-check.mjs
git commit -m "feat: add youtube manager backend storage and queue helpers"
```

---

### Task 2: YouTube OAuth & Upload HTTP API Routes

**Files:**
- Create: `server/youtube-http.mjs`
- Modify: `server/server.mjs:250-300`
- Test: `server/test/youtube-http-check.mjs`

**Interfaces:**
- Consumes: `server/youtube.mjs`, generator jobs.
- Produces: HTTP endpoints for OAuth auth URL redirect, callback exchange, queue management, generation trigger, upload trigger, and publish action.

- [ ] **Step 1: Write failing test for YouTube HTTP routes**

```javascript
import test from 'node:test';
import assert from 'node:assert';
// test route handler logic or mock fetch for YouTube API
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/youtube-http-check.mjs`
Expected: FAIL

- [ ] **Step 3: Implement `server/youtube-http.mjs` and wire into `server/server.mjs`**

Handle OAuth callback, token persistence, script generation using the active AI model, job triggering, and YouTube Data API v3 resumable upload.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/youtube-http-check.mjs`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add server/youtube-http.mjs server/test/youtube-http-check.mjs server/server.mjs
git commit -m "feat: add youtube oauth and upload api routes"
```

---

### Task 3: YouTube Manager UI Panel & Navigation Tab

**Files:**
- Create: `server/public/youtube-panel.js`, `server/public/youtube-panel.css`
- Modify: `server/public/index.html`, `server/public/app.js`, `server/public/style.css`

**Interfaces:**
- Consumes: `/api/youtube/*` endpoints.
- Produces: YouTube Manager tab UI with channel connection status, template picker, queue editor, and review/publish controls.

- [ ] **Step 1: Add HTML tab and panel structure in `server/public/index.html`**

Add navigation tab button and panel container.

- [ ] **Step 2: Implement frontend logic in `server/public/youtube-panel.js` and styling in `server/public/youtube-panel.css`**

Support channel connect button, template selector, queue item addition, status polling, and review/publish actions.

- [ ] **Step 3: Wire panel initialization in `server/public/app.js` and verify build/start**

Run: `npm start` (brief smoke test or check startup)
Expected: Server starts cleanly on port without syntax errors.

- [ ] **Step 4: Commit**

```bash
git add server/public/youtube-panel.js server/public/youtube-panel.css server/public/index.html server/public/app.js server/public/style.css
git commit -m "feat: add youtube manager UI panel and navigation tab"
```

---

### Task 4: Verification and Final Polish

**Files:**
- Modify: `docs/PUBLISH-MCP.md` or other docs if needed (optional)

**Interfaces:**
- Consumes: All components.
- Produces: Verified working YouTube Manager module.

- [ ] **Step 1: Run test suites across server and edit**

Run: `node --test server/test/*.mjs edit/test/*.mjs`
Expected: All tests pass.

- [ ] **Step 2: Commit**

```bash
git add -A
git commit -m "feat: complete youtube manager module implementation and verification"
```
