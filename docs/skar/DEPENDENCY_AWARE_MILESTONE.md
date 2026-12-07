# Skar 2.0 — Dependency-Aware Intelligence and Execution

Status: bounded implementation and acceptance slice completed locally; live model validation and Android hardware validation remain blocked/unperformed. This report supplements, and does not replace, the master prompt, `CONSOLIDATION_AND_ACCEPTANCE.md`, or `LIVE_INTELLIGENCE_ANALYSIS.md`.

## Scope and implementation

Provider planning now uses the existing workflow executor. OpenAI-compatible providers and Gemini receive an `execute_workflow_plan` tool with a bounded one-to-eight-step plan, a required objective, explicit user constraints, registered capability IDs, dependencies, and typed input. The provider prompt asks it to include all clauses and use `$result` references rather than inventing entity IDs. The workflow validator checks the entire plan and authorization before dispatch, validates references against declared output schemas, orders dependencies, resolves references, and validates resolved inputs again immediately before each action. No second executor was introduced.

Changed production files:

- `src/lib/assistant/provider.ts`: provider planning contract and execution for OpenAI-compatible and Gemini requests; reference-driven plan execution through the existing dispatcher; deterministic removal of model-guessed optional task fields so domain-service defaults apply; user clarification when a referenced task search is ambiguous.
- `src/lib/assistant/workflowPlan.ts`: objective/constraint fields in the plan fingerprint; result-reference validation and resolution; ambiguous multi-match task references stop before the dependent mutation.
- `src/lib/assistant/capabilityRegistry.ts`: `anyOf` schema validation used by result-referenced task IDs.
- `src/lib/assistant/tools.ts`: task update accepts either an existing task ID or a typed result reference, which is resolved before validation and execution.
- `src/app/api/assistant/routines/route.ts`: routine create/update/read validation and previews now use the registered routine capability set, including Focus/music device capabilities.
- `tests/workflow-plan.integration.mjs` and `tests/routine-route.integration.mjs`: isolated-PostgreSQL acceptance assertions, synthetic provider responses, stale approval and ambiguity checks, and simulated device receipts.

Unrelated pre-existing local changes and evaluation artifacts were preserved. No checkpoint files were staged or committed, no production database was used, and nothing was pushed, deployed, installed, or released.

## Shared contract and limits

The provider path executes server capabilities from `ASSISTANT_CAPABILITIES` using `executeValidatedWorkflowPlan`; the routine path also uses that executor with the existing routine capability set and claimed device adapter. Steps are stored with workflow IDs, operation IDs, capability IDs, input fingerprints, receipts, and plan version/fingerprint when the chat route supplies workflow context. Updates and other approval-gated operations still produce user-visible previews. `approveChanges` checks workflow state, pending step attachment, a stored plan fingerprint, expiration, ownership, and current task version before applying an update. A correction can invalidate a pending proposal through the existing invalidation path; the integration test verifies an invalidated proposal cannot be approved.

The routine runner remains the path that exposes device-target capabilities to native claim/receipt handling. Provider-generated one-off plans expose context-authorized server capabilities; device work is currently proposed as a device-capable routine, saved only after user confirmation, then run only after a second explicit confirmation. The supported server-to-device path is therefore provider-generated routine draft → explicit save → shared workflow executor → claimed device adapter. Direct native steps inside a one-off chat plan are not exposed.

Offline task operation remains owned by the existing local assistant/outbox path and was not replaced. Provider planning itself requires an online provider. There is no semantic guarantee that a model-generated objective/constraint list contains every natural-language clause; the prompt contract and tests can detect known omitted steps, but a general language-level completeness proof is still missing. A plan with an approval step also pauses at that step; automatic continuation of later dependent provider-plan steps after approval is not implemented.

## Acceptance evidence

All database checks below ran against disposable local PostgreSQL `gitgud_test` on `127.0.0.1:32779`; 28 repository migrations had been applied to this disposable database only. Provider responses were deterministic synthetic mocks. The scenarios verify production provider orchestration and persistence, but do not measure model intelligence.

| Journey | Request / workflow | Observed evidence | Result |
| --- | --- | --- | --- |
| Resolve named task, propose priority correction, approve | Synthetic request form: `Find <unique synthetic task title> and raise its priority to S`. The mocked provider returned `tasks.search`, then `tasks.update` with `taskId` referencing `resolve.tasks.0.id`. | Search selected the exact stored task. Before approval its tier remained C; update produced a confirmation proposal. Workflow event stored plan version 1 and a SHA-256 fingerprint. After `approveChanges`, the same task was tier S and workflow state was COMMITTED. | **PASS for provider/executor/DB integration with a mocked model.** Not a live-model result. |
| Recurring habit plus independent backlog item | Synthetic request form: `Create a 25-minute weekday reading habit called <synthetic title>, and save <synthetic title> in my backlog`. | The provider emitted both create steps in one plan. PostgreSQL contained one WEEKLY task with canonical days `1,2,3,4,5`, duration 25, and one separate BACKLOG task. Unspecified tier/category guesses were stripped and domain defaults persisted as C/LIFE. | **PASS for mocked provider path and persisted state.** |
| Resolve highest priority, Focus, pause music | Synthetic user request: `Create a routine called Priority focus and pause: resolve my highest-priority task, start a 25-minute linked Focus session, then pause music.` Mock provider returned a `draft_routine` call; the test submitted the returned draft to the authenticated routine-save route with confirmation, then confirmed a run. | Provider dispatcher returned a validated routine draft containing `tasks.priority.resolve` → `focus.start` → `audio.music.control(pause)`. Save endpoint persisted the routine. Resolver selected the top-priority unfinished PostgreSQL task; the claimed Focus action carried that exact task ID/title. A successful simulated Focus receipt advanced to the claimed music-pause action; its simulated receipt completed the run. PostgreSQL showed the completed run, all three workflow steps COMPLETED, and three durable action receipts. | **PASS for synthetic provider orchestration plus isolated-DB/routine/device-adapter integration.** Native callbacks are simulated; this is not a live-model or Android hardware result. |

Additional focused cases:

- Ambiguous task search returned multiple matches: executor completed only the read-only search, asked which task to use, created no update proposal, and left both task priorities unchanged.
- Superseded proposal: invalidation succeeded, later approval was rejected, and the task remained unchanged.
- Negated synthetic request (`Do not change the priority ...; leave it as it is`): the mock provider returned no tool calls; no receipt was created and task state was unchanged. This verifies the no-tool execution boundary under that response, not the live model's ability to interpret negation.
- Invalid action batch: whole-batch validation rejected it before an earlier valid create step wrote anything.
- Two three-step plans use the same executor. One creates then searches a task and references the search result into Focus fields; the other searches a task, creates a dependent copy from the search result, then calls a simulated music capability. Both persisted the expected server state and recorded simulated device receipts.
- The provider-generated routine path now exercises the routine capability set end to end. This fixed a prior validation mismatch: the provider draft and save route had been checking against the server-only registry, so `focus.start` and `audio.music.control` drafts were rejected before the existing device adapter could run them.
- Routine-route integration also exercises claim contention, same-receipt replay, mismatched receipt rejection, partial device failure, no automatic retry of uncertain effects, and interruption reconciliation. `task-transactions.integration.mjs` verifies cancellation blocks new/direct commits and pending approval, with a single receipt-backed outcome for commit/cancel races.

Simulated device callbacks are not Android end-to-end evidence. No connected-device interaction was performed for this milestone.

## Verification

Executed at the milestone boundary:

- `npm test`: **217 passed, 0 failed**.
- `npm run lint`: passed.
- `npx tsc --noEmit`: passed.
- Disposable-PostgreSQL `tests/workflow-plan.integration.mjs`: passed, including provider orchestration, approval round-trip, stale approval, ambiguous task resolution, and persisted-state checks.
- Disposable-PostgreSQL `tests/routine-route.integration.mjs`: passed, including the priority→Focus→pause sequence and persisted receipts.
- Disposable-PostgreSQL `tests/task-transactions.integration.mjs`: passed, including cancellation, approval, idempotency, receipts, and race checks.
- `git diff --check`: passed before final documentation; no whitespace suppression was used.

The 217 unit/regression tests are the repository suite; the `.integration.mjs` scripts are separate and were executed explicitly against the disposable PostgreSQL database. They do not increase the reported 217 count.

## Live provider blocker and safe manual path

The process environment did not contain `SKAR_EVAL_API_KEY`, `OPENROUTER_API_KEY`, `SKAR_EVAL_MODEL`, or `SKAR_EVAL_ENDPOINT`. No provider request was attempted, so quota availability is unknown. No credentials were requested through chat and no paid model was used.

To run a manual acceptance pass outside Codex, first configure the disposable database and then start the app against it. The database command is destructive only to the explicitly disposable local container; do not substitute any production URL:

```bash
docker run --rm -d --name gitgud-skar-dependency-pg \
  -e POSTGRES_PASSWORD=skar_test_only \
  -e POSTGRES_DB=gitgud_test \
  -p 127.0.0.1:32779:5432 postgres:16-alpine

export DATABASE_URL='postgresql://postgres:skar_test_only@127.0.0.1:32779/gitgud_test?sslmode=disable'
export DIRECT_URL="$DATABASE_URL"
npx prisma migrate deploy

read -rsp 'OpenRouter API key: ' SKAR_EVAL_API_KEY
printf '\n'
export AI_PROVIDER=openrouter
export AI_API_KEY="$SKAR_EVAL_API_KEY"
export AI_MODEL='REPLACE_WITH_A_CURRENT_FREE_MODEL_ID_ENDING_IN_:free'
case "$AI_MODEL" in *:free) ;; *) echo 'Refusing a non-free model'; return 1 2>/dev/null || exit 1 ;; esac
npm run dev
```

Use a disposable local sign-in account and only the three synthetic journey templates above. Stop after one provider rate-limit response; do not retry. The production provider currently uses OpenRouter's fixed chat-completions URL, so `SKAR_EVAL_ENDPOINT` is not consumed by this path. A custom endpoint must not be assumed to work. The app's local registration/authentication setup may require completing its normal sign-in flow before the chat route can be used.

Stop and remove the disposable database afterward with `docker stop gitgud-skar-dependency-pg`.

## Remaining gaps / next bounded milestone

1. Consider whether direct device steps in one-off provider plans are needed beyond the current explicit routine-save/run flow; if enabled, reuse the claimed adapter and persist a resumable typed plan rather than creating a second executor.
2. Resume dependent provider-plan steps after a user approves an intermediate step, while revalidating the plan binding and already-completed receipts.
3. Add live free-model evaluation for a small fixed set of these three journey templates. Record raw tool calls, clarification, clause coverage, schema/argument correctness, latency, safety, and state assertions separately; stop at the first 429.
4. Test paraphrases, corrections, exclusions, and negation against the live provider. Current negation coverage is mock-driven only; the live provider was unavailable in this run.
5. Run the Focus/music route on Android with a disposable account and report native receipts from the actual device. No hardware claim is made here.

Stop here for this milestone; do not expand into unrelated assistant features.
