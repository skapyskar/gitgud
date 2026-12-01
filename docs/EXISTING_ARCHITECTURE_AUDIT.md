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
