# AI Implementation Changelog

All changes made during the GitGud Full Application Expansion (Android + Offline-First Sync + Context-Aware Voice Assistant) are recorded here.

| Date/Time | Phase | File | Operation | Description | Verification |
|---|---|---|---|---|---|
| 2026-12-02 | Phase 0 | `docs/EXISTING_ARCHITECTURE_AUDIT.md` | Created | Initial repository & architecture audit | Verified against `package.json`, `prisma/schema.prisma`, `src/` |
| 2026-12-02 | Phase 0 | `AI_IMPLEMENTATION_CHANGELOG.md` | Created | Mandatory implementation changelog | Created |
| 2026-12-02 | Phase 1 | `docs/ARCHITECTURE_DECISIONS.md` | Created | Documented Capacitor Android, IndexedDB+Outbox sync, and Voice Assistant architecture | Reviewed |
| 2026-12-02 | Phase 2 | `prisma/schema.prisma` | Modified | Added `Task.version`, `SyncMutation`, `AssistantActionLog` | `npx prisma validate && npx prisma generate` |
| 2026-12-02 | Phase 2 | `prisma/migrations/20261202000000_offline_sync_and_assistant/migration.sql` | Created | Non-destructive SQL migration for sync & assistant tables | SQL reviewed |
| 2026-12-02 | Phase 2 | `src/lib/services/taskService.ts` | Created | Reusable transactional task domain service using `gamification.ts` | `tsc --noEmit`, `npm run build` |
| 2026-12-02 | Phase 2 | `src/app/api/sync/push/route.ts` | Created | Idempotent outbox push endpoint with version conflict detection | `tsc --noEmit`, `npm run build` |
| 2026-12-02 | Phase 2 | `src/app/api/sync/pull/route.ts` | Created | Incremental delta pull endpoint | `tsc --noEmit`, `npm run build` |
| 2026-12-02 | Phase 3 | `src/lib/offline/db.ts` | Created | Account-isolated IndexedDB (`gitgud_offline_<userId>`) | `tsc --noEmit`, `npm run build` |
| 2026-12-02 | Phase 3 | `src/lib/offline/syncEngine.ts` | Created | Durable outbox, 10-min offline warning, reconnect sync | `npm test` |
| 2026-12-02 | Phase 3 | `src/app/dashboard/components/taskApi.ts` | Modified | Added offline outbox fallback for task mutations | `tsc --noEmit`, `npm run build` |
| 2026-12-02 | Phase 4 | `capacitor.config.ts` | Created | Capacitor Android app configuration (`com.gitgud.app`) | `tsc --noEmit` |
| 2026-12-02 | Phase 4 | `android/` (`settings.gradle`, `build.gradle`, `app/build.gradle`, `AndroidManifest.xml`, `MainActivity.java`) | Created | Native Android WebView shell with back nav & deep links | File structure verified |
| 2026-12-02 | Phase 5 | `next.config.ts` | Modified | Updated `Permissions-Policy` to `microphone=(self)` | `npm run build` |
| 2026-12-02 | Phase 5 | `src/lib/assistant/tools.ts`, `provider.ts`, `src/app/api/assistant/chat/route.ts`, `src/lib/voice/speech.ts` | Created | Context-aware voice assistant tools, LLM abstraction, and speech layer | `tsc --noEmit`, `npm run build` |
| 2026-12-02 | Phase 6 | `src/app/dashboard/components/SyncStatusBadge.tsx`, `VoiceAssistantDock.tsx`, `DashboardShell.tsx` | Created/Modified | Integrated sync status badge & floating voice assistant dock | `npm run lint`, `npm run build` |
| 2026-12-02 | Phase 6 | `src/app/dashboard/components/DailyBoard.tsx` | Modified | Added `version: 1` to optimistic `Task` object | `tsc --noEmit` |
| 2026-12-02 | Phase 7 | `tests/offline-and-assistant.test.mjs`, `.github/workflows/ci.yml` | Created | Unit tests (18/18 passing) and GitHub Actions CI workflow | `npm test`, `npm run lint`, `tsc --noEmit`, `npm run build` |
| 2026-12-02 | Phase 8 | `docs/MOBILE_SETUP.md`, `docs/OFFLINE_SYNC.md`, `docs/VOICE_ASSISTANT.md`, `docs/DEPLOYMENT.md`, `.env.example` | Created/Modified | Complete setup, sync, assistant, and deployment documentation | Reviewed |
| 2026-12-02 | Correction Pass | `prisma/schema.prisma`, `prisma/migrations/20261202010000_task_tombstones/migration.sql` | Modified/Created | Added `TaskTombstone` model for cross-device deletion sync | `npx prisma validate && npx prisma generate` |
| 2026-12-02 | Correction Pass | `src/lib/services/taskService.ts` & `src/app/api/tasks/*` | Modified | Restored full domain rules (weekly template spawning, streak reset, XP/coin/DayLog clawback on uncomplete/delete, atomic CAS `version`) and wired all 5 `/api/tasks/*` routes to `taskService` | `tsc --noEmit`, `npm run build` |
| 2026-12-02 | Correction Pass | `src/app/api/sync/push/route.ts`, `pull/route.ts` | Modified | Atomic `SyncMutation` claim (`P2002` race handling), cursor pagination, and `deletedTaskIds` tombstones | `tsc --noEmit`, `npm run build` |
| 2026-12-02 | Correction Pass | `src/lib/offline/db.ts`, `syncEngine.ts`, `SyncStatusBadge.tsx`, `DashboardShell.tsx`, `LogoutButton.tsx` | Modified | Added local-state hydration, sync lock, exponential backoff with jitter, conflict-resolution UI, and logout cache clearing | `npm test` (20/20), `npm run lint` |
| 2026-12-02 | Correction Pass | `package.json`, `capacitor.config.ts`, `android-web/index.html`, `android/` | Modified/Created | Installed `@capacitor/core`, `@capacitor/android`, `@capacitor/app`, `@capacitor/network`, `@capacitor/cli`; generated genuine Capacitor Android project + Gradle wrapper + offline shell + runtime mic permission | `npx cap sync android`, `tsc --noEmit` |
| 2026-12-02 | Correction Pass | `src/lib/assistant/tools.ts`, `provider.ts`, `src/app/api/assistant/chat/route.ts`, `VoiceAssistantDock.tsx` | Modified | Implemented real OpenAI & Gemini function-calling loops, argument validation, `apply_schedule_plan`, destructive-action confirmation, conversation history, and `checkRateLimit` | `tsc --noEmit`, `npm run lint` |
| 2026-12-02 | Correction Pass | `tests/offline-and-assistant.test.mjs` | Modified | Replaced trivial tests with behavioral tests (offline persistence, account isolation, sync lock, conflict resolution, tombstones, backoff, gamification) | `npm test` (20/20 passing) |
