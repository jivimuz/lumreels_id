# YouTube Presets and Scheduling — Design

## Intent

Make YouTube Manager reusable and hands-off for queued topics: save named video presets, choose daily generation times, and upload completed videos through the already-connected YouTube account.

## Goals

- Save named presets containing an existing LumReels template, format, and duration.
- Apply a saved preset when adding a topic to the YouTube queue.
- Let the user opt in to automatic processing and configure one or more daily times.
- At each configured time, start at most one already-queued topic; do not invent topics.
- Automatically upload completed videos as private, preserving explicit manual publishing.

## Non-goals

- Autonomous topic discovery or generation of topics.
- Public publishing without an explicit user action.
- Cloud storage, a database migration, or a scheduler that runs while LumReels is stopped.

## Constraints

- Follow the existing local JSON storage and native HTTP server patterns.
- Keep OAuth credentials and tokens in user-local configuration; do not log them.
- Refresh expiring Google access tokens from the stored offline refresh token before uploads.
- Keep the local `data/youtube/` directory out of version control; enabling automation requires a connected YouTube account.
- Use the server machine's local timezone. The server must be running at the configured time.
- Reuse existing templates, generator jobs, OAuth connection, and upload workflow.

## Approaches

1. **Named JSON presets plus configured queue times (recommended).** Store reusable video settings and scheduler state alongside the existing YouTube JSON files. This fits LumReels' local, file-backed architecture and avoids duplicating the template catalog.
2. **Database-backed presets and schedules.** This adds migration and operating requirements to a local app without a current database layer.
3. **Use only the built-in template catalog.** The catalog already exists, but it does not save a user's combination of template, format, and duration for repeated use.

Proceed with option 1: a preset stores a name, existing `templateId`, format, and duration. Schedule times are account-level settings, normalized to unique sorted `HH:MM` values; each time can consume one queued topic. If no topic is waiting, that time does nothing. The user can save times before connecting, but cannot enable automation without a connected account. Upload remains automatic and private; public publishing remains manual.
