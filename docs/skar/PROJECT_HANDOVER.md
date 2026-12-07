# Skar 2.0 project handover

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
