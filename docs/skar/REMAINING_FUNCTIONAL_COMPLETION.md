# Skar 2.0 — Remaining Functional Completion

This is the phase checkpoint ledger for the implementation goal that began after `f90069e`. Physical Android and live-model acceptance remain deferred. Passing automated tests or browser simulations are not hardware or live-intelligence evidence.

## Phase 1 — Offline intelligence checkpoint

Implemented a bounded structured interpretation surface in `localCommands.ts` (intent class, complete actions, entities, constraints and unresolved clauses), plus fully-understood create-only compounds. Local routing sends those compounds through the existing offline assistant. The existing account-scoped task API queues all proposed records in one IndexedDB transaction, with distinct mutation IDs and ordered timestamps; sync remains individually idempotent, so no global server atomicity is claimed. Negated requests, unsupported actions and mixed/destructive compounds are not executed by this path.

Focused verification at this checkpoint: local language, local routing, and offline/outbox tests passed (48 tests); TypeScript `--noEmit` passed. This is deterministic local-path evidence, not broad natural-language intelligence acceptance.

## Remaining phases

| Phase | Status | Boundary / next action |
|---|---|---|
| 2. Conversational reasoning | Implemented, checkpointed as `2b2cfb9` | Conversational reminder cancellation now requires an exact unique active reminder title; missing titles list choices, unknown/ambiguous items do not mutate, and only the owning Android device's notification IDs can be canceled. The existing account-scoped route updates server delivery state after local cancellation. Parser tests and typecheck/lint pass; Android notification effects remain hardware-dependent. Natural follow-up task references continue to use the existing selected-task/versioned-choice state. |
| 3. Capability completion | In progress | Provider/routine playlist search returns canonical bundled tracks; typed plans can pass an exact title result into selection, and the claimed device adapter verifies the selected asset receipt. Remaining task/habit lifecycle, settings/navigation/analytics/sync gaps are still open. |
| 4. Intelligent scheduling | Implemented, checkpoint pending | Existing deterministic preview uses deadlines, priority, allocated duration, saved weekly availability/date overrides, and dated plus recurring commitments. Added optional task-linked Focus suggestions from the scheduled task estimate; suggestions are previews only and never start timers. Schedule application remains approval-gated and revalidates conflicts/windows. |
| 5. Proactive assistance | In progress | Existing opt-in DAY_START briefing now includes overdue backlog deadlines, local-date-correct due-today work, the next task/habit, and an optional linked Focus duration from cached task estimates. Per-task deadline notifications and event-driven free-interval Focus suggestions remain open. |
| 6. Advanced voice | Investigated, implementation pending | Acoustic barge-in is not safe to enable by default without one microphone owner plus echo cancellation and hardware validation. Improve only feasible capture/session behavior; otherwise retain disabled/deferred state. |
| 7. Optimization | Pending | Reduce measurable redundant provider/context work without weakening safety. Avoid speculative caching or unmeasured battery claims. |

## Phase 2 verification

Focused reminder disclosure tests passed (2 tests); `npx tsc --noEmit` and `npm run lint -- --quiet` passed. The cancellation code has not been exercised against a physical notification in this goal.

## Phase 3 checkpoint — shared playlist search and selection

The shared `audio.music.control` device contract now accepts bounded playlist search and exact canonical track selection in provider/routine plans. Search executes against the bundled playlist and returns title/artist/index values only. Typed workflow result references can supply a search result title to a dependent selection step. The unresolved reference is accepted by validation only when it is explicitly declared as a workflow result reference; device handoff revalidates the resolved title against the bundled catalog. Successful selection receipts must report the matching asset and playing state. The local deterministic player continues to use the same audio command and mounted player handler.

Focused verification: audio, routine/device-contract and typed workflow tests passed (42 tests); `npx tsc --noEmit` passed. This proves contract/plan behavior with simulated execution, not live provider selection or physical audio playback. Checkpoint: pending local commit.

## Phase 4 checkpoint — actionable schedule and Focus previews

The existing `plan_schedule` path builds one- to fourteen-day proposals from the account's saved availability profile, dated and weekly commitments, task priority, deadline and allocated duration. It reports tasks that cannot fit and never mutates state. `apply_schedule_plan` separately validates proposed windows/conflicts and asks for approval before task changes. The planner now includes optional Focus recommendations linked by task ID/title and scheduled start, with duration derived from the task estimate and capped to the supported 180-minute Focus limit. The provider is instructed to present these as optional and not start timers automatically.

Focused verification: schedule and weekly-availability tests passed (14 tests), including Asia/Kolkata saved availability, a recurring class commitment, priority/deadline ordering, estimated durations and linked Focus suggestions; `npx tsc --noEmit` passed. No database or user account was used. Checkpoint: pending local commit.

## Phase 5 checkpoint — date-aware proactive briefing

The existing opt-in Android DAY_START template now includes deadline-aware task counts and bounded Focus assistance. Explicit deadline timestamps are compared as instants in the rule timezone; calendar-date deadlines remain due through their local date and only become overdue on a later local day. Backlog entries with explicit deadlines are included. Briefings continue to use the account-matched cached task projection; they never call a model or mutate tasks. If the first scheduled item has an estimate, the summary includes an optional Focus duration capped to the supported timer limit.

Focused verification: rule and schedule tests passed (19 tests), including date-only backlog deadlines, an Asia/Kolkata midnight boundary, due-today versus overdue distinction, and task-linked Focus summary. `npx tsc --noEmit` passed. This does not verify Android OS delivery. Per-task deadline notifications, event-driven free-interval Focus prompts, and broader commitment triggers remain unimplemented. Checkpoint: pending local commit.

## Evidence and repository preservation

At phase 1, the worktree also contained pre-existing edits to `android/app/build.gradle`, `docs/skar/ANDROID_PHYSICAL_ACCEPTANCE.md`, and a user-edited final paragraph in `docs/skar/PROJECT_HANDOVER.md`, plus local `.env.local`, `.hallmark/`, `output/`, and `docs/skar/REMOTE_ANDROID_TESTING.md`. These are preserved and excluded from this phase checkpoint. No credentials, local artifacts, physical tests, provider requests, deployment, or production data are involved.
