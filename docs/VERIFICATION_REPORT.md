# GitGud recovery verification

## Repository and release recommendation

Hold the merge until native acceptance is demonstrated and the remaining parity and data-integrity gaps are resolved. The local branch is `feat/android-offline-voice-expansion`. The remote feature head checked at the start was `3b2b0b0`. Its predecessor was `253a689` and its pre-expansion base was `28be2b0` on main. The workspace contained an existing untracked `output/` directory. Recovery commits are local.

## Verified checks

Linux x86-64 with Node 26.13.1, disposable PostgreSQL 16 and Prisma 7.2.0. The loopback database URL shown here identifies a throwaway local database with no credentials.

| Command | Evidence |
| --- | --- |
| `npm test` | 20 passed, including existing auth, audio, gamification and mocked outbox tests |
| `npx tsc --noEmit` and `npm run lint` | Passed |
| `DATABASE_URL=postgresql://postgres@127.0.0.1:32768/gitgud_test npx prisma migrate deploy` | All 14 migrations applied |
| `GITGUD_TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:32768/gitgud_test node tests/task-transactions.integration.mjs` | Passed against PostgreSQL. Covers simultaneous same-task and different-task completions, weekly instances, undo, coin rounding on deletion, duplicate IDs, mismatched payloads, receipt failure rollback, ownership, approval expiry, replay, same-loop self-approval attempts with a controlled provider, and schedule rollback |
| `GITGUD_TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:32768/gitgud_test GITGUD_TEST_ORIGIN=http://127.0.0.1:3387 node tests/browser-sync.integration.mjs` | Passed against real Next.js HTTP routes and Chromium IndexedDB. Covers partial completion through offline reload and lost-response retry, authoritative rewards, conflict resolution, deletion, interrupted pagination with an intervening write, transaction abort, account mismatch and reauthentication |
| `npm run build` with local `DATABASE_URL`, `NEXTAUTH_URL` and a disposable `NEXTAUTH_SECRET` | Passed earlier in recovery with network access. Initial sandboxed build failed fetching Google Fonts |
| `GITGUD_API_ORIGIN=https://gitgud.example.invalid npm run mobile:build` and `android/gradlew -p android assembleDebug` | Passed with JDK 21, SDK 37 and Gradle 9.8.2. The APK contains the React bundle and CSS. The example origin is a packaging fixture |
| `adb devices -l` | Initially had no device or emulator attached |

No live provider smoke test has been recorded. The test runner checks approval state and transaction behavior with PostgreSQL. It does not establish the behavior of live models or native speech services. CI definitions are present locally. No remote recovery commit or CI result is recorded.

## Open release checks

Android still requires the real-device acceptance scenario with an authenticated test backend, airplane mode, force-stop, restart, response-loss retry, reward convergence, deletion, concurrent editing and microphone permission grant and denial. Chromium uses separate authenticated browser contexts and covers the protocol mechanics. The APK build covers packaging and Java compilation.

Dependencies added for this effort are esbuild for the mobile bundle, Jiti for Prisma TypeScript integration tests and Playwright Core for Chromium. Existing dependency advisories reported by npm require separate triage. Apply the task change feed and reward journal migrations before deploying recovery code.
