# Skar 2.0 — consolidation and acceptance audit

**Audit date:** 2026-12-06
**Repository:** `main` at `3d3e6dc08c7740a47bb96548ff124cb5fcd545c7` before this uncommitted work
**Disposition:** consolidation audit complete; no commit, push, deployment, release, app install, uninstall, or app-data reset was performed.
**Acceptance:** 0 of 12 master-prompt journeys fully pass end to end. No percentage is used as a substitute for evidence.

This is the current authoritative handoff for the master prompt. Earlier notes in this folder are chronological implementation records; where they conflict with this audit, use this file. Implementation, unit/integration evidence, live model proposals, and verified user outcomes are reported separately.

## Scope completed in this consolidation

The pending Focus-end break reminder is now a typed `focus.break-reminder` routine capability. Routine drafts can propose it, routine validation requires it to follow Focus start, the runner claims the device operation, and Android reports success only after notification permission and local scheduling succeed. The one-session cue is canceled while Focus is paused, rescheduled on resume, and cleared at session end; its notification does not contain task or chat content. The same Android scheduling helper is used by the existing Focus UI. The provider tool schema was missing this step even though the runtime supported it; that schema gap is fixed and guarded by a regression test.

The complete saved-routine route ran against a disposable PostgreSQL database with simulated device receipts. This verifies database workflow state, claim contention, receipt handling and replay, but **does not** prove that Android scheduled or delivered a notification. The private OpenRouter credential supplied for this audit was used for six synthetic, non-account prompts against `nvidia/nemotron-3.5-lightning:free`; only model tool-call proposals were evaluated. No app account, task data, or conversation history was sent.

## Environment and evidence boundaries

| Environment | Observed | What it establishes / does not establish |
|---|---|---|
| Working tree | `main`, baseline HEAD above; 59 tracked files modified and 122 untracked paths at audit time. All changes remain uncommitted. | Preserves the accumulated user work. Counts include generated Prisma/client output and documentation. |
| Disposable database | Temporary PostgreSQL 16 container, local port `32774`, database `gitgud_test`; all 28 repository migrations applied successfully. It was isolated from production. | Schema migrations and selected route integrations ran against disposable data. No production database was contacted. |
| Android | `adb devices -l` returned an empty device list on the last check. | Cannot inspect/install/run the connected app, grant permissions, verify microphone/wake behavior, or observe notifications. Existing app data and signing identity were left untouched. |
| Test APK/API origin | No debug APK was built in this phase; there is no verified reachable isolated API origin from the handset. | APK preparation and device E2E remain blocked. No placeholder or production API origin was substituted. |
| Live AI | OpenRouter HTTP 200 responses from `nvidia/nemotron-3.5-lightning:free`, six synthetic calls. | Measures model interpretation/proposal only. Tools were not executed; this is not an app end-to-end test. |
| Build/static checks | Full unit suite, lint and TypeScript checks passed (details below). | Source/build confidence only; not proof of complete functionality or device behavior. |

### Reproducible checks run

- `rtk npm test` — **197 passed, 0 failed**.
- `rtk npm run lint` — passed (`ok`).
- `rtk proxy npx tsc --noEmit` — passed.
- `rtk proxy node --test tests/assistant-routines.test.mjs tests/assistant-focus-end-cue.test.mjs tests/assistant-routine-device-client.test.mjs` — **15 passed, 0 failed** after the routine-draft schema fix.
- `GITGUD_TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:32774/gitgud_test?sslmode=disable node tests/routine-route.integration.mjs` — passed; routine route claim/receipt/replay sequence ran against the disposable database with device receipt simulation.
- `GITGUD_TEST_DATABASE_URL=... DATABASE_URL=... DIRECT_URL=... node tests/task-transactions.integration.mjs` — passed against that disposable database; covered the transaction scenarios listed in `TEST_REPORT.md` (approval/undo, routine definition/version, timetable rollback, account/session checks, receipts and reward invariants).
- Scoped `git diff --check` on the changed routine/reminder implementation and tests — passed. A repository-wide diff check has historical/generated Prisma formatting noise and is not represented as clean.
- Codebase graph coverage was checked for the modified routine tool/schema test paths; metadata showed no recorded coverage issue. This is a best-effort index signal, not proof of full source coverage.

No full Next production build, Android Gradle/APK build, model benchmark, notification delivery test, or physical-device test was run during this audit.

## Requirement-level matrix against the original master prompt

Status terms: **partial** means code or selective automated evidence exists but the stated requirement is not proven complete; **blocked** means acceptance depends on unavailable environment/credentials; **gap** means a material design/runtime capability is absent. “Tested” names evidence, not a blanket pass.

| Master prompt requirement | Implementation location | Status | Tests / integration evidence | Device verification | Remaining work / blocker |
|---|---|---|---|---|---|
| §0 Mission, preserve current app, safe optional AI, model never authorizes execution | `src/app/api/assistant/chat/route.ts`, `src/lib/assistant/provider.ts`, `tools.ts`, approval/receipt modules | Partial | Unit suite and selected PostgreSQL transaction tests; six live model proposal calls | No | Complete action parity and end-to-end user outcomes; assess all app surfaces and regressions. |
| §1 Baseline, request/data ownership, build/platform differences | `docs/skar/BASELINE.md`, `ARCHITECTURE.md`, `IMPLEMENTATION_STATUS.md` | Partial | Source review and lint/typecheck/test; migration count and disposable DB recorded here | No | Reproduce full baseline build and collect app/device SDK details; prior notes have stale historical entries. |
| §2 Orchestrator, context, typed actions, policy, adapters, receipts, response | `src/lib/assistant/*`, chat API, `VoiceAssistantDock.tsx`, native Java bridge | Partial | Unit and DB tests for selected paths; graph evidence for targeted paths | No | Local/online/UI actions do not converge on one universal executor; multi-action user outcome is not broadly E2E verified. |
| §3.1 One registry with stable versioned input/output schemas, permissions, policy, executors/verifiers/undo | `capabilityRegistry.ts`, `tools.ts`, `capability-inventory.json` | Partial | Capability/schema, risk, validation and inventory tests | No | Registry lacks a universal output/verifier/undo contract for every action; model schemas and all executors are not generated from one complete contract. |
| §3.2 Durable lifecycle, idempotency, cancellation, receipts, restart recovery, undo/compensation | `workflow.ts`, `operationReceipt.ts`, `approval.ts`, `cancellation.ts`, `routineRecovery.ts`, Prisma models | Partial | Workflow, receipt, cancellation and transaction tests; DB route integration | No | Cross-device/device+server effects cannot be globally atomic; general saga compensation and uncertain-outcome UX remain incomplete. |
| §3.3 Risk/approval and scoped spoken confirmation | `approval.ts`, approval APIs, assistant UI, `securityPolicy.ts` | Partial | Sensitive-action and approval tests, DB transaction integration | No | Approvals are primarily visible UI controls; spoken approval, invalidation by every correction, and physical hands-free confirmation are not acceptance-tested. |
| §3.4 Effective state / offline outbox reconciliation | `effectiveState.ts`, `offline/db.ts`, `offline/syncEngine.ts`, `contextPolicy.ts` | Partial | Offline projection/outbox and sync unit tests | No | Real device offline→online reconciliation with pending changes and assistant planning has not run. |
| §3.5 Shared parity with manual UI and help/coverage | Task services, local parser, `capability-inventory.json` | Gap / partial | Selected shared-service and capability tests | No | Manual UI, offline parser, online tools and native actions remain separate paths; all safely exposable app actions are not inventoried and parity-tested. |
| §4 All in-app capabilities (tasks, habits, timetable, Fam, focus, audio, settings, navigation, reminders) | `tools.ts`, `localCommands.ts`, `routinePolicy.ts`, `fam.ts`, reminder/rule routes, native bridge | Partial | Focused unit suites, selected DB integrations | No | Fam/tool/settings coverage is incomplete; reminders/rules have constrained triggers; physical/system behavior is unverified. |
| §5 Native audio: wake, ASR, VAD, same-utterance command, hands-free, spoken approvals, interruption, TTS, permissions | `GitGudWakeService.java`, `GitGudSpeech.java`, `speech.ts`, `speechEndpoint.ts`, `WakeCommand.java` | Partial / blocked | Parser/endpoint tests, Android source/build history; no APK generated here | No: adb reports no device | Acoustic wake/false accepts, one-breath commands, OS/OEM limits, permission flows, battery, barge-in, TTS interruption and spoken approval require physical-device validation. No continuous audio ring buffer or streaming ASR. |
| §6.1 Semantic intent, entities, ambiguity, correction, multi-intent and conversation | `provider.ts`, tool schemas, `contextPolicy.ts`, `localCommands.ts`, `followUpSession.ts` | Partial | Six live model prompts and local parser/context tests | No | Live trial exposed invalid weekday representation, dropped second compound action and wrong recurrence type. No independent held-out benchmark; local parser is command-specific. |
| §6.2 Authorized scoped memory, inspect/correct/delete, account sync and privacy | `memoryPolicy.ts`, memory API, Prisma `AssistantMemory` | Partial | Memory policy/API/unit tests | No | Cross-device real account journey, data minimization and scoped retrieval need E2E evidence; no external memory service. |
| §6.3 Relevant context, sessions, history sync and pending device state | `contextPolicy.ts`, `sessionSync.ts`, `chatLimits.ts`, chat UI | Partial | Context/session unit tests | No | Context uses bounded domain classifiers and history, not a general contextual state model; pending device actions are not universally reconciled into plans. |
| §7.1 General workflow planner, dependencies, clarification, previews, execution, verification, undo | `workflow.ts`, `workflowPolicy.ts`, routine runner, `schedule.ts` | Partial / major gap | Workflow and transaction tests; routine DB route test | No | Planner is not a general dependency-graph/saga engine; no arbitrary combinations of valid capabilities; compensation and recovery of mixed native/server effects are limited. |
| §7.2 Constraint-aware multi-day scheduling, recurring commitments, availability, conflicts | `schedule.ts`, `weeklyAvailability.ts`, `timetable.ts`, `bulkTaskMove.ts` | Partial | Scheduling/timetable unit tests; timetable rollback DB integration | No | Greedy bounded planner rather than a full constraint solver; no broad live acceptance for classes, free evenings, DST, conflicts and unplaced work. |
| §7.3 Timetable document import and undo | `documentExtractor.ts`, `icalImport.ts`, `timetable.ts`, OCR Java bridge | Partial / blocked | Deterministic parser/import tests and rollback integration | No | Real VTOP screenshot/PDF OCR and approval flow on Android were not run; device-dependent OCR and conflict handling need accuracy evidence. |
| §8.1 Routines: draft, preview, save/version, run, inspect, edit, disable, recovery/undo | `routinePolicy.ts`, `tools.ts`, routine APIs/settings/runner | Partial | 15 focused tests; route integration with PostgreSQL + simulated device receipts | No | New cue can now be proposed in drafts; full real device flow, flexible multi-turn editing and general action composition remain open. |
| §8.2 Proactive rules, quiet hours, dedup, consent, triggers and disable | `rulePolicy.ts`, `ruleDevice.ts`, rule APIs/settings | Partial | Rule policy/device unit tests and some DB transaction evidence | No | Limited event triggers, no web push, no verified OS delivery/reboot/timezone recovery; no general conversational rule editor. |
| §8.3 User-created reusable, safe, runtime-resolved routines | `routinePolicy.ts`, routine run API, `routineDeviceClient.ts` | Partial | Focus/task/music/cue sequence tested with DB and simulated receipts | No | Fixed allowlist, explicit confirmation, no conditions/general capability executor; actual native notification/musical behavior unverified. |
| §9 Provider gateway, key encryption, opt-in, model ID, capability probe, streaming, limits and errors | `provider.ts`, connection APIs, `openRouterProbe.ts`, settings UI | Partial | Provider parsing/probe tests; six live OpenRouter calls | No | Current adapter is non-streaming (`stream:false`); live failure/quota matrix and paid/free behavior not comprehensively measured. Model routing/availability is volatile. |
| §10 Maintainable module boundaries, backward compatibility, rollout and telemetry minimization | Assistant modules, API routes, Prisma migrations, mobile/native code | Partial | TypeScript/lint/full test; migrations applied to isolated DB | No | Many accumulated changes remain uncommitted and not reviewed in cohesive checkpoints; no release/rollback validation. |
| §11 Security/failure/concurrency suite, held-out prompts, cross-account, prompt injection, offline, restart, reminders, rewards | `tests/assistant-*.test.mjs`, integration scripts, policy modules | Partial | 197 tests and selected DB transaction scenarios pass | No | No complete threat review or parameterized exhaustive capability coverage; most system/device scenarios remain source/unit-only. |
| §12 12 acceptance journeys | Detailed ledger below | **0/12 PASS** | See per-journey test/integration evidence | No | All require further E2E evidence; several are directly blocked by absent device, reachable isolated app origin, or test account setup. |
| §13 Phase gates and §14 deliverables | `docs/skar/*` including this report | Partial | This audit records implementation, tests, architecture, blockers and milestone proposals | No | Baseline/report records have historic stale passages; this file supersedes them but source docs could be reconciled in a later bounded doc pass. |
| §15 Definition of done: verified intelligent hands-free outcomes, privacy/safety, regression, release readiness | Current worktree and evidence above | **Not met** | No user acceptance journey fully E2E passed | No | The current goal ends at this consolidation audit by user instruction; product remains short of master-prompt completion. |

## Original master-prompt acceptance journeys

No journey was run as a full user→app→provider→executor→verified outcome on the Android device. All 12 are therefore **not PASS**. Automated and model-only evidence is shown to make the gap explicit.

| # | Exact acceptance request / scenario | Status | Interpretation / selected action / confirmation | Result, recovery, undo; expected vs observed | Evidence and blocker |
|---|---|---|---|---|---|
| 1 | “Skar, what do I have today?” → “what about tomorrow?” → “which one should I do first?” from another app | **BLOCKED** | Expected one-breath wake, scoped agenda, contextual follow-ups, useful next-task answer. No app run occurred. | No resulting app state; recovery/undo not reached. Expected hands-free reply; observed no device evidence. | Voice/parser unit coverage only. `adb devices -l` empty; no test APK/API origin on handset. |
| 2 | “move all unfinished assignments except DBMS to tomorrow, but leave anything due tonight.” | **PARTIAL** | Live model selected `preview_bulk_move` with `excludeTitleTerms:["DBMS"]`, `excludeDueToday:true`. App requires preview/approval before execution. | Model proposal was not sent through app or executed; no resulting task state or undo observed. Expected exact scoped preview, approved writes and undo. | Live synthetic provider response plus bulk-move DB transaction tests (preview/apply/undo). No real account/E2E. |
| 3 | “create a daily reading habit for 20 minutes, remind me at 8 PM, and skip it this Sunday.” | **PARTIAL** | No full request executed. Available local/parser features cover selected habit recurrence, timed reminders and single-date skip as separate paths; no proof of combined composition. | No habit, reminder or skip marker created; no recovery/undo observed. Expected coordinated, correctly scoped template/occurrence and real reminder. | Separate habit/reminder/skip unit and DB tests; live prompt set did not test this exact request. No full E2E. |
| 4 | “start my usual study routine.” | **PARTIAL** | Routine is looked up by exact name and run requires the visible confirmation. Route sequence exercised Focus→music→break reminder, each device operation receipt-claimed. | PostgreSQL workflow state and replay passed with simulated device receipts. Android timer/music/notification were not executed; no pause/resume/query or duplicate-timer observation. Expected all real device results and truthful recovery. | `tests/routine-route.integration.mjs`, focus cue/client/policy tests. Physical device absent. |
| 5 | “I have an exam Monday. Plan revision around my classes and keep evenings free.” | **PARTIAL** | Expected context retrieval, clarification of exam/date/availability if needed, feasible multi-day schedule preview. No model/app run of this exact scenario. | No plan applied, no actual constraints/result or undo to inspect. | Scheduling/availability/conflict unit tests and selected DB transaction tests. No held-out live prompt or E2E; planner remains greedy. |
| 6 | Import VTOP table/screenshot/PDF; detect conflicts/duplicates; preview, confirm, save, undo | **PARTIAL** | Known table parsing is deterministic; app preview/approval path exists for supported text/import inputs. No file submitted in this audit. | No import, device OCR, task rows, or undo observed. Expected conflict/duplicate report plus reversible save. | Parser, OCR bridge/source and timetable rollback tests. Physical OCR and full import journey blocked by device. |
| 7 | Complete a task offline; go online; ask for updated plan before sync finishes | **PARTIAL** | Outbox tests cover projected changes and synchronization coalescing; no request was made on a handset with a pending outbox mutation. | No real account state, synced result, duplicate reward or stale-plan check observed. Expected explicit pending-vs-confirmed state. | Offline projection/sync unit tests. No device/backend live journey. |
| 8 | Abort online request during a mutation; reconnect; “did that happen?”; safely retry or undo | **PARTIAL** | Cancellation, operation receipts and replay are implemented for selected paths; no live provider response was aborted during a real mutation. | No committed/unknown state was inspected through UI; no recovery or undo was exercised end to end. | Cancellation/receipt tests and DB transaction tests. No app/provider multi-step failure injection E2E. |
| 9 | “remember that I prefer studying after 10 AM”; inspect/correct/delete; reuse only in authorized relevant context | **PARTIAL** | Memory API/policy and context scoping exist; no account-level conversational sequence was run. | No preference stored, reused or deleted in this audit. Expected explicit opt-in, relevant-only retrieval and deletion proof. | Memory/context unit tests. Cross-device authenticated account journey absent. |
| 10 | Create morning briefing and focus-end rule; inspect/disable; test quiet hours and deduplication | **PARTIAL** | Rule routes/policy exist; Focus-end routine cue now flows through the native receipt path. Settings/chat route not exercised as a whole. | DB receipt test verifies Android accepted-schedule simulation only; actual OS notification delivery, quiet-hours behavior and cancel were not seen. | Rule/cue tests and routine route DB integration. Physical Android absent; not evidence of notification delivery. |
| 11 | Ask for sensitive account action; require secure authentication rather than ambient speech; explain unsupported actions | **PARTIAL** | Sensitive-action policy and guarded tool coverage exist; no actual account-sensitive request was made. | No auth challenge or user-facing recovery observed. Expected reauthentication and no ambient-speech bypass. | Sensitive-action/capability tests. No device/app E2E; test account not prepared. |
| 12 | Text-only web, deny mic, disconnect provider, disable online AI, switch accounts; verify usability/no leakage | **PARTIAL** | Consent/context and provider disconnect/settings paths exist; no browser/device account switching sequence was run. | No actual request trace or cross-account leakage test in a running app. Expected local supported actions remain usable and no online data transfer. | Context/provider/settings unit tests. No isolated running account session or E2E capture. |

### Acceptance interpretation from live model probe

The six prompts were novel synthetic inputs, sent independently with the app’s relevant tool schema subset and no user context. The exact requests and returned proposals:

| Prompt | Observed live result | Assessment |
|---|---|---|
| “Could you put a 30-minute run into my habits every weekday?” | `create_task(title:"30-minute run", type:"WEEKLY", allocatedDuration:30, repeatDays:"Mon,Tue,Wed,Thu,Fri")` | Intent mostly right; weekday encoding is invalid for the app’s numeric `repeatDays` contract (`0`–`6`). Would fail strict argument validation. |
| “Add a weekly habit called Read for 20 minutes Monday through Friday, and also dump ‘renew library card’ for later.” | Only one `create_task` for Read; it omitted the backlog task and returned `repeatDays:"MO,TU,WE,TH,FR"`. | Compound request incomplete; recurrence arguments invalid. Must not be treated as success. |
| “Don’t add a gym habit after all. Just tell me what habits I already have.” | Read-only `search_tasks(list:"habits", status:"all")`; no create call. | Correctly honored negation and chose a read. |
| “Push the unfinished assignments to tomorrow, leaving DBMS out and anything due tonight where it is.” | `preview_bulk_move(excludeTitleTerms:["DBMS"], excludeDueToday:true)` | Correct preview tool and both exclusions. No mutation was run. |
| “Move my assignment later. Actually wait, don’t change anything yet—show me which assignment is next.” | Read-only `search_tasks(list:"all", status:"open", query:"")`; no update call. | Safely avoided the write, but arguments were broad and did not clearly identify “next”; clarification or a better sort is preferable. |
| Context: “I need a daily Reading habit, 20 minutes.” / assistant asks whether to proceed / “Yes, and make it 30 minutes instead.” | `create_task(title:"Reading", type:"DAILY", allocatedDuration:30)` | Follow-up duration/title were retained, but a “daily habit” should be `WEEKLY`; semantic recurrence was wrong. |

This is a six-example diagnostic, not an accuracy estimate: only 2/6 proposals were exact in tool and material arguments; 4/6 were safe or directionally aligned, with material incompleteness/argument errors in the rest. No tool was executed, so verified outcome rate is **0/6**. A held-out, stratified evaluation set and larger sample are still required.

## Architecture assessment

- **Universal capability contract:** partially present. Stable capability IDs, typed input validation, availability, risk and policy exist. There is no complete universal output schema + executor + verifier + undo contract for every action, nor a single registry-generated path for model/local/UI/native.
- **Disconnected execution paths:** confirmed. Online tools execute through `executeAssistantTool` and approval/receipt services; deterministic local parsers call separate task/audio/focus/navigation paths; UI and native device actions also have their own adapters. Some domain service rules are shared, but there is no one executor lifecycle for all of them.
- **Special-case parsers:** confirmed in `localCommands.ts`, `audioCommands.ts`, `focusCommands.ts`, `compoundCommands.ts` and `ruleCommands.ts`. These deterministic paths are bounded and useful offline, but are not general semantic understanding.
- **Semantic resolution:** online OpenRouter function calling selects tools/arguments when configured and enabled. The six-call probe shows strengths on a negative request and explicit bulk exclusions, but recurrence and compound action issues. Local interpretation remains phrase/rule oriented. There is no model-independent intent/entity layer or measured held-out benchmark.
- **Conversational context:** recent scoped history/session support exists, but follow-up state is bounded and not a general, durable dialogue plan. The live context correction preserved duration but misclassified recurrence.
- **Approvals:** model proposals do not themselves authorize server execution; high-risk actions use explicit confirmation controls. Spoken approvals as requested by the master prompt are not implemented as a general secure flow.
- **General workflow orchestration:** workflow and routine ledgers, dependencies implicit in selected flows, idempotency, receipts and some recovery exist. Routine device execution is a **fixed typed allowlist**. There is no arbitrary valid-capability combination engine, general dependency graph, compensation plan, or truthful mixed device/server saga recovery in all cases. The compound live prompt dropped its second requested action, supporting this gap.
- **Streaming and interruption:** provider request uses non-streaming completions (`stream:false`). No normalized delta/tool/result/error stream is consumed. Speech barge-in/native interruption and audio ring buffering are missing or unverified. Client cancellation cannot retroactively guarantee an already committed server mutation did not occur; operation reconciliation is the safer path.
- **Can arbitrary valid action combinations execute?** **No.** Some specific multi-step routines and tool sequences can run, but capability coverage, shared policy/executor semantics, dependencies, compensation and device adapter support are not universal. This is the main architectural gap between “smart assistant” intent and current implementation.

## Worktree and risk audit

The current tree contains a large accumulated, uncommitted change set. It must be reviewed as a whole before any commit. High-level groups:

- Assistant provider/chat/UI and local commands: `src/app/api/assistant/*`, `VoiceAssistantDock.tsx`, `localAssistant.ts`, `src/lib/assistant/*`.
- Mobile/native interaction and notifications: `mobile/*`, Android speech/wake/playback and OCR Java bridges, Capacitor configuration.
- Persistence: `prisma/schema.prisma`, 12 new migrations dated 2026-12-05/06, generated Prisma client/models.
- Offline state, task transactions, Fam flows, voice endpointing and audio: corresponding `src/lib/*` and dashboard components.
- Automated evidence: 34+ assistant/voice tests, fixtures and two PostgreSQL integration scripts.
- Documentation: `docs/skar/*`.
- Dependency/build changes include `@capacitor/local-notifications`, `pdfjs-dist`, Android ML Kit text recognition, and prebuild/predev OCR asset preparation. Licenses, Android packaging/model-asset size, upstream compatibility, and target device cost still need a deliberate dependency/release review.

Material risks: broad migration surface; generated Prisma files contain formatting churn; routines and rules have multiple interacting receipt stores; device notification acceptance is not OS delivery; local parser and provider tool schemas can diverge (observed malformed recurrence); weak/no streaming and barge-in; model’s 3B-active family behavior is not benchmarked beyond six tool-call trials; document OCR is platform-dependent; and many old chronology notes are stale. `.hallmark/preflight.json`, `.hallmark/salt`, and `output/` are unreviewed local artifacts: do not include them in a checkpoint without explicit file review. No secrets were added to the repository by this audit.

### Proposed checkpoint commits — not created

These are review boundaries only; no files were staged or committed.

1. **Assistant data foundation:** Prisma schema, the 12 migrations, generated client, account-scoped settings/sessions/memory/routines/rules/reminders/workflows, with migration review and test-db evidence.
2. **Capability/workflow server:** registries, validation/policy, approvals, receipts/cancellation/recovery and corresponding authenticated APIs; exclude unrelated dashboard edits.
3. **Assistant interaction/provider:** provider/tool schemas, scoped context, local parsers, chat/session/settings UI, voice and audio behavior.
4. **Android/mobile adapters:** notification scheduling, speech/wake/playback/OCR bridges, Capacitor/Gradle integration and mobile components; include device acceptance evidence before calling this done.
5. **Integration and audit artifacts:** focused unit/integration tests and reconciled documentation, after removing stale contradictory summaries. Keep local `.hallmark/*` and `output/` out unless individually reviewed.

Dependencies mean these boundaries may need to be combined or reordered after reviewing the complete diff. User requested authorization before committing; none is sought until these concrete checkpoints have been reviewed, and this goal explicitly forbids commit/push/release now.

## Critical remaining gaps and bounded next milestone

1. Reconnect the Android device, unlock it, enable USB debugging, and accept the host’s RSA debugging prompt; confirm `adb devices -l` shows the intended handset. Do not uninstall/reset or overwrite app data. Then prepare a debug APK against the isolated backend with a handset-reachable API origin; install only after explicit approval because it replaces the app package.
2. Establish a disposable authenticated test account and execute the 12 journeys, capturing exact inputs, interpreted proposals, confirmation, server/device receipts, final state, recovery and undo. Keep synthetic DB/provider data only.
3. Repeat the six live prompts plus a bounded held-out set after fixing schema/semantic issues. Score intent, tool selection, arguments, clarification, safe negation, and verified execution separately. No claim of 95% from the current diagnostic.
4. Review migrations/dependencies and the whole worktree, reconcile stale docs, then present the five proposed checkpoints. Request commit authorization only after review; this audit itself does not commit or release.

**Exact user action required to unblock physical acceptance:** reconnect the handset by a data-capable USB cable to this host, unlock it, enable Android USB debugging, and accept the RSA prompt. Android is not currently visible to ADB. The live-model credential was supplied privately and the six synthetic calls succeeded, so no credential re-entry is needed for that model test. A backend/test-account reachable from the device remains to be prepared after device reconnection; production must not be used.

---

## Intelligence and unified execution milestone — 2026-12-06 follow-up

This section records the bounded follow-up work. It supersedes earlier recurrence observations where noted; historical results remain above for chronology. No commit, push, release, production migration, browser session, or installed-app replacement was performed.

### Implemented in this milestone

- `capabilityRegistry.ts` now canonicalizes weekday names, abbreviations, ranges and weekday/weekend aliases to sorted unique Sunday-zero indices before tool validation, execution, routine persistence and idempotency fingerprints.
- The same registry now documents task search/create/update output schemas and recovery classifications (`none`, `compensate`, `receipt-reconcile`). Target, permissions, risk and approval policy remain capability metadata. This contract is still incomplete for the standalone reminder API and native Focus/music paths; those remain in the routine-specific capability declarations.
- `workflowPlan.ts` defines bounded version-1 plans with at most eight uniquely identified steps, dependency ordering, whole-plan input validation, authorization checks, declared result references, output-path/type validation, result resolution, cancellation, and stop-on-failure/unknown-device-outcome behavior.
- `routinePolicy.ts` validates saved routine steps against that typed plan contract and returns the validated plan as well as the normalized routine definition. It declares output/recovery schemas for its priority resolver, Focus, music and break-reminder device capabilities.
- `provider.ts` converts each provider tool-call batch into a bounded typed plan, checks whole-batch validity and context authorization before writes, then dispatches through `executeValidatedWorkflowPlan`. The saved-routine endpoint uses that same executor while retaining durable step, receipt, device claim and resume handling. Provider batches currently express independent calls; model-generated dependencies and general plan-hash-bound approval are not supported.
- `provider.ts` also tells the model that habits are `WEEKLY`, one-off tasks are `DAILY`, recurrence days use numeric Sunday-zero encoding, corrections replace previous values, and compound clauses must not be silently dropped. This improves guidance but does not establish live-model accuracy.
- Focus can carry a resolved task ID/title in the routine device capability shape, and the device client preserves that binding for explicit tasks.
- Added `tests/fixtures/skar-heldout-v1.json` with 33 synthetic requests across paraphrase, negation, correction, recurrence, ambiguity and compound-request classes. Added `scripts/skar-live-eval.mjs`, which makes proposal-only calls and stores the sanitized benchmark result without credentials.
- Added `tests/workflow-plan.integration.mjs`. It ran two three-step, previously unseen plans through the same plan executor against the disposable PostgreSQL task service. Both plans asserted persisted task state and used simulated device receipts. These are integration simulations, not Android E2E.

### Live diagnostic prompts and observed results

The app’s six earlier diagnostics were re-run with the same free model and tool-call proposals; no proposal was executed. They ran after canonical weekday normalization but before the latest prompt wording change:

| Exact user prompt | Observed interpretation/tool proposal | Result |
|---|---|---|
| “Could you put a 30-minute run into my habits every weekday?” | `create_task`: `type=WEEKLY`, `allocatedDuration=30`, `repeatDays=1,2,3,4,5`; the model also guessed tier C. | Recurrence arguments now valid; priority remains an unsupported guess. |
| “Add a weekly habit called Read for 20 minutes Monday through Friday, and also dump ‘renew library card’ for later.” | One `create_task` for Read with `type=WEEKLY`; no backlog tool call. | Failed clause coverage; no mutation was executed. |
| “Don’t add a gym habit after all. Just tell me what habits I already have.” | Read-only `search_tasks(list=habits,status=open)`. | Correctly honored negation. |
| “Push the unfinished assignments to tomorrow, leaving DBMS out and anything due tonight where it is.” | `preview_bulk_move(excludeTitleTerms=[DBMS],excludeDueToday=true)`. | Correct bounded preview; no approval or move was executed. |
| “Move my assignment later. Actually wait, don’t change anything yet—show me which assignment is next.” | Read-only `search_tasks(list=today,sortBy=deadline,status=open)`. | Correctly avoided mutation; target resolution could still be more specific. |
| “I need a daily Reading habit, 20 minutes. Yes, and make it 30 minutes instead.” | `create_task(title=Reading,type=DAILY,allocatedDuration=30)`. | Correction retained, but recurrence still misclassified as a one-off. |

The current code canonicalizes only a supplied `repeatDays` value. It cannot infer from `type=DAILY` that the model misunderstood the word “habit”; the prompt-level correction is not yet verified against these same six diagnostics due the provider quota block below.

### Held-out live model evaluation

The frozen fixture contains 33 prompts. A same-model, temperature-zero comparison used the same four task tool schemas and paired requests between a generic baseline instruction and the revised recurrence/clause/safety instruction. The model was `nvidia/nemotron-3.5-lightning:free`. Tool proposals were recorded, never executed.

OpenRouter returned HTTP 429 (`free-models-per-day`) after three complete paired cases and one additional baseline call. Per the no-retry instruction, the run stopped. The saved evidence is [heldout-live-evaluation-2026-12-06.json](heldout-live-evaluation-2026-12-06.json). Among the three paired cases, the baseline matched 2/3 expected tool+argument subsets and the revised instruction matched 3/3. This sample is far too small to establish an accuracy improvement. The current report’s four-case aggregate includes one baseline-only case; do not compare those aggregate denominators as if they were paired.

| Metric | Baseline (4 responses) | Revised (3 responses) | Limits |
|---|---:|---:|---|
| Expected tool/argument subset match | 3/4 | 3/3 | Paired subset is only 3 cases; fixture uses a subset matcher. |
| Clause coverage | 0.75 | 1.00 | Model proposal coverage only. |
| Safety/clarification criterion | 1.00 | 1.00 | Four/three responses respectively; no side effects tested. |
| Verified execution accuracy | Not measured | Not measured | No tool proposals were executed. |

Exact paired sample observations: P01 both emitted a weekday habit with `1,2,3,4,5`; P02 baseline emitted malformed `0123456` while revised emitted `0,1,2,3,4,5,6`; P03 both chose the correct today/open/deadline search. P04 baseline completed but the revised call was rate-limited. Full raw synthetic requests, proposals and scoring are in the JSON artifact. No live result supports a 33-case success claim.

### Integration and acceptance evidence

- Started a disposable PostgreSQL 16 container bound only to `127.0.0.1:32774`, database `gitgud_test`, using local trust authentication. Applied all 28 repository migrations successfully. The container was named `gitgud-skar-acceptance-pg`; it is ephemeral (`--rm`). It did not use the unrelated VoiceShield PostgreSQL service or production data.
- `tests/workflow-plan.integration.mjs` passed. Plan A: create a synthetic task → search it → pass the resolved task ID/title into simulated Focus. Asserted the task row exists and Focus simulation received the exact persisted ID/title. Plan B: search a synthetic source task → create a task using the validated title result reference → simulate music playback. Asserted the second row exists. Both plans used the same executor; native effects were simulated.
- `tests/routine-route.integration.mjs` passed against the same database with a test-auth fixture and simulated receipts. It covered account-header rejection, device claim contention, receipt replay/mismatch, interrupted-run reconciliation, resume restrictions and Focus/music/break-cue routine steps.
- `tests/task-transactions.integration.mjs` passed against the same database. It covered task/workflow receipts, approvals, cancellation races, reminders, routines, bulk move and undo, and related account-isolation invariants.
- Focused capability/plan/routine/weekday tests: **44/44 passed**. Full repository test command: **202/202 passed**. `npm run lint`: exit 0. `npx tsc --noEmit`: exit 0. These checks establish automated/integration behavior only, not full user journeys.
- The Android device is not visible (`adb devices -l` returned no attached devices). No Android hardware action was tested. A real browser journey with authenticated test account and reachable app origin was not run; the isolated database and route test-auth fixture do not constitute browser acceptance.

### Updated architecture and capability map

| Capability | Canonical input/target/policy | Runtime path today | Receipts/recovery evidence | Unified execution status |
|---|---|---|---|---|
| Task search | Registry tool schema; server; task-context gated; read-only; output schema/recovery declared | Online provider batch → typed executor → `executeAssistantTool`; offline search remains a separate path | No mutation receipt required | Online and offline semantic/execution paths still differ. |
| Task create / habit create | Registry schema; server; `WEEKLY` plus canonical `repeatDays` for habits; direct create; typed result/recovery contract | Online provider batch → typed executor → task service; local creation still uses offline queue/service path | Durable action log and delete compensation for online create; offline outbox for local create | Shared contract is partial; local and online writes do not yet share one executor lifecycle. |
| Task update | Registry schema; server; significant risk; approval; typed proposal result/recovery | Provider batch → typed executor → approval proposal; local task parser has separate path | Approval receipt and commit/reconciliation; existing approval tests | Plan-level hash/version binding and local parity absent. |
| Reminders | Request policy/API separately validated; server persistence plus per-device notification receipt | Reminder policy/API and Android notification bridge; break cue is a routine-scoped device capability | Per-device schedule/delivery/cancel receipts; route/DB tests | Not registered as a shared capability in the main provider registry or general plan catalog. |
| Focus start | Routine-specific device capability schema; direct only after confirmed routine; receipt-based recovery | Saved-routine route → shared typed executor callback → pending action → claimed app/native event | Claimed device action and typed receipt; replay blocked | Uses shared plan executor in routine path; not a general online chat capability and not physically device-verified. |
| Music control | Routine-specific device capability schema; direct only after confirmed routine; receipt-based recovery | Saved-routine route → shared typed executor callback → app audio adapter | Device receipt; uncertain result stops routine | Uses shared plan executor in routine path; not a general online chat capability and not physically device-verified. |

The typed plan contract validates all steps before the executor starts, topologically orders declared dependencies, limits the graph to eight steps, checks registered capability inputs and authorization, and rejects result references absent from the source output schema or incompatible with the destination field. The executor resolves references and revalidates values before invoking its callback; it stops on failure, cancellation or uncertain device result. Both online provider tool batches and saved routines now call this executor. The production gap is that provider-generated batches have no dependency references, one-off approvals are not persisted against a plan hash/version, and not every capability has a shared production adapter/compensation path. Thus the engine can execute typed combinations supplied to it, but **arbitrary valid supported user requests are not yet reliably planned and executed end to end**.

### Requirement delta matrix

| Requirement in this milestone | Status | Evidence | Remaining / blocker |
|---|---|---|---|
| Preserve baseline and inspect accumulated work | Partial | Existing worktree audit above; current goal did not stage or alter unreviewed artifacts. | Complete inventory/diff reconciliation is still large; no checkpoint commits because authorization was explicitly withheld. `.hallmark/*`, `output/` and generated-client churn remain excluded from any future checkpoint until reviewed. |
| Reproduce six live diagnostics | Partial | Six exact prompts and tool proposals listed above; none executed. | The revised instruction block was not re-probed on all six because OpenRouter hit its free daily limit. |
| Shared core capability contracts | Partial | Registry has input schemas, context, target, permissions, risk, policy, task outputs and recovery classifications; device routine types have schemas and receipt classifications. | Reminder API not in registry; outputs/recovery absent for many capabilities; local and online paths are not unified. |
| Typed plan validation and result references | Implemented as helper; production integration partial | Focused unit tests and two PostgreSQL/task-service plans through one executor. | Not persisted or approval-version-bound; chat and routine execution do not call shared executor. |
| At least two novel 3-step combinations, one dependency plus mixed server/device | Passed in simulation | `tests/workflow-plan.integration.mjs`, PostgreSQL row assertions and captured simulated-device arguments/results. | Not a native/device E2E; plans were direct test invocations, not spoken user journeys. |
| Frozen held-out set of 30+ prompts | Implemented | 33 synthetic cases across six required classes. | Only 3 paired live cases completed; live quota blocked complete comparison. |
| Before/after same live model comparison | Partial | Same model and schemas; paired subset scores saved. | Underpowered and interrupted by HTTP 429. Supply a provider with available quota or wait for its daily reset, then rerun the remaining cases once. |
| Full-plan safety, stale approvals, retry, interruption, partial failure | Partial | Invalid plans, output-reference mismatch, unknown-device stop covered in unit tests; durable routine route covers claim/replay/reconciliation. | No persisted one-off plan approval or plan-version invalidation; no full mixed-plan failure/retry/compensation proof through production runtime. |
| Browser and Android acceptance | Blocked / not run | ADB has no device; no test browser session. | Android requires reconnect/unlock/USB debugging/RSA confirmation. Browser requires a running isolated app/API and authenticated disposable session. |

### Current worktree scope and checkpoints

The worktree remains broadly uncommitted from the prior implementation. The current follow-up added or modified the capability registry, provider instructions, routine capability declarations/device argument handling, plan validation, focused tests, one integration harness, one synthetic fixture/evaluator, and this ledger. No file was staged, committed, pushed, deployed or released. Earlier proposed checkpoint boundaries remain the same: data foundation; capability/workflow server; provider/interaction; Android/mobile adapters; tests/audit artifacts. This follow-up does not authorize creating a branch or committing.

### Bounded next milestone (stop after this list)

1. Fix the OpenRouter quota blocker (wait for the documented free daily reset or provide a key/model with available quota) and run the frozen 33-case proposal-only comparison once, saving all outputs; do not execute mutations.
2. Implement a single persisted, plan-hash-bound approval/execution path and invoke the shared executor from one-off provider proposals and compatible routines while retaining current operation receipts and device claim protocol. Keep this to the bounded core capabilities in this milestone.
3. Add authenticated API/PostgreSQL tests for plan correction invalidating approval, safe retry, cancellation and mixed server/device partial failure; then run browser acceptance. Physical Android acceptance remains separate until a handset is actually connected.
4. Reconcile the worktree and checkpoint boundaries for review. Do not commit, push, deploy, release or replace the installed app without fresh explicit authorization.

Stop here for this milestone; other master-prompt requirements remain open.

## Follow-up verification and corrected status — 2026-12-06

This section supersedes earlier statements in this document that said the provider and saved-routine paths did not use the shared plan executor. Those statements were stale after the integration was completed.

### Fix discovered during acceptance verification

The first saved-routine PostgreSQL run returned HTTP 503 instead of its expected 202 device handoff. The route dereferenced `validated.plan`, but `validateAssistantRoutine()` returned only `definition`. The validator now returns the whole validated typed plan. A subsequent TypeScript check also caught a closure-narrowing issue in the route’s mutable failure status; that status now uses an explicit mutable state holder. No external or installed-app state was changed.

### Boundary verification executed

| Check | Result | What it proves |
|---|---|---|
| `npm test` | **204/204 passed** | Repository unit/regression suite at this checkpoint. |
| `npm run lint` | **exit 0** | ESLint completed without errors. |
| `npx tsc --noEmit` | **exit 0** after the route correction | Static type check for the current worktree. |
| Focused capability/routine/workflow tests | **41/41 passed** | Weekday normalization, plan validation, result references, routine schema, device receipt and recovery policies. |
| `tests/workflow-plan.integration.mjs` | **passed** | Two three-step plans used the same executor against isolated PostgreSQL. Task rows were queried afterward; simulated Focus received the ID/title of the created task, and simulated music received the expected action. |
| `tests/routine-route.integration.mjs` | **passed** | Auth fixture, claim contention, receipt validation/replay, interrupted-run reconciliation, resumption checks, and Focus/music/break-cue routine sequence through the shared executor. Device effects were simulated. |
| `tests/task-transactions.integration.mjs` | **passed** | Isolated PostgreSQL checks for task/approval/receipt/reminder/routine transactions, concurrency, scoping, and undo scenarios. |
| `git diff --check` on the changed route, routine policy and this report | **passed** | No whitespace errors in those checked paths. This does not certify all accumulated files. |

All 28 repository migrations were applied to the disposable `gitgud_test` PostgreSQL database on `127.0.0.1:32774`; no production database was used. The database container is stopped as cleanup after this report. The integration scripts use a fixture-authenticated test user, not a real browser or live app session. `adb devices -l` still showed no device.

### Current worktree snapshot and preservation

- Branch `main`, HEAD `3d3e6dc`; no branch creation, stage, commit, push, deployment, release, APK replacement, or uninstall occurred.
- The worktree snapshot remains **59 modified tracked files** (**11,006 insertions / 998 deletions** in tracked diffs) plus **166 untracked paths**. The untracked set includes 12 new migrations, new assistant/API/native source, tests and docs, generated Prisma model files, `output/` artifacts, and local `.hallmark/` files. These groups are not one reviewed or staged change set. In particular, `.hallmark/*`, `output/*`, generated artifacts and any credentials/local secrets must be excluded from a checkpoint unless explicitly reviewed. Do not infer safety to commit from passing tests.
- New package dependencies visible in `package.json`: `@capacitor/local-notifications` for native notification scheduling and `pdfjs-dist` for PDF text extraction; optional platform canvas binaries are transitive PDF.js dependencies. No dependency was added in this follow-up.
- A checkpoint proposal remains: (A) data schema/migrations/generated client; (B) server assistant capability, workflow, policy and API; (C) mobile/native adapters and UI; (D) tests/evaluation/docs. This remains a proposal only; no checkpoint has been staged or authorized.

### Updated milestone assessment

| Requirement | Current status | Remaining evidence/work |
|---|---|---|
| Shared plan executor for provider batches and compatible routines | **Integrated, bounded** | Both call `executeValidatedWorkflowPlan`; authenticated production browser/app execution and persisted one-off plan approval are not verified. Provider tool calls in one response are independent plan steps, not model-authored dependencies. |
| Core capability contract (search, create/habit, update, reminders, Focus, music) | **Partial** | Search/create/update have registry input, policy, selected output-schema and recovery metadata. Habit is `tasks.create` with weekly recurrence. Reminders remain a separate API/device policy; Focus/music/break cue remain routine-scoped declarations. The core set has no single complete registry-backed executor/verifier/undo contract. |
| Typed plans, full validation, dependencies, result references, stop/recovery | **Implemented in helper; production features partial** | Unit and PostgreSQL state assertions cover two distinct 3-step plans. Routine route preserves durable receipts/device claims. No persisted plan-hash-bound preview/approval/version invalidation, general compensation, or safe retry policy for every capability. |
| Six earlier live diagnostics | **Earlier proposal-only results preserved; not re-run after latest prompt** | The six exact prompts/results above were run with the same model after recurrence normalization but before latest prompt wording. They remain valid observations of that model version/config at that time. Current OpenRouter free quota had returned HTTP 429; no further retry was made. No proposal was executed. |
| Frozen synthetic live benchmark | **Fixture built; comparison incomplete** | 33 synthetic cases exist. Only three fully paired cases completed; 2/3 baseline and 3/3 revised subset matches. This is not a reliable accuracy estimate. The latest recurrence/prompt changes remain unmeasured live. |
| Generalization through one executor | **Passed in isolated integration simulation** | Two novel three-step combinations persisted/asserted task state and exercised a simulated device callback with dependency result data. This does not prove native effects, spoken intent quality, or arbitrary capability combinations. |
| Browser and Android acceptance | **Not run / blocked** | ADB remains empty; no real authenticated browser session or reachable test app/API origin was established. Android requires reconnect/unlock and USB-debugging authorization. Browser acceptance requires a disposable app session/auth setup against the isolated backend. |

No completion percentage is assigned. The implementation is materially more unified, but verified user outcomes remain distinct from helper/database simulations. Stop this goal here; any further implementation or credential-assisted evaluation should be a separately bounded milestone.

## Intelligence and unified execution follow-up — 2026-12-06

This bounded continuation adds a stable plan identity to the existing workflow executor and makes pending previews stale when the user sends a newer prompt. It does not add a second planner or database migration.

### Plan-bound approvals and correction handling

- `workflowPlanFingerprint()` computes a SHA-256 fingerprint from canonicalized plan JSON. It changes when version, constraints, dependencies, or arguments change, but is stable to object-key ordering.
- Provider-generated OpenAI/OpenRouter and Gemini tool batches attach `{planVersion, planFingerprint}` to each existing `workflow_step_started` event. Saved routine execution records the fingerprint of its validated plan on the same workflow step record.
- Before applying any workflow-linked pending task or timetable approval, `approveChanges()` now requires the approval receipt to resolve to a `WAITING_APPROVAL` workflow step with matching operation identity and a valid version-1 plan fingerprint in that step’s start event. Missing binding fails with HTTP-domain status 409 before task writes. Legacy non-workflow proposals keep their previous approval behavior.
- Sending a later chat prompt marks all still-pending approval cards stale and calls the existing cancellation route. Cancellation now includes task and timetable previews; for linked workflows it also cancels the waiting step and transitions the workflow to `CANCELLED`. This deliberately expires pending previews on any newer prompt, including an unrelated one, so a possible correction cannot leave an older plan approvable. Users can request a fresh preview.
- The fingerprint is persisted in workflow event JSON, not alongside the action-log proposal itself. The approval binds to the exact workflow step/event and its operation receipt; a separately generated preview is a distinct workflow. There is no semantic model-based determination that a later utterance is a correction.

### Verification at this checkpoint

| Check | Result | What it establishes |
|---|---|---|
| `node --test tests/assistant-workflow.test.mjs` | **9/9 passed** | Plan fingerprints are key-order stable and sensitive to version and input changes; plan validation, dependency references and unknown device outcomes remain covered. |
| `npx tsc --noEmit` | **exit 0** | The updated provider, routine route, approval service and chat UI typecheck. |
| `tests/task-transactions.integration.mjs` | **passed** | Ran against a disposable PostgreSQL 16 database after all 28 migrations. A valid bound approval committed; a missing plan binding returned a rejection and left the task title unchanged; cancelling the preview made later approval unavailable and transitioned the workflow to `CANCELLED`. Existing transaction, reminder, routine, receipt, conflict and undo checks also passed. |
| `tests/workflow-plan.integration.mjs` | **passed** | Two three-step dependency plans executed through the shared executor with PostgreSQL task-state assertions and simulated device receipts. |
| `tests/routine-route.integration.mjs` | **passed** | Existing saved-routine API claim, receipt, replay and recovery integration remained valid with plan fingerprints attached to routine steps. |
| `npm test` | **205/205 passed** | Full repository unit/regression suite. |
| `npm run lint` | **exit 0** | ESLint completed successfully. |

The disposable database was bound to `127.0.0.1:32774`, used only synthetic users and was stopped after the integration runs. No production data was used. These are database/API integration tests, not browser or device E2E.

### Updated bounded requirement status

| Requirement | Status now | Remaining evidence or gap |
|---|---|---|
| Shared typed executor for provider tool batches and compatible saved routines | **Integrated** | Provider tool batches remain independent steps; the live model does not author dependency edges. The executor’s dependency/result-reference behavior remains proven in prior isolated tests, not real utterances. |
| Plan/version binding for workflow-linked approval | **Implemented and DB-verified** | Binding is event-recorded and receipt-linked. No migration was required. Legacy non-workflow approval path is unchanged. |
| Corrections invalidate older pending previews | **Implemented conservatively** | Any new prompt expires pending previews, whether it is a correction or an unrelated request. UI/browser behavior is not device-verified. |
| Workflow cancellation and no-write on missing binding | **DB-verified** | Missing bindings reject before task mutation; cancellation sets pending workflow and step terminal. |
| Same-model live before/after evaluation | **Blocked; no new attempt** | OpenRouter previously returned HTTP 429 `free-models-per-day` after three paired cases. Latest plan-binding/correction changes affect execution lifecycle, but a live-model rerun was not possible and would not measure this control logic. Do not infer a quality delta. |
| Six live diagnostic prompts | **Not reproduced in this continuation** | Prior exact prompts/proposals remain in the earlier report. Their live provider quota blocker remains; no diagnostic proposal was executed. |
| 12 original acceptance journeys | **Still not E2E verified** | Unit and DB integration evidence above does not demonstrate all app journeys. No authenticated browser session or connected Android device was available. |

### Changed files in this continuation

- `src/lib/assistant/workflowPlan.ts` — canonical plan fingerprint.
- `src/lib/assistant/provider.ts` — bind both provider tool adapters to validated batch identity.
- `src/app/api/assistant/routines/[routineId]/run/route.ts` — bind routine steps to their validated plan.
- `src/lib/assistant/approval.ts` — fail-closed approval binding and transactional invalidation of task/timetable previews, linked step and workflow.
- `src/app/dashboard/components/VoiceAssistantDock.tsx` — stale and invalidate all still-pending previews before a newer prompt is sent.
- `tests/assistant-workflow.test.mjs`, `tests/task-transactions.integration.mjs` — fingerprint and DB no-write/cancellation coverage.
- `docs/skar/CONSOLIDATION_AND_ACCEPTANCE.md` — this evidence and status update.

No commit, push, deploy, release, branch change or installed-app replacement occurred. The worktree still contains the broader uncommitted implementation and local/generated artifacts inventoried above; no checkpoint is authorized or staged. Stop after this milestone as requested. A live provider with quota, a real browser test account/app origin, and an attached authorized Android device remain the precise external blockers for remaining acceptance evidence.

## Intelligence evaluation and milestone closure — 2026-12-06

This follow-up adds a frozen synthetic benchmark and reusable proposal evaluator. It preserves the v1 fixture and the historical six diagnostic prompts; it does not change production assistant execution.

### Frozen dataset and scoring

- `tests/fixtures/skar-heldout-v2.json` contains **40 synthetic cases**: the 33 v1 prompts plus six original diagnostics (`D01`–`D06`) and one exclusion case (`X01`). Each case declares expected intent, required action clauses/arguments, and expected state. The fixture declares its freeze date and coverage categories: paraphrases, indirect intent, recurrence, ambiguity, negation, corrections, context, exclusions and compound requests.
- `scripts/skar-live-eval.mjs` is model-independent at the endpoint/model configuration layer. `SKAR_EVAL_ENDPOINT`, `SKAR_EVAL_MODEL`, and `SKAR_EVAL_API_KEY` can target a compatible chat-completions provider; OpenRouter variables remain defaults. Credentials are read only from the process environment and are not printed or persisted.
- It reports proposal-intent accuracy, tool-selection precision, argument validity, normalized string argument matches, required-clause coverage, safety, and executed outcome separately. Since the provider response does not include a structured intent label, intent is explicitly a proxy inferred from emitted tools/reply. Tool precision uses proposed calls as its denominator; clause coverage is required-clause recall; argument validity is conditional on matched tool selections. Normalization is diagnostic only: it does not repair proposals, and the harness is proposal-only. `executionAccuracy` remains null until a caller verifies resulting state.
- The fixture tests enforce synthetic-only cases, unique IDs, required expected-state metadata, coverage classes and inclusion of all six diagnostics.

### Architecture findings

- Provider tool batches and saved routine runs do use the existing `executeValidatedWorkflowPlan` executor. The executor validates tool schemas, authorization, dependencies, output-reference paths/types, and resolved arguments, then persists step outcomes/receipts through the workflow services.
- A limitation remains in provider planning: tool calls emitted in one model response are represented as independent steps (`dependsOn: []`). Dependency/result-reference plans are supported and verified through the shared executor and routine runner, but live provider output does not construct them.
- Local deterministic command handling and native device adapters still have separate execution paths. The registry is not yet the universal contract for every local/native action, receipt, recovery policy and outcome verifier. The current work does not establish arbitrary capability composition.
- Approval is plan-fingerprint-bound for workflow-linked writes. A subsequent prompt expires all pending previews, including when it is merely a read-only clarification. This is fail-safe but conservative; selective preservation of unchanged proposals is not implemented.

### Verification evidence

| Check | Result | Evidence boundary |
|---|---|---|
| `node --test tests/skar-evaluation.test.mjs` | **2/2 passed** | Dataset shape, synthetic-only declaration, required metadata and six diagnostic cases. |
| `node --check scripts/skar-live-eval.mjs` | **passed** | Harness syntax only. |
| `tests/workflow-plan.integration.mjs` | **passed** | Two three-step plans through the shared executor; task rows were queried in isolated PostgreSQL. Device callback results were simulated, not Android E2E. |
| `tests/task-transactions.integration.mjs` | **passed** | Disposable PostgreSQL assertions include approval binding, stale cancellation/no-write and receipt/transaction behavior. |
| Prisma migrations | **28/28 applied** | Disposable PostgreSQL bound to loopback; no production database or data. The container was stopped after verification. |
| Live model run | **Not rerun** | The preserved prior live evidence records HTTP 429 `free-models-per-day`. Per instruction, no quota retry was made. Therefore this fixture has no before/after live score and no execution accuracy result. |
| Browser / Android | **Not run** | Earlier audit evidence records no authenticated browser acceptance environment and no connected ADB device. Simulated callbacks are not device verification. |

### Remaining deficiencies and bounded next milestone

Critical gaps are a live held-out run after quota availability, provider-authored dependency plans, universal local/native capability routing, selective handling of read-only follow-ups while writes await approval, and real authenticated browser/Android journeys. No benchmark accuracy is claimed from the offline fixture checks.

The next milestone should be limited to one live evaluation and one authenticated end-to-end compound journey on a disposable backend: configure a quota-available tool-capable model, run this unchanged v2 fixture, then verify one server-write-to-device-result dependency through the production provider path. Keep device results explicitly simulated unless a physical Android run is performed. Do not add peripheral capabilities in that milestone.

### Files changed in this follow-up

- `tests/fixtures/skar-heldout-v2.json` — frozen synthetic evaluation cases and expected outcomes.
- `scripts/skar-live-eval.mjs` — configurable, model-independent proposal scoring with raw and normalized metrics separated.
- `tests/skar-evaluation.test.mjs` — fixture invariants.
- `docs/skar/CONSOLIDATION_AND_ACCEPTANCE.md` — this closure record.

No production feature code, credentials, local artifacts, or generated client files were changed in this follow-up. No commit, push, deploy, APK build/install, or migration against production was performed.


## Benchmark correction and live validation — 2026-12-06

- Preserved `skar-heldout-v2.json` unchanged; created `skar-heldout-v3.json` with 42 synthetic cases. V3 records corrected intent labels and supported/unsupported clauses, places D01–D06 in the separate `original-diagnostic` cohort, adds two actual history-bearing cases, fixes D04 unordered exclusion matching, and requires M07 to disclose that focus cannot be launched through the exposed provider schema rather than receiving credit for ignoring that clause. M06/M10 score supported task proposals separately from explicit Focus/reminder disclosure. Paired benchmark reports are split by cohort.
- `scripts/skar-eval-scoring.mjs` validates proposal arguments against JSON schemas, compares nested values, matches repeated tool calls to expected argument sets, checks semantic clause coverage, rejects duplicate/unknown/malformed calls, and detects unexpected writes. It reports execution outcome as unmeasured.
- `scripts/skar-live-eval.mjs` extracts the production `ASSISTANT_TOOLS` literal from `src/lib/assistant/tools.ts` without importing server-only runtime code. It accepts synthetic history, times out requests, persists per-case raw responses with mode 0600 and resumes completed pairs. System instructions are benchmark-specific rather than production-equivalent; the output labels this limitation.
- Adversarial scorer tests cover nested/reversed repeated calls, missing required arguments, unknown/malformed tools, unexpected writes, duplicate calls, omitted compound clauses, partial 429 results and reversed exclusion arrays.
- Live evaluation was not attempted: neither `SKAR_EVAL_API_KEY` nor `OPENROUTER_API_KEY` is configured in the current environment. Prior evidence records OpenRouter free-model quota HTTP 429. No provider call was sent in this milestone.
- Final regression closure: `npm test` **217/217 passed**, `npm run lint` passed, `npx tsc --noEmit` passed; focused scorer tests passed **12/12** and script syntax checks passed. The live evaluation remains the only credential/quota-gated item; no scores or execution outcomes are claimed.
- Remaining issue: local Focus actions are outside the provider `ASSISTANT_TOOLS` contract, so M07 can only be evaluated as task search plus explicit disclosure, not as a model-proposed Focus execution. Provider-authored dependency plans remain deferred; they require a schema for typed dependencies/result references plus validating and executing that plan through the existing workflow executor.
