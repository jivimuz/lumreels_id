# YouTube OAuth Callback Port Implementation Plan

> **For agentic workers:** Follow this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ensure the YouTube OAuth callback uses the actual LumReels server port and show the exact URI in settings.

**Architecture:** `server/server.mjs` will build the callback URI from its configured `PORT` and pass it to the YouTube route handler. The handler will use that value for both the OAuth authorization URL and token exchange, return it from the config endpoint, and the panel will render it.

**Tech Stack:** Node.js ES modules, built-in `node:test`, browser DOM.

**Spec:** [2026-12-19-youtube-oauth-callback-design.md](../specs/2026-12-19-youtube-oauth-callback-design.md)

## Global Constraints

- Use the configured server port as the authoritative callback port.
- Use the identical callback URI in the authorization request and authorization-code exchange.
- Display the runtime callback URI in YouTube Manager; Google Cloud requires an exact URI match.
- Keep OAuth scopes, token storage, and the rest of the callback flow unchanged.

## Review Focus

- Non-default `PORT`: auth URL must not silently fall back to 3000; verify with a 4400 callback URI.
- Token exchange: callback `redirect_uri` must exactly equal the URI used to authorize.
- Settings UI: the displayed callback URI must come from runtime config, not hard-coded HTML.

---

### Task 1: Use and Display the Configured YouTube OAuth Callback URI

**Files:**
- Modify: `server/server.mjs`
- Modify: `server/youtube-http.mjs`
- Modify: `server/public/index.html`
- Modify: `server/public/youtube-panel.js`
- Test: `server/test/youtube-http-check.mjs`
- Test: `server/test/youtube-panel-check.mjs`

**Interfaces:**
- `server.mjs` passes `redirectUri: \`http://localhost:${PORT}/api/youtube/callback\`` to `handleYouTubeRoute`.
- `handleYouTubeRoute(req, res, path, url, { send, readBody, redirectUri })` uses the injected URI for both OAuth steps and returns it from `GET /api/youtube/config`.
- `renderYouTubeConfig()` renders the returned `redirectUri` into `#ytRedirectUri`.

- [x] **Step 1: Write failing route tests** that configure `redirectUri` as `http://localhost:4400/api/youtube/callback`, then assert that the config response, parsed `redirect_uri` in `/api/youtube/auth-url`, and the token exchange body all contain that exact value.
- [x] **Step 2: Run** `node --test server/test/youtube-http-check.mjs`; confirmed the new assertions fail because the route falls back to port 3000.
- [x] **Step 3: Write a failing panel test** asserting the callback URI from `/api/youtube/config` is rendered in `#ytRedirectUri`, rather than the old hard-coded value.
- [x] **Step 4: Run** `node --test server/test/youtube-panel-check.mjs`; confirmed the new assertion fails before the UI change.
- [x] **Step 5: Pass the URI derived from `PORT` into the YouTube handler**, then use it consistently in the handler's config response, authorization URL, and token exchange.
- [x] **Step 6: Replace the static callback URI in `server/public/index.html` with `#ytRedirectUri` and render the config value in `renderYouTubeConfig()`.
- [x] **Step 7: Run** `node --test server/test/youtube-http-check.mjs server/test/youtube-panel-check.mjs`; all 31 targeted tests passed.
- [x] **Step 8: Run** `node --check server/server.mjs && node --check server/youtube-http.mjs && node --check server/public/youtube-panel.js`, then `git -c core.whitespace=cr-at-eol diff --check`; all passed.
