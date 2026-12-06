# Skar 2.0 baseline

Audit date: 2026-12-05 (Asia/Kolkata)

## Repository state

- Repository: `skapyskar/gitgud`
- Branch: `main`
- HEAD: `3d3e6dc` (`Fix the Android APK backend address`), also `origin/main` at audit start.
- Existing user worktree files preserved: `.hallmark/preflight.json`, `.hallmark/salt`, and `output/` were untracked before this audit.
- Android identity: `com.gitgud.app`; version `1.2.4`, versionCode `7`.
- Android minSdk 26, compileSdk 37, targetSdk 37; Gradle wrapper 9.8.2.
- Runtime stack: Next.js 16.1.0, React 19.2.3, TypeScript 5, Prisma 7.2.0, Capacitor 9, Vosk Android 0.3.75.

## Reproducible baseline checks

Run from the repository root:

| Check | Command | Baseline result |
|---|---|---|
| Unit/integration suite | `rtk npm test` | PASS, 23 tests, 0 failed, 0 skipped, 303 ms. Includes audio library, provider response parsing, auth errors, database URL validation, offline outbox, rewards, and task clipboard. |
| Lint | `rtk npm run lint -- --no-cache` | PASS (`ok`). |
| TypeScript | `rtk proxy npx tsc --noEmit` | PASS, exit 0. |
| Web production build | `rtk npm run build` | FAIL without overrides because the workspace's `DATABASE_URL` is invalid/missing. PASS when run with syntactically valid disposable localhost PostgreSQL URLs; the database server is not contacted by the successful build. |
| Android debug build | `rtk proxy env JAVA_HOME=/tmp/gitgud-jdk21 ANDROID_HOME=/home/aayushdwivedi/Android/Sdk ./android/gradlew -p android assembleDebug` | PASS, build already up to date, 120 tasks. |

These are repository checks. The build URL override was a local placeholder only and was not written to a file. The checks do not establish live model, production database, Google OAuth, notification delivery, or physical-device microphone behavior.

## Current assistant request and action paths

1. `VoiceAssistantDock.tsx` owns the shared text/voice UI, per-account localStorage chat sessions, transcript display, proposal approval controls, and request submission. `mobile/Dashboard.tsx` embeds it and supplies local task handling; `DashboardShell.tsx` mounts the website dock.
2. Local deterministic English commands go through `parseLocalCommand` in `src/lib/assistant/localCommands.ts`, then the client-side local assistant and existing `taskApi` / IndexedDB outbox. The sync engine reconciles queued mutations with server task versions.
3. Online requests go to `POST /api/assistant/chat`. The route authenticates the user, checks account binding and a process-local rate limit, caps the current message at 5,000 characters, loads the user's encrypted personal OpenRouter connection, then calls `runAssistantTurn`.
4. `provider.ts` selects the configured provider, sends up to nine prior bubbles plus the current message (per the UI limit), exposes tool schemas, parses provider-specific response forms, allows bounded tool rounds, and dispatches validated calls to `executeAssistantTool`.
5. `tools.ts` currently exposes read scene/productivity/Fam, task create/update/delete/complete/uncomplete, schedule preview/apply, timetable preview, and undo-last-action tools. `executeAssistantTool` enforces a basic schema check and user-scopes task lookups.
6. Creates and completions use existing task/reward services. Edits, deletes, uncompletion, schedule application, and timetable imports use `AssistantActionLog` preview rows and `approveChanges` with a five-minute expiry and task-version revalidation. Timetable application and approval use database transactions.

## Voice and native behavior

- Shared browser speech code uses the browser's available speech recognition and synthesis APIs when present; behavior and network use depend on the browser/engine. It is not a web background wake service.
- Android has a Vosk English wake phrase service requiring user opt-in, microphone/notification permissions and selecting GitGud as Android's digital assistant. It downloads and verifies a roughly 41 MB model, listens for “scar,” and opens the app's voice conversation after a wake-only phrase.
- Android then uses its separate speech bridge for dictation. Source inspection shows wake detection and command recognition are separate stages; it does not establish one-breath wake-plus-command reliability.
- Lock-screen wake is intentionally ignored; Android owns microphone foreground-service restrictions and can stop/restrict the service under OEM power controls or force-stop.
- TTS, ASR, session handoff, background playback, and alarm behavior have not yet been verified on the owner's physical device in this audit.

## Persistent data and known gaps

- Prisma has `AssistantActionLog` and encrypted `AssistantConnection`; no dedicated assistant session, operation/receipt ledger, reminder, routine, memory, or proactive rule model is present at this baseline.
- Chat is account-keyed localStorage; it is not cross-device synchronized assistant memory. Session retention/star behavior is UI policy, not server persistence.
- The server builds a relatively broad scene only after the model calls `get_scene`; the server-side result includes identity/reward fields, up to 40 open tasks, 10 completed tasks, and up to 120 scheduled commitments. This is broader than intent-scoped retrieval.
- “Remind me” in the local parser creates a task for a day; there is no verified timed notification receipt. Timed reminders are not an implemented domain capability.
- Online function calls are constrained to listed tool schemas, but there is no single authoritative capability registry or universal lifecycle for local, online, device, approval, cancellation, idempotency, verification, and undo.
- Several actions are intentionally absent or read-only: Fam writes, routines, memory management, app settings control, native full-duplex/barge-in, one-breath wake+command, full multi-day planning, image/PDF timetable OCR, and universal task action parity.
- The provider key/model connection check is not a guaranteed tool-calling compatibility test. Free OpenRouter availability/quotas are provider controlled and can change.

## Baseline evidence limits

Code graph coverage was fresh at generation `2026-12-05T10:35:52Z` for the inspected assistant route, tools, approvals, parser, schedule/timetable modules, speech module, UI entry points, and sync routes, with no recorded gaps for those paths. Coverage is best effort, not proof of completeness. Android manifest/build configuration and service behavior were read directly. Runtime and physical-device claims remain limited to commands explicitly reported above.
