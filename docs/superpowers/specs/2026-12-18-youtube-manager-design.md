# YouTube Manager — Design

## Intent

Add a separate YouTube Manager menu to LumReels so a user can choose one
existing template, create videos from individual topics, and carry each video
through generation, rendering, and YouTube upload. The goal is to automate the
repetitive pipeline without replacing the existing template studio.

## Goals

- Add a distinct top-level YouTube Manager tab.
- Connect a YouTube channel through OAuth and keep credentials out of the repo.
- Let the user choose one template and configure each queued video's topic,
  format (Shorts or regular video), and duration.
- Generate a script and editable YouTube title/description from each topic
  before passing its content into video generation.
- Reuse LumReels' existing generation, render, template, and job mechanisms.
- Automatically upload completed videos as private; provide a deliberate
  review/publish step so unfinished content is not made public by default.
- Show per-video progress, errors, uploaded links, and retryable upload status.

## Non-goals

- Discovering topics or generating a content calendar without user-provided
  topics.
- Channel analytics, comment management, playlists, or thumbnail design.
- Replacing or changing the existing "Buat dari template" flow.
- Automatically making videos public without an explicit user action.

## Constraints and current state

- LumReels is a Node.js local web application with a native HTTP server and a
  file-backed generator job system.
- `/api/templates` exposes built-in and pack templates. `/api/jobs` creates
  generation jobs, and the current job pipeline writes and renders `out.mp4`.
- The existing studio already supports template selection, video duration,
  output aspect ratio, and scheduled generation.
- There is no YouTube upload/OAuth implementation yet. YouTube API access
  requires a user-configured Google OAuth client and consent for the channel.
- Keep OAuth tokens and client secrets in user-local configuration, never in
  source-controlled files or logs.

## Approaches

1. **Separate orchestration tab using existing jobs (recommended).** Add a
   YouTube Manager tab and focused APIs for channel connection, queue state,
   upload, and publish. Reuse the current template catalog and render pipeline.
   This keeps existing behavior and output generation intact while adding the
   missing upload workflow.
2. **Independent YouTube generation pipeline.** Create separate template,
   generation, rendering, and upload logic. This isolates the feature, but
   duplicates the most mature parts of LumReels and risks behavior drift.
3. **Upload controls in the current studio.** Add YouTube settings to existing
   creation forms and results. This is the smallest change but does not provide
   the separate menu and queue-oriented workflow requested.

The recommended approach is option 1: a distinct experience, with shared
generation/rendering and a YouTube-specific state machine.

## Proposed workflow

1. Open YouTube Manager and connect a channel using the user's Google OAuth
   client configuration.
2. Select exactly one existing template for the queue.
3. Add one or more short topics. Each queued video has its own format and
   duration: Shorts use vertical output and are capped at 3 minutes; regular
   videos use landscape output.
4. Start generation. For each topic, the configured AI provider writes a
   script and editable YouTube title/description, then LumReels creates a
   normal generator job using the selected template and renders it. Use the
   current generator's supported maximum duration for regular videos.
5. Upload the finished video as private through YouTube Data API.
6. Review the result in the module; explicitly publish it or leave it private.

The first version uses user-provided topics as inputs, with an AI-generated
script as an intermediate output. Autonomous topic discovery is out of scope.
The current generator's supported duration limits apply unless expanded in a
separately approved design.

## UX sketch

```text
Tabs:  Buat dari template | Edit video Anda | Potong klip panjang | YouTube Manager

YouTube Manager
  Channel: [Connect YouTube]
  Template: [Choose one template]
  Queue:
    Topic               Format       Duration     Status
    [...............]   [Shorts v]   [0:45]       [Generate]
    [...............]   [Video v]    [3:00]       [Generate]
  Completed videos:
    [preview] Title / description       Private · [Review] [Publish]
```

## Security and failure behavior

- Use the minimum OAuth scopes needed to upload and manage videos created by
  this app. Never log access tokens, refresh tokens, or client secrets.
- Use resumable uploads and persist enough state to report failures and retry
  without regenerating the video.
- Treat authorization, quota, upload, and render failures as explicit queue
  states with actionable messages; do not report success until YouTube confirms
  the uploaded video ID.
- Keep each created generator job linked to its YouTube queue item so a failed
  upload can reuse the rendered file.

## Calls left to the builder

- Follow the repository's existing conventions for local configuration,
  persistence, API route modules, localization, and UI tests.
- Keep the manager usable when OAuth is not configured by clearly prompting
  for setup; do not add a credential fallback.
- Choose appropriate default durations within the existing generator limits.
- Add focused tests for queue creation, status transitions, upload failure, and
  private-to-public transition.
