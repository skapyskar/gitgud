# Offline-First Storage & Synchronization — GitGud

## Local Persistence (`src/lib/offline/db.ts`)
- Account-isolated IndexedDB database: `gitgud_offline_<userId>`.
- Object stores: `tasks`, `dayLogs`, `outbox`, `meta`.
- `clearAccountData(userId)` deletes the user's IndexedDB database on logout/account switch.

## Outbox & Ten-Minute Offline Window (`src/lib/offline/syncEngine.ts`)
- Mutations made offline are queued in `outbox` with a client-generated `clientMutationId` (`crypto.randomUUID()`).
- Upon reconnection (`online` event or `visibilitychange`), `synchronizeNow(userId)` pushes pending mutations to `POST /api/sync/push` and pulls deltas from `GET /api/sync/pull`.
- If offline for more than `NEXT_PUBLIC_OFFLINE_WARNING_MINUTES` (default `10`), `SyncStatusBadge` displays `Offline >10m (<count>)`. Pending mutations are **never** silently discarded.

## Idempotency & Conflict Resolution
- `SyncMutation(userId, clientMutationId)` in PostgreSQL guarantees at-most-once execution of completions, XP, coins, and `DayLog` updates.
- `Task.version` provides optimistic concurrency control; version mismatches return `CONFLICT` with `serverTask` for user resolution.
