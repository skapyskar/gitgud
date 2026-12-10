# Skar 2.0 project handover

## Accelerated remaining implementation — closure evidence — 2026-12-10

- Final closure commands: `npm test` passed 270/270; `npx tsc --noEmit` passed; `npm run lint` completed with zero errors and one pre-existing warning at `tests/workflow-plan.integration.mjs:211`.
- The repository capability consistency test passed, and `docs/skar/capability-inventory.json` parses. The consolidated manual/integration checklist is [ACCELERATED_IMPLEMENTATION_ACCEPTANCE.md](./ACCELERATED_IMPLEMENTATION_ACCEPTANCE.md).
- The database-backed reminder creation scenario was added but not run because `GITGUD_TEST_DATABASE_URL` is unavailable. No live provider calls or physical-device testing were done for this continuation; no Android build/install, production access, push, or deployment occurred.
- New local checkpoints in this continuation: `a80c978` music controls; `8f0149b` habit occurrence lifecycle; `6999980` provider reminder creation; `33e7585` voice readiness boundaries; `6ffc2d9` capability inventory reconciliation. User edits, `.env.local`, `.hallmark/`, `output/`, Android build configuration, and physical/remote acceptance notes remain outside these commits.

## Accelerated remaining implementation — offline language, capability and voice phases — 2026-12-10

- Phase 1 offline language support is carried by the existing deterministic parser, discourse/domain routing, versioned task-choice clarification and correction/negation guards. It improves common paraphrases without adding a mandatory model. It remains bounded English-pattern and lexical matching, not general semantic inference; ambiguous candidates still require a choice.
- Phase 2 capability additions in this continuation are checkpointed: shared provider/routine music seek/shuffle/repeat (`a80c978`); versioned habit-occurrence skip/restore (`8f0149b`); account-scoped provider reminder creation (`6999980`). Prior phase work also exposes Fam analytics and provider reminder reads. The matrix/inventory now reflect these surfaces. Reminder cancellation stays on the owning device; server-side creation is not an OS schedule receipt.
- Phase 3 voice retains the single-session controller, Vosk same-breath wake handoff, bounded endpoint settings, transcript finalization, confidence-gated spoken approvals and visible touch interruption. The current OS `SpeechRecognizer` path does not expose PCM for application AEC; running Vosk concurrently would create a second microphone owner and risks echo-triggering. Acoustic barge-in therefore remains unimplemented pending a single-owner capture design and physical validation. No Android hardware acceptance is claimed.
- Focused evidence for these implementation phases: music/habit/reminder tests passed (41/41, 24/24, and 34/34 respectively); focused lint, TypeScript and JSON/whitespace checks passed. Reminder PostgreSQL integration could not run because `GITGUD_TEST_DATABASE_URL` is unavailable. No install, device test, provider request, production access, push or deployment occurred.
- Acoustic barge-in remains unimplemented. The current Android path divides mic capture between OS `SpeechRecognizer` and Vosk wake `SpeechService`, while TTS has a separate audio-focus owner; it has no shared app-owned PCM/AEC interruption path. Implementing this requires a single-owner full-duplex capture design and physical acoustic validation. No competing recorder was added.

## Accelerated implementation — provider reminder creation — 2026-12-10

- Added `create_reminder` to the existing provider capability registry. It reuses `createReminderForUser`, now shared with the authenticated reminder POST route, and preserves account ownership, future-time horizon, timezone validity, optional task ownership and idempotent `clientRequestId` replay.
- The provider must supply an ISO timestamp with explicit UTC offset. Account timezone defaults from the active app context. The result says when a reminder is saved pending device reconciliation and explicitly does not assert OS scheduling or delivery. Cancellation stays with the existing device-bound handler; server-only cancellation could leave a notification active on a phone.
- Updated the canonical inventory and matrix. Focused capability and reminder-policy tests passed 34/34; focused ESLint, `tsc --noEmit`, JSON parsing and `git diff --check` passed. The authenticated synthetic-provider/PostgreSQL scenario was extended to assert persisted reminder state and no fabricated delivery, but it could not be run because `GITGUD_TEST_DATABASE_URL` is unavailable. No provider request or physical-device test was made.
- The reminder API now shares validation/persistence with the provider service. Existing API input already requires valid explicit timestamps through `Date.parse`; it now also requires an explicit ISO offset to avoid server-local interpretation.

## Accelerated implementation — habit occurrence lifecycle — 2026-12-10

- Exposed `set_habit_occurrence` through the existing provider tool registry. The request requires a task-scoped conversation, exact weekly-habit task ID, current template version, explicit calendar date and skip/restore boolean. The executor reuses `setHabitOccurrenceSkippedForUser` inside the account-scoped task transaction and records a request/idempotency receipt.
- `search_tasks` now returns the task version needed for safe follow-up edits. Occurrence changes explicitly store database NULL for generic undo because the existing undo dispatcher cannot compensate this operation; restore is a separate explicit inverse and never edits the recurring template.
- Updated the existing capability inventory and matrix. Focused capability checks pass 24/24; focused ESLint and `tsc --noEmit` pass. Existing task-service integration tests already cover skip/restore/XP/version semantics but were not rerun against a disposable database for this provider surface. No browser/provider or physical-device acceptance was run.
- Residual concern: the task service uses the application host's local calendar day boundary. The assistant tool requires an explicit `YYYY-MM-DD` but non-host account timezone behavior is not yet verified. Do not claim account-timezone correctness until that contract is normalized and tested.

## Accelerated implementation — shared provider/routine music controls — 2026-12-10

- Extended the existing `audio.music.control` contract to expose absolute seek, shuffle and repeat through the claimed device-action path already shared by one-off provider workflows and saved routines. The same mounted browser/Android player adapters are called; no player or executor was added.
- Input validation is channel-specific and rejects extra fields. Seek is bounded to 0–86,400 seconds; shuffle requires a boolean; repeat accepts `off`, `one`, or `all`. Positive receipts must match the observed post-action position or mode. Existing playback controls are unchanged.
- Focused tests passed 41/41 across routine schema/receipt checks, claimed routine device-client mapping, local audio commands, and typed-workflow validation. These exercise mocked mounted-player state; they are not browser workflow E2E or Android hardware evidence. Full regression/lint/typecheck are deferred to the final milestone closure.
- Exact provider/routine track selection, Android ambience, acoustic barge-in, physical Android verification and remaining non-audio capability gaps stay open. The matrix and inventory were updated; no remote or production operations occurred.

## Accelerated remaining implementation closure — 2026-12-10

- Local checkpoints created in this continuation: `dfd175b` offline intent handling; `3b894b4` scoped Fam analytics; `d0fd6a2` voice transcript finalization; `7015a28` offline next-task guidance; `c1ec844` proactive/efficiency boundaries; `5a75b65` capability matrix and inventory reconciliation; `82828a8` opt-in cached morning briefing; `c42144d` offline task-title clarification; `186ed40` local-timezone deadline correction. No remote operations were performed.
- Latest closure checks: full automated test suite passed 263/263; full ESLint completed with zero errors and one existing warning in `tests/workflow-plan.integration.mjs:211`; `tsc --noEmit` passed. Focused offline language/routing tests passed 38/38 and assistant-rule tests passed 9/9. The disposable Fam PostgreSQL assertions remain unrun because no `GITGUD_TEST_DATABASE_URL` was available.
- Implemented slices do not close every requested phase: offline reasoning remains deterministic and phrase-bounded; Fam analytics is online-only and DB execution evidence is pending; acoustic barge-in and task/deadline-triggered proactive actions remain unimplemented; recommendation is advisory over cached data. Existing provider limits were source-reviewed, not performance-measured. A local opt-in cached DAY_START summary is now available when its template token is explicitly inserted; see the dated addendum below.
- No full physical, Android, live-model, or deployment acceptance was performed in this continuation. Physical acceptance remains deferred by the user. Existing historical browser/device evidence elsewhere in this handover retains its own stated boundaries.
- Acoustic barge-in remains unimplemented. The current Android path divides mic capture between OS `SpeechRecognizer` and Vosk wake `SpeechService`, while TTS uses a separate audio-focus owner; it has no shared app-owned PCM/AEC interruption path. Implementing this requires a single-owner full-duplex capture design and device acoustic validation. No competing recorder was added. Provider latency, battery cost and notification delivery were not measured.

## Accelerated implementation — phase 2 slice, 2026-12-10

- Added `fam.analytics.read` / `get_fam_analytics` to the shared capability registry and online tool set. It reuses `getMembership`, `famDailyTotals`, `famMemberContribution`, and `famHabitDistribution`, which are also used by the existing membership-protected Fam analytics route.
- Fam selection is account-scoped: the request must provide an exact membership name, or the active screen must identify a selected Fam. Missing/ambiguous selection asks for clarification; non-membership returns no analytics. The result omits member/user IDs and is read-only. No reward spending was added.
- Updated the capability matrix and machine-readable inventory. Focused schema/context tests pass; disposable PostgreSQL executor assertions were added for selected-Fam and exact-name reads, result lengths, category aggregation, ID omission, and cross-account denial, but could not be run because `GITGUD_TEST_DATABASE_URL` is unavailable in this shell.
- Verification boundary: no database execution, browser chat journey, or physical-device test was performed for this slice. Physical acceptance remains deferred. Task/habit UI parity, reminder lifecycle commands, reward reads/spending, navigation/settings breadth, and other high-value gaps remain open for later bounded slices.

## Accelerated implementation — phase 3 voice slice, 2026-12-10

- Android recognition can now be explicitly finalized at the selected speech endpoint. If a turn expires after recognition returns, the transcript is preserved for review instead of being discarded. Ordinary commands accept valid non-empty transcripts even when the OS provides no confidence; voice approval still requires a finite `[0,1]` score of at least `0.75`.
- Wake word plus adjacent command remains on the existing bounded Vosk path. Touch-to-interrupt is retained. Acoustic barge-in is intentionally not implemented: `SpeechRecognizer` does not provide app-controlled PCM for echo cancellation, and running Vosk concurrently would introduce competing mic owners and TTS self-trigger risk. A single-owner AEC/VAD capture path requires separate design and physical validation.
- Focused voice lifecycle/endpoint/follow-up/speech tests pass (10/10), and focused ESLint plus whitespace checks pass. No physical test, native build or acoustic measurement was performed in this implementation phase.
- Broader application capabilities, acoustic barge-in, task/deadline proactive triggers, optimization, and final full regression/lint/typecheck remain open. Physical acceptance remains deferred.

## Accelerated implementation — opt-in morning briefing slice — 2026-12-10

- Added an explicit “Include today’s task summary” option to DAY_START notification rules. It inserts `{TODAY_BRIEFING}` into the user's existing message; rules without that token retain their text. Expansion is local and deterministic when Android schedules each occurrence.
- The summary uses only the cached task projection whose stored profile matches the active account. It counts open tasks scheduled for the occurrence's account-local date, weekly habits due that weekday (excluding a template whose dated occurrence already exists), overdue work and a deterministic first-up item. Output is bounded; no model call or mutation occurs. Successful account snapshot sync dispatches a rule reconciliation event; account changes continue through existing stale-notification cancellation.
- Focused `tests/assistant-rules.test.mjs`: 8/8 passed, including timezone/date selection, recurrence de-duplication, only-DAY_START expansion, bounded output and future scheduled-occurrence computation. Focused ESLint, `tsc --noEmit`, JSON parse and `git diff --check` passed.
- This implements a local opt-in notification template, not task/deadline-triggered proactive alerts or dynamic schedule/Focus recommendations. A cached projection may be stale until sync and reconciliation. Android OS delivery and physical-device behavior are unverified. No APK was built or installed.

### Morning briefing date correction — 2026-12-10

- Deadline timestamps are now mapped to calendar dates in the rule timezone, while canonical date-only scheduled fields retain their date. Due-today work is included with scheduled tasks, and a task with both a schedule and due time is counted once. First-up ordering uses explicit schedule time, then due time, then title within priority.
- `tests/assistant-rules.test.mjs` passes 9/9, including a Dec 10 Asia/Kolkata midnight boundary with scheduled-plus-due, due-only Backlog and prior-local-day deadline cases. Focused lint/typecheck/whitespace checks passed. This is deterministic unit evidence; notification OS behavior remains unverified.

## Accelerated implementation — offline task-title clarification — 2026-12-10

- Added token-overlap ranking as a fallback only after existing exact and substring title matching. It removes common task/action filler words and returns up to five eligible versioned task-choice cards; it does not choose or mutate a fuzzy result. Existing action-specific eligibility, stale-version checks and explicit choice handling remain in control.
- Focused offline language/routing tests pass 38/38. Focused ESLint, `tsc --noEmit` and `git diff --check` passed. The focused test covers candidate ordering, filler-word removal, skipped-item exclusion and ambiguity candidates; no end-to-end device acceptance was performed.
- This remains lightweight lexical resolution, not embedding/model-based offline semantics. Very short, ambiguous or no-overlap titles still require the user to restate the task; cached choices can be stale and are version checked on selection.

## Accelerated remaining implementation — working slice, 2026-12-10

- Corrected `VOICE_READINESS.md`: ordinary non-empty speech is not confidence-gated; spoken approvals still require confidence and the existing approval route.
- Expanded offline backlog and agenda reads to resolve conversational paraphrases through date/domain/discourse cues, while keeping negated, chained, and backlog-scoped mutation requests out of the fast path for entity-aware handling. Unambiguous supported backlog creation remains local.
- Closed a parser edge found during regression: `Create a task for today` no longer becomes a task titled `for today`.
- Added `productivity.summary.offline`, a read-only summary of cached XP, rank, coins and streak. It always labels the values as last synced and explicitly notes pending local changes; it does not claim detailed analytics or reward spending.
- Fixed local dialogue context so a resolved task reference is replaced by the current reply's single task or cleared. A new list/status/unrelated reply can no longer leave an older task ID eligible for a later “it/that” command; explicit choice cards remain separate.
- Updated the capability matrix and machine-readable inventory with the new offline progress coverage and its staleness boundary.
- Focused evidence: local language/routing, offline sync/gamification and assistant context tests pass (55/55); focused ESLint, `tsc --noEmit`, and `git diff --check` pass. These are parser/unit checks, not a full chat-route or physical-device acceptance.
- Phase 1 checkpoint covers bounded offline query/correction routing, stale entity-context clearing, offline progress summary, tests and inventory. Application capability breadth, acoustic barge-in feasibility, proactive intelligence, conversational quality, optimization and final closure checks remain open. Physical acceptance is intentionally deferred.

## Accelerated implementation — conversational next-task recommendation, 2026-12-10

- Extracted a pure offline recommendation from the chat component into `recommendNextOfflineTask`, operating only on the caller's cached account projection. It ranks overdue work first, then today's schedule, upcoming dated tasks and backlog; within a bucket it considers date, planned start, tier and title. Completed and skipped items are excluded.
- Updated the response to state why the selected item is recommended and to avoid claiming that there is nothing due when only upcoming work exists. The action is read-only and does not start Focus or change a task.
- Added deterministic tests for overdue, today's work, time slots, upcoming work, backlog and excluded completed/skipped tasks. The local language and routing suites passed 37/37; focused ESLint and `tsc --noEmit` passed. These checks do not validate recommendation quality against live account data or a model.
- Added `tasks.recommend-next.offline` to the capability matrix. This behavior is an advisory deterministic ranking over potentially stale local data; it is not intelligent scheduling or proactive notification.
- Conversational recommendation checkpoint: `7015a28`. Phase 4 proactive suggestions/briefings and Phase 6 broader request/context optimization remain partial; no polling, notifications or live-model calls were introduced. Physical Android acceptance remains deferred and unclaimed.

## Proactive and efficiency scope review — 2026-12-10

- Reconciled the matrix with existing opt-in rules: scheduled day-start/day-end/weekly notifications and Focus start/end triggers already have account-scoped history, quiet hours, expiry, deduplication and per-day limits. Android schedules local notices; web event evaluation requires the app to be open. Rule text is user-authored. No autonomous task writes or periodic model polling were added.
- The remaining proactive requests are not covered by that rule system: Skar does not yet generate task-aware daily briefings/deadline notices, dynamically recommend schedule changes, or deliver web rules while the app is closed. These require a reliable notification/event source and current local/account data; the present bounded event contract has no deadline/schedule-change trigger. They remain open rather than being represented by static user-authored messages.
- Provider efficiency was inspected in the existing path: context domains scope data retrieval, relevant history is filtered, history is limited to 9 messages and each message to 5,000 characters, provider rounds to 3, tool calls to 8, and requests have a 50-second turn deadline with per-request timeout/cancellation. Existing operation IDs/receipts provide retry protection. No additional cache or aggressive context truncation was added because follow-up context and pending approvals must remain intact.
- No live provider calls or hardware tests were performed. These are source-level findings, not latency or battery measurements. Physical acceptance remains intentionally deferred.
- Current phase 4/5/6 closure: proactive implementation remains opt-in and local, with cached briefings and existing event rules only; replies/action summaries remain on the shared chat route and use persisted outcomes; request budgets/context scoping remain the existing controls. No deadline-trigger polling, episodic-memory expansion, model caching, prompt truncation or battery work was justified without a safe shared trigger or measurable evidence. Exact implementation limits and intended manual checks are in `CAPABILITY_MATRIX.md` and `VOICE_READINESS.md`.
- Accelerated closure reconfirmed existing DAY_START/DAY_END/WEEK_REVIEW and Focus start/end rules, opt-in cached task briefings, receipt-grounded speech summaries, consent-gated saved preferences and bounded provider budgets. Task/deadline event triggers, dynamic scheduling advice, episodic memory and acoustic barge-in remain open. Live latency, token usage, battery and notification delivery were not measured; no new performance claim is made.
- Capability changes in the current continuation are captured by the provider reminder, habit-occurrence and shared music checkpoints near the top of this handover. Reminder creation is exposed through the provider; cancellation remains device-local. See the refreshed matrix/inventory for this corrected coverage.
- Documentation boundary checkpoint: `c1ec844`.

## Android-first hands-free voice lifecycle — 2026-12-08

This addendum continues from checkpoint `6cf1e81` on `dev/skar-2.0-checkpoints`; earlier checkpoints and acceptance artifacts are preserved.

- Added `VoiceSessionController` for a single turn identity and explicit idle/listening/processing/speaking/follow-up/cancelled/error lifecycle. Voice continues through the existing assistant chat and workflow path. Duplicate and stale recognizer callbacks are rejected before submission.
- Browser speech now provides interim transcript feedback and final confidence. Android publishes partial on-device transcript text and optional final confidence from the existing `SpeechRecognizer`; Android uses one bounded recognition operation per turn instead of the prior repeated recognizer restarts. Vosk wake keeps wake word plus adjacent command in one recognition result and hands off its confidence with the short-lived command.
- Recognition timeout (15/30/45 seconds) and silence endpoint (1/1.5/2/3 seconds) are user-selectable; filler-only recovery remains at least five seconds. Follow-up inactivity remains a separate bounded setting.
- Spoken approval requires confidence >= 0.75 and only invokes the existing scoped approval/cancel path when exactly one current preview is pending. Missing confidence fails closed. Corrections continue through the existing stale-preview invalidation and server authorization.
- Android TTS requests transient audio focus and stops on focus loss. The mic control now supports touch-to-interrupt, stopping TTS before recognition begins. This prevents self-recognition but does not implement acoustic barge-in or AEC. Spoken action summaries prioritize verified receipts and workflow status, and strip common internal identifiers, JSON fragments, URLs and code blocks.
- Browser acceptance was rerun with a synthetic Web Speech transcript and request-specific synthetic provider fixture. The transcript arrived unchanged at the authenticated chat route; the plan was inspected before dispatch; actual browser Focus/music state and two durable device receipts were asserted in disposable PostgreSQL. Full sanitized trace: `docs/skar/DEVICE_BROWSER_ACCEPTANCE_TRACE.json`. This is simulated speech/provider, real browser/application/database effects, not Android or live model evidence.
- Focused voice tests passed. Typecheck and focused ESLint passed before the last settings controls were added and will be rerun at closure. No Android device is attached; `java`/`JAVA_HOME` is absent, so native unit tests and debug APK build are blocked on this host. No install, push, deployment or production access occurred.

The physical-device checklist and current platform limits are in `docs/skar/VOICE_ACCEPTANCE.md` and `docs/skar/VOICE_READINESS.md`. In particular, wake listening remains opt-in, visible and OS-restricted; wake handoff requires an unlocked device. Tapping the mic interrupts speech, but acoustic hands-free interruption is not claimed.

Last updated: 2026-12-07

## Current state

Branch: `dev/skar-2.0-checkpoints`. Existing checkpoint history and historical evaluation documents are preserved. The changes in this continuation are local only. Keep `.env.local`, `.hallmark/`, and `output/` out of Git.

The current implementation builds on the existing typed workflow executor and the saved-routine device adapter:

- Workflow plans persist their validated identity, scene, step IDs, completed results and receipts. Continuation revalidates the plan and account, restores completed results for `$result` references, and refuses to repeat completed, running, waiting-device, or uncertain steps.
- Approval-gated provider plans stop at the approval boundary. After approval, the existing continuation validates the saved plan and resumes dependent steps once. Superseded approvals and duplicate continuation are rejected.
- Routine drafts and run cards are retained by assistant session synchronization. A pending draft can be conversationally saved, cancelled, corrected, or identified as unsaved when the user asks to run it. Standalone follow-up classification is bounded to the pending routine reference; unrelated utterances are not confirmations. Save and run remain separate actions.
- Preference commands use the account-scoped memory API and honor memory consent. Short-term chat context remains separate from durable preferences. Date-only lookup uses account-local dates; task-title cleanup only removes scheduling fragments when structured schedule fields support it.
- Simple backlog reads remain available through the offline local command path.
- Provider-generated one-off plans can now resolve the signed-in user's highest-priority unfinished task, pass that result into Focus, then hand Focus/music actions to the same claimed-device client adapter and receipt endpoint used by routines. The plan pauses between device actions, persists receipts, and resumes only from the confirmed result.
- Exact device receipt retries are acknowledged from the persisted receipt without re-running the device effect. A conflicting receipt is rejected. A failure or uncertain outcome stops the workflow without replay.

## Universal application control coverage — 2026-12-07

The existing capability inventory and matrix now map 7 page routes, 76 exported API methods across 57 route files, 36 major UI operations, 11 application domains, and 7 Android bridge/service entries. These are source mappings; the matrix deliberately labels partial domain parity and distinguishes unit/database evidence from live provider and hardware verification. The authoritative detail remains `capability-inventory.json` and `CAPABILITY_MATRIX.md`, rather than an added duplicate inventory.

Selected batch: **read saved reminders and recorded device receipt state through Skar chat**. The new `list_reminders` read-only tool calls the extracted `findActiveRemindersForUser` query shared with `GET /api/assistant/reminders`. Account scope comes from the authenticated route; tool schema accepts no user/account ID; the result omits internal IDs and explicitly says receipt state does not prove OS delivery. A dedicated `reminders` context domain prevents reminder-only requests from attaching task/timetable data. Reminder creation/cancellation remains in the existing Android/UI flow, not silently expanded into provider mutations.

`tests/reminder-chat.integration.mjs` uses synthetic provider output at the model boundary, but exercises the actual authenticated chat route, provider tool round, shared executor, workflow ledger, and disposable PostgreSQL. It asserts the provider receives the reminder tool but not task search, scene data excludes task/timetable records, only the signed-in account's reminder is returned, the workflow step records `assistant.reminders.read` as completed, and reminder rows remain unchanged. This is deterministic production-path integration, not live-model or Android delivery evidence.

The local startup guide now sources ignored `.env.local` and reuses `NEXTAUTH_SECRET` without printing it, instead of regenerating the secret on restart. The local `gitgud_test` database is loopback-only and all 28 migrations were already applied; no production database was used.

The gap list is bounded to eight ranked items in the existing inventory. Only reminder inspection was implemented in this batch; provider reminder mutations, full Focus/audio parity, complete task/habit lifecycle, Fam administration, richer analytics/rewards, broader settings, and sync conflict repair remain partial/deferred.

### Browser acceptance addendum — 2026-12-07

An additional isolated browser run used a detached worktree at `b35fb79`, an isolated migrated database (`gitgud_ui_accept_20261207`), synthetic account/tasks and a provider-boundary fixture. The actual assistant UI and authenticated routes were used. A task priority request produced a search/update proposal; the visible approval control was clicked. Before approval the task remained tier A; afterward the database showed tier S and the lower-priority task remained tier C. The workflow ledger recorded completed search/update steps and an update receipt. This is synthetic-provider browser acceptance for one approval flow, not live intelligence.

The attempted browser request to start Focus on the highest-priority task and pause music did not yield a Focus/music plan in the persisted trace. It instead left an unrelated task-update proposal awaiting approval, with no Focus/audio steps or receipts. It remained unapproved and did not change task state. This is a failed acceptance journey and a concrete routing/provider-fixture mismatch; do not describe it as a successful device handoff. Full sanitized trace and retest instructions are in [BROWSER_CAPABILITY_ACCEPTANCE.md](BROWSER_CAPABILITY_ACCEPTANCE.md). The temporary browser server exited; the existing port-3000 app and database were left untouched. Physical Android and live-model outcomes remain unverified.

### Verification boundaries

- Reminder chat integration: synthetic provider, authenticated test fixture, disposable PostgreSQL; executed and persisted-state asserted.
- Reminder API query: shares the extracted service; account isolation asserted by the assistant executor integration.
- Live free-model request: not run for this capability.
- Native Android notification delivery and claimed-device behavior: not exercised.
- Closure checks on this change: `npm test` passed 240/240 tests; `npm run lint` passed; `npx tsc --noEmit` passed. The separate synthetic-provider reminder chat integration passed against disposable loopback PostgreSQL. No live-provider, physical Android, or OS notification-delivery acceptance was performed.

## Evidence and limits

The provider-to-PostgreSQL/device route test uses synthetic model responses and simulated device receipts. It verifies the production provider dispatcher, saved plan, account boundary, typed dependency resolution, workflow state, action logs, device step receipts, exact receipt replay, conflicting receipt rejection, and final task/Focus/music workflow state. This is deterministic integration evidence, not live-model or physical Android acceptance.

Saved-routine integration tests exercise the claimed-device route, authorization, receipt contention, replay, interruption, and uncertain-outcome handling. Unit tests cover follow-up classification, result-reference handling, workflow transitions and no-replay behavior. Memory, local backlog, session sync, and timezone tests remain in the repository suite.

`tests/memory-route.integration.mjs` separately exercises the authenticated preference API against disposable PostgreSQL. It verifies save/read/update/remove persisted state, consent-disabled rejection, and cross-account update protection. Conversational phrasing is parsed by the production preference classifier before the API operation.

The app was observed serving `http://127.0.0.1:3000/dashboard` in this local session. The local acceptance database is disposable `gitgud_test`; all database integration scripts assert the loopback host and database name before connecting. No production data or migrations were used for these checks.

No live provider request or physical Android action was performed in this continuation. Device receipts in automated tests are simulated. This does not establish live-model accuracy, native Focus success on a phone, or Android notification delivery. The prior `MANUAL_ACCEPTANCE_TRANSCRIPT.md` is absent from `docs/skar`; historical evaluation artifacts and reports were not rewritten.

## Local manual retest

See [LOCAL_ACCEPTANCE.md](LOCAL_ACCEPTANCE.md) for database setup, disposable account details and app startup/shutdown. The development server was already running at `http://127.0.0.1:3000` at the latest check; if it is stopped, use the documented startup procedure.

1. Configure an authorized free OpenRouter model through Assistant settings or the environment described in `LOCAL_ACCEPTANCE.md`. Do not put keys in chat or Git. Stop at the first provider quota error.
2. Create an unsaved routine draft. Try `Yes, save it`, `run it` before saving, `make it 30 minutes`, `discard this draft`, and an unrelated query such as `show my backlog`. Expect save/run to remain separate, correction to update the draft proposal, cancellation to leave it unsaved, and unrelated text not to confirm it.
3. Request a task priority change followed by a dependent action. Approve the visible proposal, then inspect workflow history: the approved task update should have one receipt and the remaining action should run once. Reapprove/retry and confirm no duplicate mutation.
4. Request `Find my highest-priority task, start a 25-minute Focus session linked to it, then pause music.` On a browser with the GitGud device event handlers and Web Locks, expect the exact task ID/title to be linked, a claimed Focus receipt, then a claimed music receipt. If an action cannot be confirmed, the workflow must stop for review rather than replay. Hardware verification should be performed on Android separately.
5. Save, retrieve, correct and remove a preference with memory enabled, then repeat with memory disabled. Verify the API's stored preference list; disabled memory must not persist a preference, and preference removal must not change task rows.
6. Check local-date task lookup around midnight in `Asia/Kolkata`, weekly recurrence weekdays, title cleanup, offline `show my backlog`, and clarification for ambiguous task selection. Confirm unsupported compound requests are disclosed without partial writes.

## Verification for this continuation

- Full regression suite: **234 passed, 0 failed** (`npm test`).
- Lint: passed (`npm run lint`).
- TypeScript: passed (`npx tsc --noEmit`).
- Focused workflow, routine follow-up and device-client tests: **27 passed, 0 failed**.
- Disposable PostgreSQL integration scripts all passed: `tests/routine-route.integration.mjs`, `tests/task-transactions.integration.mjs`, and `tests/workflow-plan.integration.mjs`.
- `tests/memory-route.integration.mjs` passed against disposable PostgreSQL; it is an integration script and is not included in the 234-test `npm test` count.
- `tests/workflow-plan.integration.mjs` executed synthetic provider responses through `runAssistantTurn`, then the authenticated workflow device route. Persisted assertions verified the top-priority task ID/title, Focus and music step order, completed workflow steps, two device receipts, exact receipt replay, conflicting receipt rejection, and account isolation.
- Approval integration verified the task remained unchanged before approval, changed after approval, the dependent backlog task was created once after continuation, and duplicate continuation did not replay it.
- Routine follow-up classifier tests cover conversational save/cancel/run and prove unrelated backlog questions are not confirmations.
- `git diff --check`: passed. The codebase-memory coverage snapshot for the changed execution paths had no recorded gaps; this is best-effort metadata, not proof of source completeness.
- Local PostgreSQL container remains running. `.env.local` was checked without printing values and points only to loopback database `gitgud_manual` with TLS disabled. The development server has been restarted and `http://127.0.0.1:3000/dashboard` returned HTTP 200.

The database/device/provider tests above are deterministic integration checks with simulated provider output and simulated device receipts. No live provider request or physical Android action was performed. No APK was built or installed, no production migration was run, and no push/deploy occurred.

The reviewed checkpoint created for this continuation is recorded in the final message. The worktree also contains the earlier routing, memory, routine, workflow-resume and task-normalization changes requested in this goal. `.env.local`, `.hallmark/`, and `output/` were excluded from the checkpoint.

## Unified device control and voice readiness — 2026-12-08

This continuation extends the existing capability registry, typed workflow, routine allowlist, claimed-device routes, browser event handlers, and native adapter. It does not add another executor, timer, or player.

### Root cause and changes

- The earlier Focus/music acceptance failure was caused by the synthetic provider fixture returning a `tasks.search -> tasks.update` proposal for the Focus/music request. The stored plan had no Focus/audio steps and remained awaiting approval; no unrelated task write occurred. A request-specific fixture now accepts only the exact Focus/music request and returns the reviewed `tasks.priority.resolve -> focus.start -> audio.music.control` plan. The integration asserts that plan and its order before executing any simulated device receipt.
- The actual mobile-width browser check found that generic task creation intercepted `Add 5 minutes to my focus timer`. Recognized Focus and audio controls are now reserved before generic task parsing. Single-action Focus controls also reach the existing desktop timer event adapter; mobile reuses its existing local command handler. The added Playwright script verifies Focus start, remaining-time query, pause/resume, duration adjustment and stop, plus music play/status/volume/pause against mounted UI state.
- Focus adjustment receipts now include the actual applied delta and previous duration. The UI clamps both remaining time and session duration to supported bounds; a successful receipt must prove the state transition. Duplicate receipt comparison canonicalizes JSON object key order while preserving array order, matching PostgreSQL JSONB semantics.
- Capability inventory/matrix now distinguish application support, local assistant parsing, provider/routine shared subset, integration evidence, browser UI evidence, and physical Android verification. Music track selection/seek/shuffle/repeat remain local-only; Android ambience is not exposed through the native MediaSession adapter.

### Evidence for this continuation

- `tests/skar-device-browser-acceptance.mjs` passed on the authenticated disposable account at `http://127.0.0.1:3000` using headless Chromium at mobile width. Observed Focus state and music player controls were changed by assistant commands. This verifies browser-local timer/player handlers, not provider planning or a durable device receipt.
- `tests/workflow-plan.integration.mjs` passed using request-specific synthetic provider output against disposable PostgreSQL. It asserts the validated plan before action and verifies resolved highest-priority task linkage, ordered workflow completion, durable simulated device snapshots, account-bound claim, duplicate claim rejection, exact replay, and conflicting receipt rejection. These are simulated device effects, not browser or Android hardware effects.
- The shared browser preview host was unavailable. No physical Android hardware acceptance or live model call was performed. The full linked Focus/music provider journey through the browser UI is still unverified; the test suite evidence must not be represented as that journey passing.
- `VOICE_READINESS.md` records speech, wake, TTS, audio-focus and native integration points plus platform limits. The wake service remains explicit opt-in and Android 12+ assistant-role gated.

### Re-test guide

Run `node tests/skar-device-browser-acceptance.mjs` against the local disposable app after supplying `SKAR_BROWSER_USERNAME`, `SKAR_BROWSER_PASSWORD`, `SKAR_BROWSER_BASE_URL` and `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`. For provider/database receipts, run `tests/workflow-plan.integration.mjs` with `GITGUD_TEST_DATABASE_URL` pointed at the disposable loopback database. The latter injects synthetic provider/device outcomes. To close the remaining acceptance gap, run the exact request-specific fixture through the actual browser chat and mounted device adapters, and separately test physical Android wake/audio/timer behavior.

## Runtime reliability addendum — 2026-12-07

Round 3's named transcript was not present in `docs/skar`, so this addendum records independently reproducible checks rather than claiming a verbatim replay. The local synthetic account is `skar_manual_test` in the disposable `gitgud_manual` database. No production account or data was accessed.

### Traced causes and changes

- **Latest-operation summaries:** the chat UI previously had no direct path from “what exactly did I change?” to the approved-operation receipt. Approval acknowledgements now retain the originating request ID; the receipt endpoint returns only allowlisted changed task fields from completed approval logs. The chat summarizes committed values from that receipt, reports pending/partial/unknown states distinctly, and avoids inventing a change when no committed receipt exists. Unit and authenticated disposable-database tests cover the allowlist and committed-only behavior.
- **Preference CRUD:** chat preference commands call the existing account-scoped memory API. The UI now checks the saved record returned by create/update and the actual delete result before claiming persistence. The GET route returns no durable preferences while consent is off but preserves existing stored rows; delete reports not-found if no row was removed. Browser chat verification saved, read, updated and removed one synthetic preference; the final API read showed memory enabled and zero saved preferences. Database integration also covers consent gating and cross-account isolation.
- **Conversational approval:** only a standalone affirmative or cancellation matching exactly one current approval card on the latest assistant message takes the follow-up path. Affirmative uses the existing `/api/assistant/approve` endpoint; cancellation uses the existing scoped cancel endpoint. Multi-clause answers and a missing/superseded approval do not authorize. Focused classifier tests cover these boundaries. The live provider quota was exhausted before a fresh approval proposal could be generated, so conversational commit and its UI receipt summary remain unverified in this session.
- **Browser Focus handoff:** the claimed-device adapter dispatched `gitgud:start-focus`, but the desktop dashboard had no listener. `DailyBoard` now validates supported Focus durations, marks the event handled, and opens the existing timer in running state; the timer exposes its dialog role. A browser event check observed a 15-minute Focus timer and its Pause control, then paused and closed it. This verifies the dashboard event/timer adapter only; it does not verify the full authenticated device receipt flow, music playback, or Android hardware. The existing music event handler was not replaced.
- **Calendar date serialization:** offline UI task writes passed a browser-local-midnight `Date` into the sync queue, serializing (for example, Asia/Kolkata Dec 7 midnight) as `2026-12-06T18:30:00Z`. The assistant's date-only query uses the UTC calendar range for Dec 7, so that queued timestamp fell outside the range. `taskApi` now serializes `scheduledDate` and `plannedDate` `Date` values as the browser's `YYYY-MM-DD` calendar key before queueing; the existing sync date-only path stores the day within the assistant query window. A regression test covers this exact India midnight boundary. Existing provider date-only normalization remains UTC-midnight, and existing title-normalization tests remain in place.
- **Provider resilience:** a browser chat read of “What is currently in my backlog?” returned the five actual open backlog titles and distinguished them from scheduled daily/weekly work. The account was configured for `openrouter/free` with online AI enabled. A subsequent priority-change request returned the provider's free-limit error; no approval appeared and a direct read confirmed the target remained tier A. No further provider requests were made after the quota error. Deterministic local task/backlog paths remain available without model access.

### Browser and persisted-state evidence

- The local browser served `/dashboard` over the signed-in synthetic account.
- Backlog chat returned five items; direct PostgreSQL inspection showed those five records had `type=BACKLOG`, with no changes made by the read.
- Preference chat sequence: `Remember that I prefer concise test summaries`; `What do you remember about my preferences?`; `Change preference "I prefer concise test summaries" to "I prefer concise progress summaries"`; `Forget preference "I prefer concise progress summaries"`. The UI reported each result, and the final authenticated memory API returned `enabled=true`, `memories=[]`.
- A live free-model priority request stopped at the displayed quota error. Direct DB read showed `Skar test: prepare project proposal` remained tier A. This is a safe no-mutation outcome, not a successful approval journey.
- The dashboard device event showed a running 15-minute timer with Pause. No claimed device workflow initiated this manual UI event, so it is not counted as device-receipt acceptance.
- The disposable test database has 28 applied migrations and no pending migration. Targeted preference and receipt integration scripts passed against loopback PostgreSQL; the Asia/Kolkata boundary regression was added for closure checks.

### Remaining limits and retest

The free provider quota blocked live approval-preview generation. Consequently, latest-change summary via a newly committed provider approval, conversational approval/cancel against an actual preview, multi-step device receipt behavior, and live provider recovery remain unverified here. `MANUAL_ACCEPTANCE_ROUND_3.md` was absent, so use the available manual acceptance guide and synthetic test account rather than claiming Round 3 replay. No physical Android test was performed. The handover should not be read as evidence that all six acceptance journeys passed.

After free quota becomes available again, retest only: (1) propose a tier change and answer `Yes, please`; confirm the scoped approval commits once; (2) ask `What exactly did you change?` and check the actual saved field value; (3) approve/cancel a second preview with unrelated text first and confirm that unrelated text cannot authorize it; (4) create a dated task at local midnight and verify its day in dashboard and assistant search; (5) run the claimed Focus/music workflow only where the browser adapter is available, checking receipts separately from the visible timer/audio state. Do not retry the provider during quota exhaustion.

### Linked Focus/audio browser acceptance retest — 2026-12-08

The historical failed trace was reproduced as a fixture-selection/output issue: the generic synthetic response produced a task search/update proposal for the Focus/music request. The update awaited approval; no mutation was committed. It did not establish a production-model or device-handler defect.

A request-specific deterministic provider fixture now emits only the typed dependency plan `tasks.priority.resolve -> focus.start -> audio.music.control`. `tests/skar-device-provider-browser-acceptance.mjs` holds the plan before execution and proves its exact contents before releasing it. The runner creates disposable account/task data in loopback `gitgud_manual`, starts the actual local app in a temporary worktree, signs in through the browser UI, sends the compound request through authenticated chat, and exercises the production provider dispatcher, workflow executor, claimed-device route, mounted timer/audio handlers and PostgreSQL. It asserts there are no persisted steps or task mutations before release; afterward the resolved top-priority task is linked to an actually running 25-minute browser timer, music is actually paused, all three workflow steps are committed/completed, two state receipts are durable, and no task row was changed. A lower-priority task remains unchanged.

The same authenticated UI run verifies Focus status/pause/resume/duration adjustment/stop and music status/volume/play/next/previous/pause. Missing-handler outcomes are simulated and correctly report unavailable. Sanitized trace: [DEVICE_BROWSER_ACCEPTANCE_TRACE.json](DEVICE_BROWSER_ACCEPTANCE_TRACE.json). Detailed reproduction and evidence boundary: [BROWSER_CAPABILITY_ACCEPTANCE.md](BROWSER_CAPABILITY_ACCEPTANCE.md).

This is a passing **synthetic-provider browser** acceptance with observed browser effects and database receipts. It is not live-model acceptance. Android hardware, MediaSession state, always-on wake, physical audio focus and TTS interruption remain untested. No APK was built or installed. The stale matrix/inventory statements that called the browser journey unavailable have been reconciled; provider track selection/seek/shuffle/repeat and Android ambience remain gaps.

## Native hands-free voice closure — 2026-12-08

Unified voice lifecycle and speech changes are recorded in [VOICE_READINESS.md](VOICE_READINESS.md), with exact evidence and physical retest steps in [VOICE_ACCEPTANCE.md](VOICE_ACCEPTANCE.md). At closure, `npm test` passed (253/253), `npx tsc --noEmit` passed, and `npm run lint` passed with zero errors and one existing warning at `tests/workflow-plan.integration.mjs:211`. The request-specific browser acceptance passed through synthetic speech/provider output, authenticated chat, the real browser Focus/music handlers and disposable PostgreSQL receipts. This verifies browser effects, not live-model intelligence or Android speech/device behavior.

At the prior voice-milestone closure, the first Android build attempt found Java missing. A temporary checksum-verified Temurin JDK 21 was then used without changing system configuration; `testDebugUnitTest assembleDebug` passed and produced `android/app/build/outputs/apk/debug/app-debug.apk`. The Android JVM reported six tests passing. The later physical readiness findings and present installation gate are recorded below. Older handover paragraphs above describe earlier acceptance state; the dated readiness note and `ANDROID_PHYSICAL_ACCEPTANCE.md` are current.

## Physical Android acceptance readiness — 2026-12-08

ADB sees a realme RMX5108 / Android 16 device. After explicit authorization, the separate `com.gitgud.app.physicaltest` debug package was installed and launched side-by-side; the original package and its data remain untouched. The disposable account authenticated through the app, and server logs confirmed mobile health, sync and assistant endpoints returned 200 through the loopback reverse tunnel. The test app rendered Today with synthetic tasks. A typed local backlog read also returned five cached tasks while the reverse tunnel was removed. Both packages still deny microphone/notification permissions, and Google remains the selected voice assistant. The test app is currently showing Android's microphone consent dialog; foreground speech, wake, approval and audio acceptance need the user's permission/role choices and physical speech. The original debug APK remains byte-for-byte preserved. Details and the acceptance ledger are in `ANDROID_PHYSICAL_ACCEPTANCE.md`.
