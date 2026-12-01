# Architecture Decisions — GitGud Expansion

## 1. Mobile Technology: Capacitor Android
We evaluated PWA, React Native/Expo, and Capacitor:
- **PWA:** Cannot be packaged as an installable Android APK/AAB with native OAuth deep links, native back-button handling, or native speech APIs.
- **React Native / Expo:** Would require rewriting the entire Next.js/Tailwind UI, Aurora/Terminal/Zen themes, and audio dock, violating the single-codebase and zero-duplication principles.
- **Capacitor (Selected):** Packages the GitGud web app into a real, installable Android application (`android/` Gradle project) while reusing 100% of the UI, themes, gamification, and offline-first IndexedDB engine. Native plugins handle status bar, back navigation, network state, and speech/TTS.

## 2. Offline-First Persistence & Synchronization
- **Local Store:** Account-isolated IndexedDB (`gitgud_offline_<userId>`) storing `tasks`, `dayLogs`, `userProfile`, `famSummary`, `outbox` (ordered pending mutations), and `syncMeta` (`lastSyncAt`, `offlineSince`, `cursor`).
- **Ten-Minute Offline Window:** Offline edits are queued locally and synced immediately upon reconnection. If offline > 10 minutes (configurable via `NEXT_PUBLIC_OFFLINE_WARNING_MINUTES`), a clear delayed-sync warning is shown. Pending mutations are never silently discarded.
- **Idempotency & Concurrency:**
  - `Task.version` (integer, incremented on every server write) for optimistic concurrency control.
  - `SyncMutation` table in PostgreSQL keyed by `(userId, clientMutationId)` to guarantee at-most-once execution of completions, XP, coins, and DayLog updates.
  - `AssistantActionLog` table in PostgreSQL for auditability and undo metadata.

## 3. Context-Aware Voice Assistant
- **Architecture:** Server-side `/api/assistant/chat` endpoint backed by a configurable LLM provider (`AI_PROVIDER`: `openai` | `gemini` | `mock`) and a deterministic tool-execution layer (`src/lib/assistant/tools.ts`) that calls the exact same domain services as the web/sync APIs.
- **Speech Layer:** Reusable `src/lib/voice/speech.ts` abstraction supporting Web Speech API (`SpeechRecognition` / `speechSynthesis`) with graceful text fallback and Capacitor native hooks.
- **Safety:** Server-side auth (`requireUser`), Fam role checks, prompt-injection delimiters around user task/Fam data, rate limiting, and explicit confirmation for destructive/bulk actions.
