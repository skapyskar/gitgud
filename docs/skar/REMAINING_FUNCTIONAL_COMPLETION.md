# Skar 2.0 — Remaining Functional Completion

This is the phase checkpoint ledger for the implementation goal that began after `f90069e`. Physical Android and live-model acceptance remain deferred. Passing automated tests or browser simulations are not hardware or live-intelligence evidence.

## Phase 1 — Offline intelligence checkpoint

Implemented a bounded structured interpretation surface in `localCommands.ts` (intent class, complete actions, entities, constraints and unresolved clauses), plus fully-understood create compounds, coordinated multiple-task creation, rename/priority metadata-update compounds, and safe mixed create+metadata compounds. The actual chat fast path now consumes this interpretation before invoking the existing offline executor. Account-scoped APIs queue each complete batch in one IndexedDB transaction, with distinct mutation IDs, expected-version checks and ordered timestamps; sync remains individually idempotent, so no global server atomicity is claimed. Every metadata target must resolve uniquely against the current cached account snapshot before any write; missing, ambiguous, conflicting, negated, unsupported and mixed/destructive clauses queue nothing. Read-only “not synced” language remains supported.

Focused verification at the current checkpoint: local language, local routing, and offline/outbox tests passed; TypeScript `--noEmit` and focused ESLint passed. The task API/outbox tests verify queued create+update projection, stale-version rejection and all-or-none validation. This is deterministic local-path evidence, not broad natural-language intelligence acceptance.

## Remaining phases

| Phase | Status | Boundary / next action |
|---|---|---|
| 1. Offline intelligence | Implemented within bounded deterministic grammar | Structured clause interpreter is wired into actual chat routing; supported create and metadata compounds are all-or-none before queue. Semantic matching remains lexical and conservative. Other compounds require online planning or clarification. |
| 2. Conversational reasoning | Implemented, checkpointed as `2b2cfb9` | Conversational reminder cancellation requires an exact unique active reminder title and the owning Android device's notification IDs. Missing, ambiguous, unknown, or unsupported items do not mutate. Android effects remain hardware-dependent. |
| 3. Capability completion | Implemented bounded batch, checkpointed as `284e91f`, `2b2cfb9`, and `0de3b5c` | Added exact canonical music search/selection to the shared provider/routine device contract and explicit retry for eligible local sync work. Conflict/rejection resolution stays in the sync panel. Existing task/habit lifecycle, navigation/theme controls and progress/Fam analytics remain on their established paths. Restricted security/Fam administration and unsupported cross-device/device actions remain explicit. |
| 4. Intelligent scheduling | Implemented bounded deterministic preview, checkpointed as `74fbb0a` plus this continuation | Preview uses deadlines, priority, allocated duration, saved weekly availability/date overrides, dated and recurring commitments, explicit soft time-of-day preferences, conflict detection and optional task-linked Focus estimates. Unscheduled reasons are differentiated; apply remains approval-gated and revalidates conflicts/windows. The planner is greedy, not an optimal constraint solver. |
| 5. Proactive assistance | Implemented bounded opt-in local alerts and suggestions; OS delivery unverified | Adds configurable per-task deadline/overdue notifications with sync/resume reconciliation and opt-in event-driven suggestions after Focus completion or successful sync. Suggestions use cached state, deduplicate, honor quiet hours and caps, and never mutate. Existing DAY_START remains a separate summary. Android delivery/reboot behavior is not hardware-verified. |
| 6. Advanced voice | Existing voice lifecycle retained; acoustic barge-in technically blocked in current capture architecture | Vosk `SpeechService` owns the wake microphone and is stopped before Android `SpeechRecognizer` owns foreground dictation; the recognizer does not expose captured PCM for app-controlled AEC. TTS/audio focus has its own lifecycle. Concurrently running Vosk would create a competing mic owner and echo/self-approval risk. A single-owner app-captured PCM + AEC/VAD + recognition/authorization path requires a native redesign and physical acoustic validation; it remains disabled and unimplemented. No physical claims. |
| 7. Optimization | Implemented, checkpointed as `e8a3116` | Dashboard background sync reconciliation is reduced from 30-second to 60-second polling; initial load, reconnect, visibility return, and explicit sync remain immediate. This can delay passive cross-device discovery by up to one minute. No provider-context cache or battery claim was added without measurements. |

## Phase 2 verification

Focused reminder disclosure tests passed (2 tests); `npx tsc --noEmit` and `npm run lint -- --quiet` passed. The cancellation code has not been exercised against a physical notification in this goal.

## Phase 3 checkpoint — shared playlist search and selection

The shared `audio.music.control` device contract now accepts bounded playlist search and exact canonical track selection in provider/routine plans. Search executes against the bundled playlist and returns title/artist/index values only. Typed workflow result references can supply a search result title to a dependent selection step. The unresolved reference is accepted by validation only when it is explicitly declared as a workflow result reference; device handoff revalidates the resolved title against the bundled catalog. Successful selection receipts must report the matching asset and playing state. The local deterministic player continues to use the same audio command and mounted player handler.

Focused verification: audio, routine/device-contract and typed workflow tests passed (42 tests); `npx tsc --noEmit` passed. This proves contract/plan behavior with simulated execution, not live provider selection or physical audio playback.

## Phase 4 checkpoint — actionable schedule and Focus previews

The existing `plan_schedule` path builds one- to fourteen-day proposals from the account's saved availability profile, dated and weekly commitments, task priority, deadline and allocated duration. It reports tasks that cannot fit and never mutates state. `apply_schedule_plan` separately validates proposed windows/conflicts and asks for approval before task changes. The planner now includes optional Focus recommendations linked by task ID/title and scheduled start, with duration derived from the task estimate and capped to the supported 180-minute Focus limit. The provider is instructed to present these as optional and not start timers automatically.

Focused verification: schedule and weekly-availability tests passed (14 tests), including Asia/Kolkata saved availability, a recurring class commitment, priority/deadline ordering, estimated durations and linked Focus suggestions; `npx tsc --noEmit` passed. No database or user account was used.

## Phase 5 checkpoint — date-aware proactive briefing

The existing opt-in Android DAY_START template now includes deadline-aware task counts and bounded Focus assistance. Explicit deadline timestamps are compared as instants in the rule timezone; calendar-date deadlines remain due through their local date and only become overdue on a later local day. Backlog entries with explicit deadlines are included. Briefings continue to use the account-matched cached task projection; they never call a model or mutate tasks. If the first scheduled item has an estimate, the summary includes an optional Focus duration capped to the supported timer limit.

Focused verification before the current briefing detail update: rule and schedule tests passed (19 tests), including date-only backlog deadlines, an Asia/Kolkata midnight boundary, due-today versus overdue distinction, and task-linked Focus summary. The current focused rule suite additionally verifies named due/overdue items and the next scheduled commitment's account-local time. This does not verify Android OS delivery. Per-task deadline-time notifications, event-driven free-interval Focus prompts, and broader commitment triggers remain unimplemented.

### Opt-in briefing details

`{TODAY_BRIEFING}` now includes up to two overdue task titles, up to two due-today task titles, and the next future scheduled commitment on that local calendar day with its account-local time. The optional Focus estimate remains linked to a task estimate; no timer or task state is changed. Data comes from the signed-in account's cached snapshot and is regenerated when Android reconciles the scheduled rule, so it can be stale until sync. This gives the existing opt-in morning notification more useful deadline and commitment context; it is not a deadline-time alarm for each task. `node --test tests/assistant-rules.test.mjs` passes 11/11, including Asia/Kolkata boundary and named-item cases; focused ESLint and `npx tsc --noEmit` pass. OS notification delivery remains unverified.

### Local deadline times in the morning summary

Timed due-today task names now include their account-local due time in `{TODAY_BRIEFING}`; date-only deadlines remain date-only and are not rendered as midnight. The rule timezone is used for conversion, and the existing brief remains bounded. `node --test tests/assistant-rules.test.mjs` passes 11/11, including an Asia/Kolkata case with timed deadlines. TypeScript, focused ESLint and `git diff --check` pass. This makes the existing opt-in morning alert more actionable but still does not schedule an individual notification at each deadline; OS delivery remains unverified.

## Phase 6 boundary — Android voice readiness

No new native voice feature was changed in this remaining-completion pass. The existing implementation has one bounded Android foreground recognizer session, offline Vosk wake capture that includes same-breath command text, wake-mic release before foreground handoff, configurable endpoint/session timeouts, session IDs against duplicate/late callbacks, confidence-gated spoken approvals, follow-ups, and touch interruption. It does not support acoustic barge-in. Android's current speech recognizer does not expose app-controlled PCM for echo cancellation, and enabling Vosk concurrently would create a second microphone owner. Acoustic barge-in remains deferred pending a single-owner capture/AEC design and physical validation; it must not be claimed as supported.

## Phase 7 checkpoint — reduce passive sync polling

The visible dashboard sync badge now reconciles in the background every 60 seconds rather than every 30 seconds. Initial sync, online/reconnect, tab visibility return, and explicit user sync still reconcile immediately; offline/hidden periods only refresh local status. Passive cross-device updates may therefore appear up to one minute later than before. Focused component diff review only; final full lint/typecheck/regression remains scheduled for closure.

## Phase 1 continuation — offline multi-task metadata updates

The local interpreter accepts bounded compounds composed entirely of exact rename and/or priority clauses. At execution, every target must match exactly one current cached task; multiple operations on one task are merged only when the changed fields do not conflict. The task API checks active-account identity and each expected version before atomically appending the complete update batch to IndexedDB. The UI projection reflects queued updates immediately; the response labels them as queued, and the existing sync engine sends each idempotent mutation separately. No online or server-wide transaction is implied. Creation compounds remain supported; unsupported/mixed/negated compounds remain unresolved with no partial local write. A pure resolver test now verifies missing and duplicate title rejection plus same-task conflict handling. Focused verification: 52 local-language, routing and offline/outbox tests, TypeScript, ESLint and whitespace checks passed. This is deterministic offline execution evidence only.

## Phase 3 continuation — explicit synchronization recovery

The local assistant now recognizes explicit “try syncing my changes again”/“retry upload tasks” requests and calls the existing account-scoped `synchronizeNow` path. Offline state is reported without attempting a request. Before syncing, any rejected or conflict-marked outbox item blocks the retry and directs the user to review it in the sync panel; the assistant does not force, delete, or silently rebase conflicts. After the attempt, it checks the queue again and reports synced, still pending, or needs review. The response does not expose transport/server error text. Focused language/routing/offline tests, TypeScript, ESLint, and whitespace checks pass (54 tests). This verifies the assistant route's deterministic policy and existing sync engine integration at software level, not a live server recovery journey.

Checkpoint `8c3bc7d` captures offline compound metadata updates and the capability matrix/phase ledger; `0de3b5c` captures explicit safe sync retry and conflict guidance; `58bc1b5` adds exact/unique target resolution and conflict regression coverage. This continuation adds `e8345af` for mixed atomic create/update queueing, `039470c` for natural current-task references, and `d3dc083` for synonym-assisted clarification candidates.

### Mixed offline create and metadata operations — 2026-12-10

The interpreter and routing now accept bounded requests containing both a clearly specified task/habit creation and exact-title rename/priority updates. The local assistant resolves every update target and checks for missing, ambiguous or conflicting clauses before calling the shared task API. That API verifies account identity and expected task versions, then the existing outbox service validates the complete operation set and enqueues create and update receipts in one IndexedDB transaction. A rejected member leaves the previous queue unchanged. Immediate projected results are local/queued; server sync still applies each operation independently and can partially fail later. Negated and destructive mixed requests remain outside the local fast path. Focused language/routing/outbox verification: 57/57; TypeScript and `git diff --check` pass. No browser/server/physical-device or live-model acceptance is implied.

## Phase 2 continuation — current-task conversational references

The shared `taskReference` resolver now understands short references to the task just found, created, mentioned, shown or selected. Existing “it/that” and ordinal choice handling remains intact. These descriptions resolve only to the UI's current selected task; phrases referring to a non-current historical task are not silently treated as the current selection. Tests cover parsing a natural priority correction and routing it to the existing local executor. The focused language/routing/outbox suites pass 60/60; TypeScript and focused lint pass. No additional task lookup or mutation is triggered by reference recognition itself.

## Phase 1 continuation — semantic clarification candidates

Offline title clarification now normalizes a small set of conservative task-term variants (for example, “review” and “revision”) before lexical candidate ranking. This affects suggestions only: fuzzy results still require explicit user choice and never authorize an update, and mutations still require an exact unique cached title. The focused language test verifies a synonym candidate and an unrelated no-match; focused language/routing/outbox suites pass 60/60, TypeScript/lint/diff checks pass. This remains a small local lexicon, not general semantic understanding.

## Evidence and repository preservation

At phase 1, the worktree also contained pre-existing edits to `android/app/build.gradle`, `docs/skar/ANDROID_PHYSICAL_ACCEPTANCE.md`, and a user-edited final paragraph in `docs/skar/PROJECT_HANDOVER.md`, plus local `.env.local`, `.hallmark/`, `output/`, and `docs/skar/REMOTE_ANDROID_TESTING.md`. These are preserved and excluded from this phase checkpoint. No credentials, local artifacts, physical tests, provider requests, deployment, or production data are involved.

## Closure verification

- `npm test`: 278 passed, 0 failed. A stale expected shape for exact track selection was corrected to include the canonical selected title; the implementation already returned it for device-side verification.
- `npm run lint`: 0 errors, 1 existing warning at `tests/workflow-plan.integration.mjs:211` (`no-unused-expressions`).
- `npx tsc --noEmit`: passed.
- `git diff --check`: passed for the reviewed phase files.
- No physical Android, live-provider, production database, APK installation, push, or deployment checks were performed.

## Consolidated acceptance checklist

Physical and live-model acceptance are intentionally deferred. When that work resumes, verify:

- Offline: paraphrase a simple task query; create two clearly specified tasks together; confirm a negated or partially understood compound request clarifies without writing.
- Dialogue: refer to a recently created task by title and ordinal; correct its priority; ask what Skar changed and compare the answer with the latest receipt and persisted task.
- Reminder: cancel one uniquely named reminder from its owning device; try an ambiguous title and a reminder owned by another device and confirm neither is cancelled.
- Music: search for a named track, select the exact canonical match through a dependent plan, and confirm actual playback state/receipt; verify no match stops dependent execution.
- Scheduling: preview a week with deadlines, estimates, recurring classes, and availability; inspect conflicts and optional linked Focus suggestions; confirm no timer starts during preview; approve and verify applied task windows.
- Proactive: enable the daily briefing and verify due-today versus overdue counts across the account-local midnight boundary; verify no briefing while opted out and check quiet hours/deduplication after notification delivery support is present.
- Voice: foreground wake-to-command, follow-up, low-confidence approval rejection, rejection/correction, touch interruption, and audio-focus interruption. Acoustic barge-in remains unsupported pending single-owner echo-cancelled capture and physical validation.
- Sync/performance: confirm initial/reconnect/visible/explicit sync is immediate and passive dashboard polling is no more frequent than once per minute; verify offline outbox recovery and duplicate idempotency.
- Evidence boundary: record real Android OS/audio effects and live-provider results separately from simulated device receipts and deterministic tests; never infer persisted outcomes from a proposal alone.

## Final closure — 2026-12-10

- `npm test`: 285 passed, 0 failed.
- `npx tsc --noEmit`: passed.
- `npm run lint`: zero errors; one existing warning at `tests/workflow-plan.integration.mjs:211` (`no-unused-expressions`).
- `git diff --check` passed for the phase ledger and implementation checkpoints were checked before commit.
- No Android sources changed in this continuation, so no native build was run. Physical Android, live-model, OS-notification delivery, and production acceptance remain deferred as requested.

### Final major-feature continuation — 2026-12-10

- **Deadline notifications:** implemented in the opt-in local Android notification path. Lead times and one overdue alert are configurable; date-only dates use the current device timezone's calendar-day end, exact deadline timestamps remain instants, and device-local quiet hours defer lead alerts only when they still fit before the deadline. Task completion, deletion, rescheduling, account switch, permission state, startup/resume and task snapshot sync reconcile pending IDs. A local delivered-ID manifest prevents replay after a dismiss/reconcile cycle. OS delivery, reboot recovery and physical Android behavior remain unverified.
- **Event-driven assistance:** suggestions are opt-in and use only the account-matched cached task snapshot. Snapshot sync can suggest overdue work, a commitment within 30 minutes, or a feasible gap before a commitment. Timer completion now emits the existing Focus event with its linked task ID; before this wiring, the mobile listener existed but had no producer. Suggestions are read-only, local, quiet-hour aware, deduplicated on the local calendar day and capped at three/day. They do not poll a model or modify tasks/timers. Notification presentation remains device-unverified.
- **Scheduling:** existing deterministic daily/weekly previews now accept an explicit/stored morning/afternoon/evening preference as a soft constraint; hard availability, deadlines and commitments still win. Unscheduled explanations distinguish elapsed deadlines, invalid durations, insufficient windows and conflicts/breaks. Focus links remain recommendations until separately approved/applied; this is a bounded greedy planner, not an optimizer.
- **Offline interpretation:** `interpretLocalRequest` returns clause actions, entities, explicit constraints and unresolved status; the actual `VoiceAssistantDock` route consumes it. Coordinated named tasks can share a destination, while existing task/habit creation plus exact-target metadata edits continue through the all-or-none offline queue. Unsupported, ambiguous, conflicting, negated or partly understood compounds queue no writes. This remains deterministic English-pattern/lexical interpretation, not general semantic reasoning. Read-only “have not synced” remains recognized.
- **Acoustic interruption:** not implemented. Android `SpeechRecognizer` supplies transcripts/results but does not expose the active recognizer's PCM to an application-owned AEC path. Existing Vosk wake `SpeechService` separately owns the microphone and is stopped during foreground dictation; running it concurrently would create competing capture and could hear/approve assistant TTS. A safe future version needs a single app-owned PCM capture stream, audio-session AEC/voice-activity detection, routing/audio-focus arbitration, echo-source and confidence rejection, and real speaker/headset hardware validation before enabling. Experimental feature remains off; no acoustic or physical acceptance is claimed.
- **Focused evidence during implementation:** the new offline-language, Focus-event, contextual-assistance, deadline-alert, schedule and inventory checks passed 62/62. After final compound-destination correction, local-language/routing/capability focused suites passed 74/74. TypeScript and targeted ESLint passed.
- **Slice checkpoints:** `35be98b` task deadline notifications; `fea6966` bounded contextual assistance; `d1aa260` soft schedule preferences; `7533e88` emit Focus completion for contextual suggestions; `54580ea` carry linked task ID through timer completion; `1d51f7d` route structured offline interpretation; `61f26ca` reject coordinated task requests that specify conflicting per-task destinations.
- **Final closure:** `npm test` passed 304/304; `npx tsc --noEmit` passed; `npm run lint` completed with zero errors and the existing warning at `tests/workflow-plan.integration.mjs:211` (`no-unused-expressions`). No native Java/Kotlin source changed, so no Android Gradle build or APK install was performed. `git diff --check` passed for the closing documentation. No physical test, live provider request, paid call, production data, push or deployment occurred.
- Local implementation checkpoints: `8c3bc7d`, `0de3b5c`, and `58bc1b5`; the earlier deadline-briefing implementation is `bec4592`.

### Closure refresh after remaining-functionality increments — 2026-12-10

- `npm test`: 291 passed, 0 failed.
- `npm run lint`: 0 errors; the existing warning remains at `tests/workflow-plan.integration.mjs:211` (`no-unused-expressions`).
- `npx tsc --noEmit`: passed. `git diff --check`: passed for implementation and handoff changes.
- New implementation checkpoints: `e8345af`, `039470c`, `d3dc083`. The worktree retains pre-existing Android/physical-acceptance edits, local environment files, `.hallmark/`, remote-testing notes, `output/`, and the mixed user-edited handover; these were not staged or committed.
- Physical/device and live-model acceptance remain deferred. Per-task deadline alarms, event-triggered proactive suggestions, acoustic barge-in, several cross-platform notification/device controls, and broader semantic understanding remain limitations. No claim of hardware delivery or live-model accuracy is made.
