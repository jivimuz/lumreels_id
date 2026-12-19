# YouTube OAuth Callback Port Design

## Intent

Make YouTube OAuth return to the port where LumReels is actually listening, and show that exact callback URI in YouTube Manager so it can be registered in Google Cloud.

## Root cause

`server/server.mjs` listens on `PORT` (default `4400`), but creates each request URL with a base that omits the port. The YouTube OAuth routes therefore see an empty `url.port` and fall back to `3000`. The running page is at port `4400`, while `/api/youtube/auth-url` currently emits `http://localhost:3000/api/youtube/callback`.

## Goals and constraints

- Use the configured server port as the authoritative callback port.
- Use the identical callback URI in the authorization request and authorization-code exchange.
- Display the runtime callback URI in YouTube Manager; Google Cloud requires an exact URI match.
- Keep OAuth scopes, token storage, and the rest of the callback flow unchanged.

## Approaches

1. **YouTube-specific callback URI (recommended):** Pass the actual callback URI, derived from the server's configured port, into the YouTube route handler. Return it from the public YouTube config endpoint and render it in the settings UI. This confines the change to OAuth and makes the configured value explicit.
2. **Port-aware base URL for all requests:** Include `PORT` in the server's base URL so `url.port` is populated. This is less specific but changes URL semantics for every route.

The user was unavailable to choose an approach and directed us to choose pragmatically; approach 1 is selected because it fixes the root cause with the smallest behavior scope.

## Validation

Add a regression test with a non-default server port. Assert that the displayed/configured URI, authorization URL, and token-exchange request all use the same callback URI. No live Google sign-in is required for the test.

## Remaining user action

After the fix, register the displayed callback URI in the Google Cloud OAuth client configuration. The current runtime's URI is `http://localhost:4400/api/youtube/callback`.
