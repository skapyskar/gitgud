# GitGud 3.0.1 synchronization architecture

## Scope and status

This change adds a bounded account-scoped PostgreSQL change journal and private Supabase Realtime invalidation hints to the existing offline-first sync path. It does not make Supabase Realtime a data source: authenticated GitGud APIs and PostgreSQL remain authoritative. The new integration is disabled until its server-only environment is configured and the migration runs against a Supabase database with Realtime enabled.

No production migration, deployment, browser acceptance run against Supabase, or Android test was performed. The propagation target below 2 seconds is a target, not a measured result.

## Flow

1. A web or Android mutation uses the existing authenticated GitGud API and transaction. Task changes continue to write the ordered `TaskChange` journal and tombstone in the existing task service/database triggers. Offline task mutations remain in the account-scoped IndexedDB outbox and flush through the same API with existing mutation IDs and conflict handling.
2. The new migration adds `SyncChangeClock` and `SyncChange`, a monotonically ordered per-account journal with a 10,000-record retained tail. PostgreSQL triggers record upsert/delete invalidations for task, day-log, profile, reminder, inventory, assistant connection/settings/session/memory/routine/rule/workflow/action-log records. Related workflow/routine/rule/reminder delivery records resolve their owning account. Fam mutations fan out to owners, current members, departing members, invite senders/recipients, goal actors and challenge participants. Task's existing `TaskChange`/tombstone feed remains the authoritative task delta. Other shared domains use the account journal as an invalidation cursor and refetch through existing authenticated server-rendered/API views; `SyncChange` is not an unrestricted row-delta API. The database attempts a private `sync-invalidate` Broadcast in the same transaction; a failed Realtime send is logged as a sanitized SQLSTATE warning and cannot roll back the authoritative mutation or journal. The payload is just `{ "kind": "invalidate" }`; it contains no record values or IDs.
3. An authenticated NextAuth request to `/api/sync/realtime-token` checks the `X-GitGud-Account` header and mints a five-minute JWT. It is signed on the server and is not persisted or logged. Since GitGud account IDs are cuid strings, the JWT uses a random UUID for `sub` and the signed `app_user_id` claim for the GitGud identity. The private-channel RLS policy permits reads only from `user:<app_user_id>`.
4. The browser subscribes to one account topic. An event or successful subscription queues a coalesced call to the existing single-flight `synchronizeNow`; that flushes pending writes and performs the existing task pull plus `sharedAfter` cursor check. It never applies Broadcast payloads as state. Both cursors and the shared snapshot bootstrap marker are stored in account-scoped IndexedDB. The pull returns only changed entity-type names for the retained cursor range (or `*` when the client needs a full resync). The client emits those kinds in `gitgud:shared-state-invalidated`; affected dashboard, Skar routine/rule, assistant connection/memory and analytics views refetch through existing authenticated APIs. Profile, day-log and Fam snapshots are sent only at bootstrap or for relevant changes. Analytics no longer uses its separate 15-minute polling interval.
5. A completed pull emits `gitgud:sync-updated`. IndexedDB-backed task/profile state refreshes through existing listeners. Android WebView shares the browser code and its account-scoped cache; native notification/audio/timer state remains local.

Fam mutations fan out invalidations to current members and owners. Fam deletion notifies members before cascading membership rows are removed. Fam goal votes resolve their Fam through the owning goal. Duplicate notifications are harmless and coalesced by the client.

## Recovery and efficiency

- Startup, network restoration, visible-page resume and successful private-channel subscription reconcile through the existing authoritative pull.
- The existing task cursor rejects invalid future cursors and requests a reset on expired cursors; the client clears only its task cache/cursor and rebuilds it from the authenticated feed. Pending outbox changes are not discarded. The shared cursor compares the last observed account revision with the current revision; any difference triggers a fresh authoritative view, including after its journal rows age out of the retained tail.
- Realtime failures fall back to existing online/visibility reconciliation. The sync badge uses a 60-second fallback while Realtime is unavailable and five minutes while connected. This keeps missed events recoverable without rapid polling. Healthy event delivery should be near-immediate, but the under-two-second goal has not been measured; polling-only propagation can take up to one minute while visible.
- Changes to the same transaction can produce multiple invalidations. A 125 ms client coalescing window and existing per-account `synchronizeNow` single-flight prevent duplicate pull work.
- If an invalidation arrives during an active pull, the same single-flight records one follow-up pass after the current pass finishes. This closes the subscribe/catch-up race without parallel pulls or replaying queued mutations twice; server mutation IDs remain the final idempotency guard.
- New clients fetch profile, Fam membership and the bounded day-log snapshot at bootstrap and only when the shared cursor changes. Unchanged task pulls omit those repeated shared snapshot fields. Clients that omit `sharedAfter` retain the legacy snapshot response for compatibility.
- Supabase/Network outage leaves the IndexedDB cache and durable outbox available. Account switching tears down the old channel and obtains a token scoped to the newly authenticated account.
- Device-local Focus timers, audio, microphone and notification ownership are not broadcast.

## Server configuration and migration

Set these only in the server environment for the GitGud project; never add them to `NEXT_PUBLIC_*`, a Capacitor config or an APK:

- `SUPABASE_URL`: HTTPS project origin ending in `.supabase.co`.
- `SUPABASE_ANON_KEY`: the public project key; it is returned to the client for the Supabase JS connection.
- `SUPABASE_JWT_SECRET`: the project JWT signing secret used only by the authenticated token route.

The route returns `{ enabled: false }` if any required setting is absent or the URL is not an HTTPS Supabase project origin. It never returns the signing secret. The migration conditionally installs RLS policy and triggers only when Supabase's `realtime.messages`, `realtime.topic()`, `auth.jwt()` and `realtime.send(...)` infrastructure is present; ordinary PostgreSQL remains usable with Realtime disabled.

Do not deploy the migration until the Supabase JWT signing configuration and required server variables are confirmed in the target environment. This repository does not contain or verify those production settings.

## Verification performed

- `node --test tests/realtime-token.test.mjs`: validates token signature, five-minute lifetime, authenticated role/audience, UUID subject and account claim isolation.
- `prisma migrate deploy` applied all 29 migrations to a new disposable PostgreSQL 16 database. A transaction-scoped smoke test verified account revisions, task upsert/delete entries, Fam owner/member fanout and pre-cascade Fam deletion; all fixture rows were rolled back. This checks SQL/trigger mechanics, not Supabase RLS enforcement or network delivery.
- On the final migrated disposable PostgreSQL 16 schema, trigger smoke verified task upsert/delete, invalidation of an invitee and departing Fam member, pre-cascade Fam deletion, private-topic Broadcast calls and account-topic RLS with mock `auth.jwt()`/`realtime.topic()` functions. Test rows rolled back. The policy code path was installed by migration; the mock only validates SQL policy behavior, not Supabase's JWT verifier or hosted WebSocket delivery.
- Focused offline-sync tests verify independent shared cursor query/persistence and that shared server-view invalidation fires only when the server reports a changed revision. The short-lived token test verifies signature, role, account claim and expiry.
- The authenticated browser sync scenario sampled 22 loopback `/api/sync/pull` responses against local PostgreSQL 16 in Next.js development mode: p95 20.6 ms and mean response body 249 bytes (including bootstrap and unchanged pulls). This is a local API measurement only; it is not cross-device propagation latency and does not validate hosted Realtime performance.
- After the final client-state invalidation changes, `npm test` passed 307/307, `npm run lint` passed with one existing warning at `tests/workflow-plan.integration.mjs:211`, and `npx tsc --noEmit` passed. The browser sync recovery/account-isolation scenario passed again against the disposable PostgreSQL 16 database; 22 local pulls measured p95 21.5 ms and mean response body 249 bytes. This still is not cross-device propagation latency.
- Final kind-scoped reconciliation acceptance passed on a fresh disposable PostgreSQL 16 database: signup/bootstrap returned a wildcard, unchanged pulls returned no kinds, task creation returned both `Task` and `DayLog` and included their required progress snapshot, and a task-only update returned only `Task` without repeating profile/day-log/Fam snapshots. The complete browser offline-retry, duplicate mutation, conflict, deletion, account isolation, and assistant UI flow also passed; 22 local pulls measured p95 25.5 ms with 266-byte mean body. This loopback measurement includes no hosted Realtime latency.
- A separate fresh disposable database with a mocked `realtime.send` that throws applied all 29 migrations. Inserting a user still committed its row and `SyncChange` entry while emitting a sanitized SQLSTATE warning; this proves Broadcast failure does not abort the authoritative mutation/journal in the tested PostgreSQL function path.
- No live Supabase session or physical Android propagation measurement is available in this environment. No P95, request-count or payload-size performance claim is made.

## Rollback

The migration changes no application rows. To disable only Realtime after migration, remove the `gitgud_user_sync_receive` policy and the `gitgud_sync_change`, `gitgud_related_sync_change`, and `gitgud_fam_sync_change` triggers installed by this migration from the tables enumerated there (including `gitgud_fam_sync_change_before_delete` on `Fam`), then drop `gitgud_record_account_sync_change`, `gitgud_record_user_sync_change`, `gitgud_record_related_user_sync_change`, and `gitgud_record_fam_sync_change`. Keep the task journal, task tombstone, account invalidation journal, IndexedDB outbox and authenticated sync APIs intact if fallback cursor reconciliation is desired. Removing the three server environment settings disables subscription/token issuance while retaining authenticated pull reconciliation.

Do not roll back or reset the database to disable Realtime.
