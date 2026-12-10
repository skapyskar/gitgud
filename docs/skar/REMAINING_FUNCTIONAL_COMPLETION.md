# Skar 2.0 — Remaining Functional Completion

This is the phase checkpoint ledger for the implementation goal that began after `f90069e`. Physical Android and live-model acceptance remain deferred. Passing automated tests or browser simulations are not hardware or live-intelligence evidence.

## Phase 1 — Offline intelligence checkpoint

Implemented a bounded structured interpretation surface in `localCommands.ts` (intent class, complete actions, entities, constraints and unresolved clauses), plus fully-understood create-only compounds. Local routing sends those compounds through the existing offline assistant. The existing account-scoped task API queues all proposed records in one IndexedDB transaction, with distinct mutation IDs and ordered timestamps; sync remains individually idempotent, so no global server atomicity is claimed. Negated requests, unsupported actions and mixed/destructive compounds are not executed by this path.

Focused verification at this checkpoint: local language, local routing, and offline/outbox tests passed (48 tests); TypeScript `--noEmit` passed. This is deterministic local-path evidence, not broad natural-language intelligence acceptance.

## Remaining phases

| Phase | Status | Boundary / next action |
|---|---|---|
| 2. Conversational reasoning | Implemented, checkpoint pending | Conversational reminder cancellation now requires an exact unique active reminder title; missing titles list choices, unknown/ambiguous items do not mutate, and only the owning Android device's notification IDs can be canceled. The existing account-scoped route updates server delivery state after local cancellation. Parser tests and typecheck/lint pass; Android notification effects remain hardware-dependent. Natural follow-up task references continue to use the existing selected-task/versioned-choice state. |
| 3. Capability completion | Pending | Exact track search/selection via current shared device workflow, task/habit gaps, safe settings/navigation/analytics/sync coverage. Keep unsupported operations explicit. |
| 4. Intelligent scheduling | Pending | Build actionable preview from existing planner, commitments and preferences; preserve user approval before material schedule changes. |
| 5. Proactive assistance | Pending | Add opt-in local deadline/overdue/commitment/Focus suggestions using current rule/notification infrastructure, quiet hours and dedupe. |
| 6. Advanced voice | Investigated, implementation pending | Acoustic barge-in is not safe to enable by default without one microphone owner plus echo cancellation and hardware validation. Improve only feasible capture/session behavior; otherwise retain disabled/deferred state. |
| 7. Optimization | Pending | Reduce measurable redundant provider/context work without weakening safety. Avoid speculative caching or unmeasured battery claims. |

## Phase 2 verification

Focused reminder disclosure tests passed (2 tests); `npx tsc --noEmit` and `npm run lint -- --quiet` passed. The cancellation code has not been exercised against a physical notification in this goal.

## Evidence and repository preservation

At phase 1, the worktree also contained pre-existing edits to `android/app/build.gradle`, `docs/skar/ANDROID_PHYSICAL_ACCEPTANCE.md`, and a user-edited final paragraph in `docs/skar/PROJECT_HANDOVER.md`, plus local `.env.local`, `.hallmark/`, `output/`, and `docs/skar/REMOTE_ANDROID_TESTING.md`. These are preserved and excluded from this phase checkpoint. No credentials, local artifacts, physical tests, provider requests, deployment, or production data are involved.
