# Skar assistant: current implementation reference

Updated: 2026-12-06. This document describes the current repository state, including unfinished work. It is a code-grounded handoff for deciding what to build next, not a claim that Skar 2.0 is complete.

## What Skar is today

Skar is GitGud's voice and text assistant. It is an interface to a limited but growing part of GitGud, rather than a general-purpose system assistant. There are two execution paths:

1. A deterministic, on-device/web-client command parser handles a limited set of English task commands and can work without an online model.
2. Optional online AI interprets more varied language and calls a registered set of server-side tools. The user's OpenRouter key is encrypted and stored by GitGud. Online requests are disabled until the user explicitly opts in.

Natural conversation, mixed text and speech input, user-defined sessions, approval previews, timetable parsing and an Android wake-word service already exist. Explicit preference memory, Android local reminders (one-time or recurring on selected weekdays), and a restricted saved-routine manager are implemented in source with opt-in/permission checks. Chat can draft and save a routine after review, and can find an exact saved routine name, show its current steps and invoke the authenticated runner only after a separate **Run routine** confirmation. Universal feature coverage, cross-device reminders, multi-turn routine refinement, complete multi-step workflow execution and measured device performance remain incomplete.

## User interaction path

The shared chat component is `src/app/dashboard/components/VoiceAssistantDock.tsx`. It supports text, speech input/output where platform APIs permit, copy/paste, per-message copy/delete, Markdown export/share, starred sessions and local/online settings.

Chat sessions are keyed by account ID and persisted in browser/app `localStorage` as `gitgud-assistant-sessions-<userId>`. Each session has a UUID, starred flag and message list. Creating a session retains the current session and starred sessions; older unstarred sessions are discarded. Switching sessions clears in-memory follow-up references. Sessions remain local by default and are not encrypted; a separate opt-in can sync bounded transcripts to the account. The server applies retention and merge rules, but synchronized transcripts are not end-to-end encrypted and do not restore live approval controls, pending workflows or voice state. The online model receives only the recent bounded history sent with the current request, then further filtering is applied server-side.

The current prompt maximum is 5,000 characters (`src/lib/assistant/chatLimits.ts`). At most nine history messages are sent. Assistant HTTP requests have a 220,000-byte UTF-8 cap and require a request ID. Invalid JSON, roles, history content, oversized prompts, or malformed IDs are rejected before provider calls. Offline chat can separately list recurring habits and inspect queued task-sync changes without contacting an online model.

### Voice input/output

- In-app speech recognition and text-to-speech use the wrappers in `src/lib/voice/speech.ts`; actual engines and behavior depend on the device/browser.
- The dock supports configurable follow-up listening for 30 seconds, 1, 2 or 5 minutes after a spoken reply; speech activity refreshes the idle timeout. The preference is stored per account on this installation. Leaving the visible app or disabling follow-up listening releases the microphone; Android wake listening has a separate lifecycle.
- There is no streaming transcription-to-model pipeline or proven full-duplex/barge-in support. In-app speech endpointing now waits 2 seconds after meaningful speech and extends to 5 seconds for filler-only/noise transcripts; filler-only transcripts are not submitted as commands. This is heuristic endpoint logic, not calibrated confidence, and native/device behavior still needs physical-device validation.
- The assistant must not claim an action succeeded merely because the model said so. Tool receipts, approval state and visible GitGud state drive the UI response.

### Android wake phrase

Android implements the opt-in “Skar” wake path in `android/app/src/main/java/com/gitgud/app/GitGudWakeService.java`, `SkarInteractionService.java` and related voice bridge code. It uses Vosk's small English model (downloaded on first use, SHA-256 checked) in an Android microphone foreground service. The wake service only resumes when enabled and selected as Android's digital assistant. It shows an ongoing notification with a stop action and hands the interaction into GitGud after wake detection.

This is subject to Android microphone/foreground-service/notification permissions, system assistant selection, battery policy, OEM restrictions and Android process lifecycle. It is not a universal always-on promise, does not promise surviving force-stop, and is not verified on a physical device in the current work. Browser recognition is foreground/browser-dependent.

## Local command handling

`src/lib/assistant/localCommands.ts` normalizes speech text (including leading “Skar”) and recognizes a bounded set of command shapes: greetings/help, task lists, progress/next-task queries, create task/daily habit/backlog item, move, rename, priority changes, completion/undo and delete. It supports natural variants for some intents and spoken ordinals one through five when choosing among displayed candidates. The deterministic fast path refuses known negated/chained requests and unclear destinations instead of partially executing them. The component resolves ambiguous task references against current follow-up choices and delegates actions to `src/app/dashboard/components/localAssistant.ts` and task APIs.

On mobile, `src/lib/assistant/focusCommands.ts` recognizes natural local start (1–180 minutes), pause, resume, stop/reset and status/remaining-time questions. It dispatches to the same timer state shown in `mobile/Focus.tsx`; pause/resume/stop report when no matching active timer state exists, and status distinguishes running, paused, complete and idle. These commands do not require online AI. Control events are in-process; the validated timer snapshot persists through app process restart, but no OS completion alarm is scheduled.

This parser is predictable but not broad natural-language understanding. It does not mean every UI operation is available offline. Ambiguous or unsupported utterances should prompt clarification rather than be silently converted to a different operation. Reminder requests require a clear explicit future time; one or multiple selected weekdays can recur weekly using separate Android local notifications after OS permission. Vague requests are clarified and browser-only sessions are told reminders are unavailable. Multi-action and negation tests cover a few unsafe examples; this is not a general semantic classifier or a held-out accuracy evaluation.

## Online AI configuration and request flow

### Configuration

In Assistant settings, a user enters an OpenRouter model ID and API key. The connection API (`src/app/api/assistant/connection/route.ts`) validates model/key shape and verifies the key with OpenRouter. The key is encrypted using AES-256-GCM with a per-user AAD and a key derived from `NEXTAUTH_SECRET` by HKDF (`src/lib/assistant/openRouterConnection.ts`). The browser receives connection status and model only; it does not receive the plaintext key.

Saving a key does not enable model calls. `AssistantSettings.onlineEnabled` defaults to `false`. A separate user toggle writes consent to the database. The chat endpoint fails closed if that setting is false, missing or unavailable. Removing a provider key also turns online AI off. Each user can supply their own model ID and key; rate limits, quotas, model availability, tool-calling support and provider retention policies are external and can change.

### Request and provider execution

1. `POST /api/assistant/chat` authenticates the user, checks the account-binding header and applies a process-local rate limit.
2. The request validator enforces UTF-8 body, prompt, history and request-ID bounds.
3. The server confirms persisted online consent, loads that user's encrypted connection, decrypts it server-side and chooses the configured OpenRouter model.
4. `src/lib/assistant/contextPolicy.ts` classifies the request as task, schedule, productivity, Fam or general conversation. Only matching data domains are loaded. Conversation history outside the selected domain is filtered.
5. The provider adapter in `src/lib/assistant/provider.ts` sends the request to the OpenRouter-compatible chat-completions endpoint with the registered tool schemas. The model is allowed bounded tool rounds and bounded request time. HTTP abort signals propagate into provider fetches and pre-write checks.
6. `src/lib/assistant/capabilityRegistry.ts` supplies stable IDs, risk/policy metadata and recursive argument validation. `src/lib/assistant/tools.ts` performs per-user reads, calls existing task services or creates approval previews.
7. The endpoint returns assistant text plus structured tool results, approvals and receipts. The client displays what was proposed or applied and refreshes/synchronizes where appropriate.

General questions are intended to avoid loading personal GitGud records. Task, schedule, productivity and Fam contexts are separate deterministic scopes, but the classifier is pattern-based and not a formal information-flow system. Prompt contents, task titles and provider responses remain untrusted. OpenRouter sees the user's prompt, selected conversation history, and relevant app data when online AI is enabled; the provider controls its own retention and routing.

## Current online capability inventory

The authoritative source is `src/lib/assistant/capabilityRegistry.ts`; the machine-readable mirror is `docs/skar/capability-inventory.json`. It contains 21 online tools, which is not 100% coverage of GitGud's visible actions. The `search_tasks` tool provides a bounded account-scoped task search/filter/sort path only when the request is classified as task-related. The deterministic offline command set can list recurring habits independently of daily task instances. Fam-scoped online requests can prepare an invitation, shared-goal proposal/vote, a member challenge, or a response to an incoming pending challenge; separate explicit buttons call authenticated endpoints, which recheck role/membership or challenge recipient status. Goal proposals still require member votes; challenge contributions remain in the Fam UI.

| Capability | Behavior | Current safety / limit |
|---|---|---|
| `get_scene` | Reads task/schedule/progress fields needed for this turn | Scoped reads; excludes account identity |
| `get_productivity` | Reads XP, tasks done and streak for 1–30 days | Read-only |
| `create_task` | Creates Today, habit or backlog task | Direct write; task service; now has request-derived receipt for exact online tool retries |
| `complete_task` | Completes progress and awards through task service | Direct write; now has request-derived receipt for exact online tool retries |
| `update_task` | Previews a task update | User approval required; exact provider retries now recover the same preview, while database replay behavior still requires integration tests |
| `delete_task` | Previews task deletion | User approval required |
| `uncomplete_task` | Previews undoing progress | User approval required |
| `preview_timetable` | Groups supplied periods into a proposed import | Preview/approval; text input only, no OCR |
| `preview_vellore_timetable` | Deterministically maps supported Vellore slots, weekdays and venues | Preview/approval; Vellore slot mapping only |
| `plan_schedule` | Fits tasks in one supplied availability window | Read/preview; no multi-day optimization |
| `apply_schedule_plan` | Proposes bounded schedule changes | Approval; current planner constraints apply |
| `get_fam_info` | Reads Fam membership/progress | Read-only |
| `propose_fam_invite` | Prepares an invitation for an exact username in an owned/administered Fam | Proposal only; separate send button; authenticated API rechecks role and current membership |
| `propose_fam_goal` | Prepares a Fam goal with exact description and numeric target | Proposal only; separate button submits it for Fam voting; ambiguous network outcome requires checking Fam goals before retry |
| `propose_fam_goal_vote` | Prepares an approve/oppose vote on a specific proposed goal in a Fam the user belongs to | Requires a separate confirmation; approval may activate the goal; ambiguous outcome requires checking Fam goals before retry |
| `undo_last_action` | Proposes supported inverse action | Partial; not every action has a logged inverse |

Tools validate unknown and nested arguments before dispatch. User ID ownership checks remain server-side. The online assistant is not currently a universal executor shared with local parsing or the app's manual UI.

## Action safety, approvals, receipts and cancellation

Task create/complete direct mutations run inside the existing user-locked task transaction and create an `AssistantActionLog` record with the mutation, request ID and operation ID. The provider derives a bounded operation ID from request ID, tool round and call position. The log stores a canonical argument fingerprint. An exact retry returns the stored result; reusing the same ID with different tool/arguments is rejected. Approval and timetable previews now persist the same request/operation identity; an exact provider retry returns the same unexpired proposal, and a replay after approval returns the committed result. The authenticated `/api/assistant/receipt` endpoint reports only committed writes and excludes pending proposals. It still cannot recover a proposal if the whole chat response is lost, and local/native actions remain outside this ledger.

Update/delete/undo/timetable/schedule changes use the existing persisted proposal/approval path where configured. The user sees proposed changes and explicitly approves. Approvals are bounded/expiring and version checked by existing approval code. Local parser actions and native effects do not use the same assistant ledger. **Cancel request** persists an account-scoped cancellation intent, aborts the client fetch, blocks new workflow steps, and checks the intent under the same workflow-row lock immediately before direct task writes. After abort, chat checks the account-scoped action receipt and saved workflow, and reports verified writes, terminal/approval states, or an unresolved outcome separately. A write already holding the row lock may finish first; that receipt wins and the workflow reports the committed result. This is not rollback for an already committed mutation, and native effects/local parser actions do not use this server workflow.

Offline task sync has its own `SyncMutation` receipt model (`src/lib/services/taskMutation.ts`): it uses a user-scoped mutation ID and payload fingerprint to replay exact outcomes and reject altered reuse. This protects supported offline task synchronization, not every Skar action.

## Timetables, planning and reminders

Skar can parse timetable text, the supported VIT Vellore text/slot format, and a bounded subset of pasted iCalendar (ICS). ICS events are parsed locally (the raw calendar is withheld from the model); timed one-off events and simple weekly recurrences with IANA `TZID` are normalized with title, venue, time and recurrence destination, then sent through the existing approval preview. Imports are limited to 50 KB and 60 periods. All-day events, recurrence exceptions, bounded/complex recurrence rules, ambiguous/nonexistent DST times and unsupported time-zone cases are rejected. Screenshot/PDF OCR, arbitrary institution slot dictionaries and complete duplicate/re-import reconciliation are not implemented.

Scheduling currently handles bounded saved weekly availability and previews changes. General assistant turns still lack a dependency-aware multi-day workflow engine, compensation/saga behavior and a complete exam planner. Saved routines can resume only failed or partially committed runs when completed steps are receipt-backed, the routine version is unchanged, and the failed step has no action receipt.

One-time or selected multi-weekday recurring local notifications are scheduled on the current native device after Android accepts permission. The server stores the reminder and all scheduled notification IDs in a per-device receipt. This receipt is not delivery confirmation. Android may delay or suppress notification delivery. Notification taps, dismissals, and 10-minute snoozes are posted as account-scoped action receipts; failed/offline posts are queued locally per account and retried on connectivity or app resume. Reminder details show the last recorded action. The chat offers cancellation on the current device; other devices are not remotely cancelled. Reboot/timezone/permission reconciliation, verified OS delivery, and linked task/class movement semantics are not complete. Browser-only scheduling is explicitly unsupported.

## Saved routines

Assistant settings expose a typed routine builder backed by account-scoped routine definitions, immutable version snapshots and run history. Users can preview and confirm creation, explicitly confirm each run, edit into a new version, duplicate, enable/disable and soft-delete routines; deleting preserves run history and releases the active name. Current steps are restricted to scoped context/progress reads and task creation. Chat can find an exact routine name in routine-only context, show the saved version and typed step preview, and invoke the existing authenticated runner only after the user selects **Run routine**. Runs use stable request/operation IDs and existing workflow/action receipts; interrupted RUNNING steps reconcile from those receipts, and stale run status reconciles after 90 seconds rather than blindly re-executing. Eligible failed/partially committed runs expose an explicit resume action that skips completed steps and retries only failed steps without receipts; unknown outcomes and pending approvals remain blocked. Routine actions cannot yet be undone selectively or run focus/audio/schedule/settings/Fam changes; multi-turn refinement is absent.

## Sessions, data storage and lifecycle

- Chat sessions: per-user browser/app `localStorage`; star keeps a session during session pruning; unstarred older sessions can be removed when a new session is created.
- Cross-device chat: optional account sync, off by default. Turning sync off deletes server transcript copies; sync does not restore pending approvals or active workflows. It is not end-to-end encrypted.
- Long-term preference memory: explicit account-scoped preference CRUD is implemented with a separate opt-in. It supports up to 30 saved preferences, explicit “remember I prefer …” input, edit/delete, and scope-limited provider injection. It does not infer preferences. Episodic memory and routine memory remain unimplemented. Chat can draft/save a routine and preview/run an exact saved routine with separate user controls; multi-turn routine refinement remains unimplemented.
- Pending offline task actions: IndexedDB outbox and the existing sync engine; receipts are uploaded to the server and de-duplicated as described above.
- Provider key and online setting: encrypted key plus per-user database setting. Consent defaults off.
- Active online HTTP request: client `AbortController`; server propagates signal. A stop does not promise a database rollback.

## Current configuration and operational requirements

- `NEXTAUTH_SECRET` must be configured for OpenRouter key encryption.
- `DATABASE_URL`/`DIRECT_URL` and the additive migrations are needed for persisted assistant settings, operation receipts, preference memory, reminder receipts and saved routines.
- Online AI requires an account-owned OpenRouter key, a provider-supported model, network connectivity and enabled consent.
- Android packaging requires `GITGUD_API_ORIGIN` to pass the mobile build script's HTTPS-origin validation. The latest verified mobile bundle and debug APK use the reserved fixture origin; this does not prove deployment connectivity or produce a signed release. Current debug APK SHA-256: `02e8f64c08985df778e523f8f5cac3042db6f80cb952342db5950ef2a79ff146`.
- Never put API key plaintext in logs, chat exports, docs, or model prompts.

## Current verification and unverified claims

The current local checks for this implementation slice are documented in [TEST_REPORT.md](./TEST_REPORT.md). Latest full evidence covers 142 automated tests, TypeScript, lint, web/mobile builds, Android debug assembly, and the APK checksum. No live provider request, production database, emulator, or attached device was used in this verification.

The latest resumed local validation includes 142 JavaScript/TypeScript tests, lint, TypeScript checking, a Next.js production build, a refreshed mobile bundle and Android debug APK assembly. These checks do not exercise real accounts, live provider behavior, Android notification delivery or deployment state. The debug APK is 124,028,677 bytes, SHA-256 `02e8f64c08985df778e523f8f5cac3042db6f80cb952342db5950ef2a79ff146`, and uses the reserved HTTPS build origin and debug signing key.

Recent offline assistant additions include exact theme selection by catalog ID/name, wallpaper visibility and character-animation toggles on web and mobile, plus read-only cached task search across title, description, venue, and category. Search supports all/backlog/habits and returns at most eight open results. It may be stale until sync; these features do not require online AI.

Not performed: production migration, live provider call, real account integration, security/penetration review, emulator journey or physical-device wake/voice/audio/battery test. No ADB device is currently attached. Android wake transcript extraction is unit-tested, but Vosk recognition accuracy and wake-to-command handoff on device remain unverified. Android device behavior, provider success, notification delivery, model accuracy and release readiness must not be inferred from local checks or the debug-signed APK.

## Remaining engineering work

1. Complete an exhaustive source-grounded inventory of every app action and close safe capability gaps or explicitly restrict them.
2. Extend operation IDs, receipts, retries, persistent action history and undo across approvals, local commands, sync and device effects.
3. Expand native reminders with reboot/timezone/permission reconciliation, task-change semantics, delivery observability and cross-device cancellation.
4. Build bounded multi-step workflows with persisted state, plan preview/approval, restart recovery, cancellation, verification and partial-result reporting.
5. Add episodic/procedural memory and synchronized assistant sessions with opt-in migration and retention/deletion controls.
6. Expand paraphrase, context, provider JSON/tool-call, replay, concurrency, cancellation, authorization and cross-account regression coverage.
7. Complete Android system-assistant compatibility, voice UX and battery/latency/accuracy evaluation on target devices; document browser restrictions.
8. Apply and verify the migration in the deployment environment, rebuild the mobile web assets with the real HTTPS origin, install/test the APK and use the established GitHub release flow only after release gates pass.
