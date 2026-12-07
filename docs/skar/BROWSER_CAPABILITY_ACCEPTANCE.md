# Browser capability acceptance

Date: 2026-12-07 (Asia/Kolkata)

## Environment and evidence boundary

This was a local browser run against an isolated PostgreSQL database named `gitgud_ui_accept_20261207`, migrated from the repository's development schema. A disposable synthetic account and two synthetic backlog tasks were used. The Next application ran from a detached worktree at `b35fb79` on port 3001, with a temporary provider-boundary stub. The stub returned deterministic tool-call JSON; it did not contact OpenRouter or another live model. The real browser UI, authenticated chat route, workflow/approval routes, domain services, and isolated database were active.

The temporary application process has exited. The pre-existing app on port 3000 and its database were not changed. Physical Android and real-model behavior were not tested. The isolated database is retained for evidence; no production data was accessed.

## Journey: resolve and approve task priority update

Initial database state:

| Synthetic task | Type | Tier |
|---|---|---|
| Skar browser approval task | BACKLOG | A |
| Skar browser lower task | BACKLOG | C |

Request entered through the visible assistant composer: `Set the priority of ‘Skar browser approval task’ to tier S.`

The synthetic provider returned a plan that first searched tasks, then proposed a `tasks.update` against the resolved task. The actual chat UI displayed a pending proposal and an **Approve changes** control. Before approval, the persisted task still had tier A. Clicking the UI approval control called the authenticated approval route; the UI reported `Applied 1 approved change(s).` The server created a committed workflow with two steps: `tasks.search` and `tasks.update`, both completed, with an update receipt.

Persisted state after approval:

| Synthetic task | Expected | Observed |
|---|---|---|
| Skar browser approval task | Tier S | Tier S, version incremented |
| Skar browser lower task | Unchanged at C | C |

Result: **PASS for this synthetic-provider browser approval journey.** This verifies the real UI-to-chat-to-approval-to-database path for the exercised update. It is not evidence of live model interpretation or device execution.

## Attempted journey: linked Focus and music handoff

The request entered in the browser was: `Start a 25-minute Focus session linked to my highest-priority task, then pause music.` The temporary server exited before a Focus/music outcome could be inspected. The isolated database contains a second `AWAITING_APPROVAL` workflow whose persisted outcome lists `get_scene`, `search_tasks`, and `update_task`; its steps are a completed `tasks.search` and a `tasks.update` waiting for approval. There are no `focus.start` or `audio.music.control` steps or receipts for this workflow. This is a **FAIL** for the requested journey: the trace contains an unrelated proposed task mutation and omits both requested device actions. The proposal remained unapproved, so no such task mutation was committed. No Focus or music state claim is made.

Music was independently toggled in the browser before the attempt: its control changed from `Play music` to `Pause music`, then the browser process ended. Since no resulting pause action was observed for the attempted request, this toggle is not counted as device-workflow evidence.

## Limitations and retest

- Approval was tested with synthetic provider output, not a live model.
- No physical Android action was made.
- Focus timer state, linked task, music pause caused by the assistant, and claimed device receipts were not verified in this browser sequence.
- The second workflow's mismatch indicates the submitted compound request did not produce the expected Focus/music plan in the available trace. Do not infer success from the request text or prior automated simulated-receipt tests.

To retest the missing device journey, restart the isolated local app with a provider-boundary fixture that emits exactly `tasks.priority.resolve -> focus.start -> audio.music.control`, then observe the Focus timer and music controller in the browser and assert the corresponding device receipts in the isolated database. This is a synthetic integration retest; live model and Android hardware checks remain separate.
