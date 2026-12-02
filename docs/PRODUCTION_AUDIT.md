# GitGud production readiness review

**Verdict. Hold the public launch.** The current production release still needs its schema and backend upgrade verified. The strongest local evidence covers task synchronization and account handoff. The remaining launch confidence comes from an upgrade rehearsal, a production check and device testing.

## Findings and fixes

| Priority | Finding | Change |
| --- | --- | --- |
| Release blocker | A valid Android sign-in could open a 404 against an older backend. Account loading could stay on the loading screen with a missing schema or empty cache offline. | Added a no-cache mobile readiness endpoint. Android now checks for an old deployment, a pending migration, an unavailable server or no network before directing the user to sign-in. First sync offers a retry and preserves the local queue. |
| High | Accepting an old conflict result could overwrite a newer local task or bring back a task deleted on the server. Rejected mutations offered a force action without a version to compare against. | Resolve the outbox entry and optional task update in one IndexedDB transaction. Respect newer versions and tombstones. Offer reapply only when the record identifies the same task and has a version. |
| High | Existing production migration history is unverified. The change-feed migration locks Task and TaskTombstone while it backfills history. Tests on a fresh database provide limited evidence for a live upgrade. | Rehearse the upgrade against a production-shaped clone with representative task counts. Measure lock duration, confirm a backup and validate representative rows. Deploy the migration, check the readiness route, then switch the production domain. |
| High | The PostgreSQL adapter accepts an unverified certificate when DATABASE_CA_CERT is unset. The existing deployment may rely on that fallback. | Set the Supabase CA on the deployment and verify TLS in staging. Once every deployment has a working trust chain, make certificate verification the default and retain any local-only override in the disposable test fixture. |
| High | The Prisma migrations create application-owned tables in the public schema. The repository cannot verify the live project's Data API grants from source. | Inspect anon and authenticated role grants on the live Supabase project. If no service uses its Data API, disable it. Otherwise restrict the application-owned tables and keep app access through Prisma's role. |
| Medium | Login and assistant rate limits are process-local. Limits vary across Vercel instances, and the common helper expects correctly normalized proxy headers. | Add a shared rate-limit store and trusted platform ingress identity. Apply layered account and network limits to login and signup, and a per-account cost budget for assistant calls. |
| Medium | Android cold startup has functional task support, while first-time OAuth, recognition services, and the currently installed release depend on external deployment or device state. | Gate a new APK on the backend readiness route and test on a physical phone with Google sign-in, a working recognizer, app restart and a pending queue. Keep the stable backend URL in the release checklist. |
| Medium | An invalid cursor clears the confirmed task cache before its replacement finishes loading. A connection loss during that reset can leave a partial offline view. | Build the replacement snapshot separately and promote it atomically once the refresh finishes. Preserve the old view while the replacement downloads. |
| Medium | The change feed and receipts have no retention policy. Indefinite history is simple but can slow initial sync and grow storage for active users. | Measure feed size and initial page counts. Add periodic compact snapshots and an explicit recovery epoch before pruning. Keep receipt coverage longer than the supported offline retry window. |

## Interface review

The review covers Android sign-in and first sync, the shared narrow-screen navigation, and conflict review. The sources use React, Tailwind and the existing GitGud theme tokens.

| Area | Change |
| --- | --- |
| Typography | Clear field labels and 16px text inputs. The account shell identifies the current state and gives a readable error. |
| Surfaces | The sign-in screen uses the existing glass surface and app mark. Retry and sign-out have distinct actions. The nav and assistant use system insets on edge-to-edge screens. |
| Motion | Navigation respects reduced-motion preferences. Proximity snapping permits scrolling through long task lists. |
| Icons and touch | Added password visibility, accessible icon labels, a single active tab, and larger sign-in, nav and conflict controls. |
| Feedback | Google opening and password submission have separate busy states. The conflict dialog explains why a change needs review and presents a retry only when the server returned a usable task version. |

## Product priorities

1. **Make Today the fastest route to a useful action.** Show scheduled and overdue work in focus order. Put the next due task and a single completion action above the fold. Measure time to first completion and abandonment before adding more dashboards.
2. **Give pending changes a home.** Make the sync status open an account-level list of unapplied operations, their ages and their next retry time. Use explicit discard and conflict resolution instead of implying that everything is already current.
3. **Build assistant workflows around outcomes.** Start with today's brief, moving one task and a plan that clearly shows unscheduled work. Track successful tool calls and user-approved changes before expanding the planner surface.

## Evidence and scope

Read the Android entry point and platform bridge, the task outbox and conflict path, the PostgreSQL pool settings, the rate limiter, the mobile sign-in handoff, the sync migration and CI. The database and Vercel production deployment were left untouched during this review. Live Google credentials, live schema state, physical-device speech, Supabase grants and production data volume remain outside the verified evidence.

## Local verification

- `npm run lint`, `npx tsc --noEmit`, `npm test` and `npm run build` passed. The unit suite reported 20 tests.
- `node tests/task-transactions.integration.mjs` passed against disposable PostgreSQL. It covered mutation receipts, task rewards, Android session exchange and assistant approvals.
- `node tests/browser-sync.integration.mjs` passed against local Next.js and disposable PostgreSQL. It checked ready and pending-schema responses, a newer task surviving conflict dismissal, and single-tab selection in the 360 px layout.
- The setup helper built a debug APK. The Android emulator exercised the password field, offline task recovery, one-time mutation application after response loss, conflict review and deletion.
