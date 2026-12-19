# YouTube Manager English Localization Design

## Intent

Make the YouTube Manager screen consistent when the existing app language is English. The current panel mixes Indonesian and Bahasa Indonesia copy, and its template selector shows Bahasa Indonesia names even though English names already exist.

## Goals

- Localize all visible YouTube Manager controls and status text through the existing English/Vietnamese UI dictionaries.
- Show each built-in template's English name and category when English is selected.
- Show localized template names in queued-video cards where the catalog has a matching entry.
- Preserve the current Bahasa Indonesia UI option and existing preset, queue, scheduling, and OAuth behavior.

## Non-goals

- Add Indonesian as a new application locale.
- Translate template AI guidance files or change the language of generated video text.
- Translate source comments, developer documentation, or user-provided content.
- Change YouTube API, preset storage, scheduler, OAuth, or upload behavior.

## Approaches

1. **Reuse the existing English locale for YouTube Manager and template display (selected).** Add English/Vietnamese dictionary entries for the panel and select existing `name_en` metadata when English is active. This fixes the visible inconsistency while preserving the generator's separate guidance-language behavior.
2. **Add Indonesian across the application UI and template metadata.** This would require translating the broad UI dictionary and all user-visible panels, not just YouTube Manager.
3. **Translate every template AI guide and extend generation-language handling.** This is the most complete template localization, but it affects prompts and generated videos across 163 built-in templates.

Approach 1 is the smallest reliable change: the application already has English UI strings and all 163 catalog entries have English names. The current YouTube dropdown bypasses those fields.

## Design

- Add `data-i18n`, placeholder, and accessibility-label keys to the YouTube Manager markup.
- Replace hard-coded Indonesian/Vietnamese panel messages with `window.I18N` translation keys.
- Use `name_en` for built-in templates while the UI locale is English; preserve the current Bahasa Indonesia name otherwise.
- Use the localized catalog name in queued-video cards when available, retaining a safe fallback for missing or external template metadata.
- Keep OAuth errors and server behavior surfaced as they are today; do not silently replace API failures.

## Verification

- Extend the YouTube panel VM tests to verify English labels and template names.
- Run all targeted YouTube tests and JavaScript syntax checks.
- Use a browser smoke test with English selected to verify the YouTube panel and its template list are consistently English.
