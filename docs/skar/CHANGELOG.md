# Skar implementation changelog

## Unreleased — 2026-12-06

### Hands-free wake recovery

- Recover the offline wake listener in-process after microphone/recorder errors, with bounded 1/2/4-second retries and a one-minute stable-listening reset. Repeated errors stop after three retries rather than looping indefinitely.
- Prevent duplicate recovery timers, cancel retries on explicit disable or successful wake handoff, and expose retrying state plus a user-initiated restart control in Assistant settings.
- Added JVM policy tests. Android native tests, web tests, lint, TypeScript and optimized Next build pass. Physical wake behavior still requires a connected Android device.

### Local timetable document import

- Added a timetable attachment button for JPEG, PNG, WebP and PDF files in Skar chat. Local magic-byte checks reject disguised formats; limits are 15 MB per file, 8 pages per PDF and 40,000 extracted characters.
- PDF text layers are extracted locally in both web and Android clients. Image-only PDF pages and screenshots use the bundled English Google ML Kit OCR on Android. The website clearly directs scanned-file users to the Android app and never uploads their image as a fallback.
- The chat API accepts extracted text separately from the 5,000-character typed prompt, validates its name and size, includes the document in the workflow fingerprint, and does not persist the raw extracted text. Imported text is passed as untrusted data; raw files never leave the device.
- OCR/PDF extraction feeds the existing timetable parsers, conflict rechecks, approval and batch-undo path. Real-file recognition quality, Android device behavior, and the complete approval/undo journey remain to be verified.
- Added tests for file signatures/limits, web privacy behavior, and imported-text request validation.

### 2026-12-06 resumed work

- Added a Fam-context-only `propose_fam_invite` capability. It prepares a username-specific proposal and requires a separate user button action to send; the existing endpoint rechecks owner/admin authorization and current membership.
- Added `propose_fam_goal` for exact Fam goal descriptions and numeric targets. Skar only builds the preview; a separate user action submits it to the existing authenticated route, which rechecks membership, and Fam voting is still required before activation.
- Added `propose_fam_goal_vote` for approve/oppose votes on an exact proposed goal. Fam reads now include bounded open/active goals and the current user's vote; the chat confirmation calls the existing membership-checked vote route, which can activate a goal under its current threshold.
- Added `propose_fam_challenge` using an exact opponent selected from bounded Fam member data. Chat shows the Fam, opponent, metric and target, then submits only after explicit confirmation; uncertain results require checking Fam challenges before retrying.
- Added bounded read access to incoming pending Fam challenges and `propose_fam_challenge_response`. Skar previews the exact challenge and accept/decline choice; a separate confirmation calls the authenticated response endpoint, which checks recipient and pending status.
- Added coverage for username validation, Fam context gating, and machine-readable capability inventory parity. Updated the capability matrix, security notes, current-state guide, and implementation status to distinguish the invitation feature from still-unavailable Fam membership/role/goal mutations.
- Verification: 142 tests, full TypeScript check, ESLint, optimized Next build, mobile bundle/Capacitor sync, and Android debug assembly pass. Current debug APK is 124,028,677 bytes, SHA-256 `02e8f64c08985df778e523f8f5cac3042db6f80cb952342db5950ef2a79ff146`. No device, live provider, authenticated Fam route integration, production DB, signed release or deployment was used.

### 2026-12-06 follow-up

- Added a bounded local ICS timetable parser for timed one-off events and simple weekly IANA-time-zone recurrences. The raw calendar block is removed before online model submission; normalized event fields are exposed to the existing preview and approval path. Calendar-only requests receive schedule/task context.
- Rejects multiple pasted calendar blocks, all-day events, contradictory time-zone syntax, bounded/complex recurrence rules, exceptions, and DST gaps/folds rather than guessing. Limits are 50 KB and 60 periods.
- Verification: 120 JS/TS tests, full lint, typecheck, optimized web build, mobile bundle, Prisma schema validation, all 25 clean-database migrations, transaction integration, and forced Android unit/debug build pass. Seven focused ICS tests pass. Current debug APK fingerprint and remaining conditional release gates are in `TEST_REPORT.md` and `IMPLEMENTATION_STATUS.md`.

- Updated in-app speech endpointing: meaningful speech uses a 2-second quiet window; filler/noise-only transcripts receive up to 5 seconds of recovery and are not sent as commands. This is heuristic endpointing, not calibrated ASR confidence.
- Added task-scoped online search/filter/sort across Today, Tomorrow, Habits, Backlog, Overdue and all tasks, with status/tier/category filters, deterministic sort choices, account scoping and a 20-result cap. The tool is withheld on non-task turns.

- Added chat-based routine drafting: Skar validates a bounded routine against the existing safe capability allowlist, presents the steps, and saves only after the user selects **Save routine**. Drafting cannot execute the routine.
- Added user-confirmed recovery for failed or partially committed saved routines. Recovery reuses the original run/request identity, reconciles interrupted running steps against action receipts, skips completed steps, retries only failed steps without action receipts, and blocks uncertain outcomes or pending approvals.
- Added compare-and-set retry and receipt-replay refusal integration coverage; routine history now exposes “Review and resume” for eligible same-version runs and keeps IDs across client transport failures.
- Added an explicit OpenRouter model probe for plain chat, strict tool calls, tool-result follow-up, and streaming. It sends only synthetic data, is rate-limited, exposes sanitized checks, and warns that provider quota or credits may be consumed.
- Added account-persisted weekly planning availability with per-weekday time windows, dated holiday/replacement windows, overnight intervals, and DST-safe expansion. The assistant settings editor configures it, and schedule previews plus apply-time revalidation use the server-stored profile.
- Added explicit weekly reminder phrases for one or multiple weekdays, persisted recurrence and per-device notification ID sets, native schedules for each selected weekday, matching/idempotency checks and readable recurrence labels in assistant chat. Cancellation clears all notification IDs for that device.
- Added a default-off, persisted per-account online AI consent setting.
- Required a configured OpenRouter connection to enable online model requests; removing the key turns the setting off.
- Limited assistant context/history to the current data categories and removed user identity fields from scene responses.
- Added stable metadata and recursive schema validation for the current online tool set.
- Propagated request cancellation through provider requests and pre-mutation checks; cancellation during an executing database operation remains best effort.
- Made direct online task creation/completion and their assistant audit/undo rows commit in one account-scoped task transaction.
- Added API-boundary byte, current-message, and history validation before provider dispatch.
- Added request IDs and durable argument-fingerprinted receipts for direct online task creation/completion; exact retries replay the original logged result and mismatched ID reuse is rejected.
- Added explicit one-time Android local reminders with notification permission checks, authenticated account-scoped records, per-device scheduling receipts, chat listing/cancellation, and honest OS-delivery caveats. Reusing an idempotency request ID with changed reminder details is rejected; cancelling without a receipt for the current device no longer marks the account reminder cancelled.
- Added default-off, account-scoped explicit preference memory with scope-limited provider injection and edit/delete controls.
- Added deterministic schedule previews across up to fourteen local-date availability windows, including existing fixed commitments and recurring weekly blocks with timezone/DST-aware expansion; apply-time checks reject changed conflicts and all changes still require the normal approval UI.
- Revalidated scheduled task ownership/state, exact duration, due time, fixed events, recurring commitments, and overlap inside the user-locked approval transaction to catch conflicts introduced after preview.
- Made provider bounds explicit: three follow-up rounds and a maximum of eight tool calls per turn; an oversized returned batch is rejected before any call in that batch executes.
- Corrected provider guidance to describe the actual Android-only, permission-gated, one-time local reminder flow and to require preview plus explicit approval for schedule changes.
- Added multi-day scheduling, recurring-weekly, DST, deadline and provider-budget tests; full suite now has 67 passing tests.
- Added durable account-scoped online assistant turn records and ordered tool-step states, request fingerprints, receipt linking, approval commit linkage, and a status lookup that reconciles stale unknown outcomes from saved action logs.
- Added workflow tests for canonical fingerprints, allowed state transitions, approval proposals, committed actions, partial outcomes, and failures; the suite now has 70 passing tests.
- Added account-scoped typed routines with constrained capabilities, confirmed previews/runs, immutable saved versions, duplicate/edit/enable/disable/soft-delete controls, retained run history, deleted-name reuse, idempotent workflow-linked execution, stale-run reconciliation from saved receipts, and input byte limits. Routine actions are limited to scoped reads and task creation; multi-turn refinement, selective undo, settings/device actions and proactive triggers remain unsupported.
- Added routine policy tests and PostgreSQL persistence checks; current unit suite has 75 passing tests, and a fresh disposable database accepted all 22 migrations and the updated routine partial unique index.
- Expanded offline mobile focus voice phrases and added a local timer status/remaining-time query that reads the same running, paused, complete or idle state shown by the Focus screen. No model/network call is needed; physical-device validation remains pending.
- Android wake recognition now passes a command spoken immediately after “Skar” into the assistant in one breath, while a wake-only phrase retains the interactive spoken prompt. Prefix extraction has three JVM unit tests; end-to-end microphone accuracy still needs a physical-device run.
- Added baseline, architecture, partial capability inventory, privacy/security, migration, user, Android validation and test evidence documents.
- Added an explicit deterministic offline command to list recurring habits separately from daily task instances; parser tests cover common phrasing and reject chained mutations.
- Added a bounded, user-scoped online task search with typed list/status/tier/category filters, sorting and explicit truncation metadata; it is only exposed when task context is requested.
- Updated the adaptive speech endpoint to retain listening through filler/noise-only hesitation while ignoring filler-only transcripts as commands.
- Added offline assistant inspection of the task sync outbox, including affected titles and conflict/rejection status without retrying or exposing raw error details.
- Added device-local exact-catalog theme selection from assistant chat, with the existing theme transition and persisted preference.
- Added bounded offline search over cached tasks, habits, and backlog by title, description, venue, or category; results are read-only, open-only, and capped at eight matches.
- Added offline recurring-habit creation for daily, named weekday, and weekend schedules using the existing task/outbox flow.
- Added explicit offline assistant toggles for wallpaper visibility and character animations.
- Added Android notification actions for reminder tap, Dismiss, and Snooze 10 min. Action receipts are account-scoped and monotonic; offline receipts queue locally and retry on app resume/connectivity. Reminder history displays the last recorded action. Receipt state does not certify OS delivery.
- Rebuilt and verified the current Android debug artifact after the reminder-action work: 108 JavaScript/TypeScript tests, typecheck, lint, Prisma schema validation, optimized web build, mobile bundle, and Android unit/debug APK build pass. Artifact SHA-256 is recorded in `TEST_REPORT.md`.

No commit, push, release tag, signed APK, or deployment is recorded by this changelog yet.
