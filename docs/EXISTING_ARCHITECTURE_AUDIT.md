# Existing Architecture Audit — GitGud

**Audit Date:** 2026-12-02  
**Repository:** `https://github.com/skapyskar/gitgud` (branch `main`, HEAD `28be2b0`)

## 1. Tech Stack (Verified)
- **Framework:** Next.js `16.1.0` (App Router)
- **UI:** React `19.2.3`, Tailwind CSS v4, `lucide-react`
- **Language:** TypeScript `5`
- **ORM & DB:** Prisma `7.2.0` (`@prisma/adapter-pg`, `pg`), PostgreSQL (Supabase-compatible with `DATABASE_URL` and `DIRECT_URL`)
- **Auth:** NextAuth `4.24.13` (`@next-auth/prisma-adapter`) with database session strategy, GitHub OAuth, Google OAuth, and custom username/password endpoints (`/api/auth/credentials-login`, `/api/auth/signup`, `/api/auth/complete-profile`)
- **Testing:** Node built-in test runner (`node --test tests/*.test.mjs`, 16 passing tests), ESLint (`npm run lint`)
- **Security Headers (`next.config.ts`):** HSTS, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`

## 2. Existing Modules & Responsibilities
- **`src/lib/gamification.ts`**: Single source of truth for XP, tiers (`S`/`A`/`B`/`C`), diminishing returns, streak multipliers, level curve (`500 * (n-1)^2`), ranks, coins (`1 coin / 10 XP`), `computeTaskReward`, and `possibleXPForTask`.
- **`src/lib/api.ts`**: `requireUser()` (session-to-user resolution) and `ensureTodayLog()` (idempotent daily `DayLog` creation + weekly template `possibleXP` seeding).
- **`src/lib/auth.ts` & `src/lib/auth-session.ts`**: NextAuth configuration with pinned `SESSION_COOKIE_NAME` and database sessions.
- **`src/lib/dates.ts` & `src/lib/db.ts`**: Date helpers (`dayStart`, `todayDayIndex`) and PrismaPg pooler-aware DB client.
- **`src/lib/fam.ts` & `src/lib/fam-constants.ts`**: Fam membership, roles (`OWNER`, `ADMIN`, `MEMBER`), invites, goals, challenges, achievements, activities, and rankings.
- **`src/app/dashboard/`**:
  - `page.tsx`: Server component loading user, `dayLogs`, `backlogTasks`, `weeklyTemplates`, `dailyTasks`, `famSummary`.
  - `components/DashboardShell.tsx`: 3-page snap-scroll layout (Overview, The Grind [Habits + Dump], Fam) + mobile bottom nav.
  - `components/taskApi.ts`: Thin client wrapper around `/api/tasks/*`.
  - `components/FocusView.tsx`, `AudioDock.tsx`, `useAudioDock.ts`: Fullscreen focus clock + bundled/local audio playback.
- **`src/app/fam/`**: `FamPageClient.tsx`, `famApi.ts`, and Fam sub-panels.

## 3. Current API Contracts
- **Tasks:** `POST /api/tasks/create`, `POST /api/tasks/complete`, `POST /api/tasks/uncomplete`, `PATCH /api/tasks/update`, `DELETE /api/tasks/delete`
- **Stats:** `GET /api/stats/daylogs`
- **Auth:** `POST /api/auth/signup`, `POST /api/auth/credentials-login`, `POST /api/auth/complete-profile`, `GET /api/auth/username-available`, `[...nextauth]`
- **Fam:** `POST /api/fam/create`, `GET /api/fam/mine`, `GET /api/fam/[famId]`, `POST /api/fam/invite`, `POST /api/fam/invite/respond`, `POST /api/fam/[famId]/kick`, `POST /api/fam/[famId]/leave`, `POST /api/fam/[famId]/transfer-ownership`, `DELETE /api/fam/[famId]/delete`, `GET/POST /api/fam/[famId]/goals`, `GET/POST /api/fam/challenges`, `GET /api/fam/rankings`, `GET /api/fam/user-search`

## 4. Database Ownership & Relationships
- `User` owns `Task[]`, `DayLog[]`, `InventoryItem[]`, `Account[]`, `Session[]`, `FamMembership[]`, `Fam[]` (owner), `FamInvite[]`, `FamGoal[]`, `FamGoalVote[]`, `FamActivity[]`, `FamChallenge[]`.
- `Task` has `type` (`DAILY`, `WEEKLY`, `BACKLOG`), `tier`, `category`, `plannedDate`, `plannedStartTime`, `plannedEndTime`, `deadline`, `scheduledDate`, `repeatDays`, `templateId`, `isCompleted`, `completedAt`, `allocatedDuration`, `durationMet`, `frequency`, `completedFrequency`.
- `DayLog` is unique per `(userId, date)` and tracks `totalXP`, `tasksDone`, `possibleXP`, `cTierCount`, `sTierCount`, `streakAtEnd`, `weeklySeeded`.

## 5. Existing Limitations & Risks for Expansion
1. **No Offline Persistence or Sync:** All mutations go directly to `/api/tasks/*` and `/api/fam/*` via `fetch`. If offline, `call()` catches and returns `null`, losing the user's intent.
2. **No Idempotency or Optimistic Concurrency Control:** `Task` lacks a `version`/`revision` field, and there is no `SyncMutation` / idempotency receipt table. Retrying `/api/tasks/complete` could award XP twice.
3. **Route-Level Business Logic:** Task and Fam business logic lives inside Next.js API route handlers, making it harder for a sync engine or AI assistant to invoke the exact same domain rules without HTTP roundtrips.
4. **Microphone Blocked Globally:** `next.config.ts` sets `Permissions-Policy: camera=(), microphone=(), geolocation=()`, which blocks Web Speech / MediaRecorder for the voice assistant.
5. **No Android Packaging:** No Capacitor/native wrapper or mobile-specific deep-link/OAuth handling exists yet.
6. **No CI Workflow:** `.github/workflows/` does not exist.

## Independent recovery audit

The original application's server-rendered dashboard assembled a user, task lists, DayLogs, progression and a primary Fam card. Client components implemented the Overview, daily board, weekly habits, Dump, focus timer, audio playback, themes and Fam interactions. Fam routes also implement activity, goals and voting, challenge contribution, seasonal and ranking views, achievements and analytics. OAuth and custom credentials use the same PostgreSQL session store. The original completion route awarded fractional XP per tick, used fully completed S and C tasks for diminishing returns, applied duration and weekly bonuses, and counted the first tick as activity. Weekly templates produced per-day instances. PostgreSQL persisted task progress, rewards and daily totals.

| Revision | Observed implementation |
| --- | --- |
| `28be2b0` | Original App Router application and task rules. Most task writes were route-level. |
| `253a689` | Introduced an Android wrapper, initial outbox, service extraction and assistant routes. |
| `3b2b0b0` | Replaced the wrapper with Capacitor and bundled a separate local task page. Added tombstones, timestamp pagination and provider tool calls. |
| Recovery | Shared dashboard bundle and native API transport, transactional task receipts, local outbox projection, transactional task change feed, reward journal and server-controlled assistant approvals. |

Verified additional defects included the lack of account binding between the local queue and the server session cookie, duplicate weekly possible-XP seeding when a recurring task was created before the first dashboard visit, and coin clawback rounded against aggregate XP instead of the original per-completion rewards. Assistant failures could fall through into an unrelated keyword mutation, and undo could trigger deletion through another tool. The checked-in build instructions also listed incompatible Android prerequisites.

### Architecture decisions and remaining work

1. **Backend consistency.** Keep PostgreSQL as the authoritative domain store. Serialize task progress, dependent logs and receipts by account. Journal new XP, coin and day attribution to make reversal exact for new rewards. Older data retains proportional reconstruction because original reward ticks were never persisted.
2. **Client storage.** Use the shared IndexedDB layer on both platforms to preserve transaction and projection semantics without duplicating the data layer. Native SQLite becomes a candidate if device verification shows WebView eviction or persistence fails the requirement. Current tests cover Chromium aborts and offline reload.
3. **Synchronization.** A PostgreSQL trigger under a transactional account clock captures task changes, including deletes. Confirmed snapshots and the queue serve distinct purposes. Retain the queue through sign-out and reauthentication. Follow-up work includes cursor resets when an account database is restored, weekly-instance conflict semantics, and sync history retention.
4. **Android.** Bundle the existing client components with their assets and a small platform adapter. Keep Next server rendering, Prisma and authentication server-side. A native bridge uses a configured HTTPS origin and a native cookie jar. Browser OAuth callback integration and Android Fam summary parity remain open.
5. **Assistant.** Keep provider tool calling server-side, validate arguments, and keep approval separate from the tool loop. Server-owned proposals expire and bind the account, exact arguments and task versions. Scheduling checks selected availability, deadlines, duration and known commitments. External calendar commitments, dependency constraints and a complete multi-day planner remain open.
6. **Release.** The emulator verified authenticated force-stop and restart, reconnect, response-loss replay, edit conflict, offline deletion and microphone permission paths. Physical-device speech services, reboot coverage and the remaining functionality in the parity matrix are open.
