# GitGud recovery verification

## Repository and release recommendation

Hold the merge until the remaining parity and release verification gaps are resolved. The main native acceptance scenario passed. The local branch is `feat/android-offline-voice-expansion`. The remote feature head checked at the start was `3b2b0b0`. Its predecessor was `253a689` and its pre-expansion base was `28be2b0` on main. The workspace contained an existing untracked `output/` directory. Recovery commits are local.

## Verified checks

Linux x86-64 with Node 26.13.1, disposable PostgreSQL 16 and Prisma 7.2.0. The loopback database URL shown here identifies a throwaway local database with no credentials.

| Command | Evidence |
| --- | --- |
| `npm test` | 20 passed, including existing auth, audio, gamification and mocked outbox tests |
| `npx tsc --noEmit` and `npm run lint` | Passed |
| `DATABASE_URL=postgresql://postgres@127.0.0.1:32768/gitgud_test npx prisma migrate deploy` | All 14 migrations applied |
| `GITGUD_TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:32768/gitgud_test node tests/task-transactions.integration.mjs` | Passed against PostgreSQL. Covers simultaneous same-task and different-task completions, weekly instances, undo, coin rounding on deletion, duplicate IDs, mismatched payloads, receipt failure rollback, ownership, approval expiry, replay, same-loop self-approval attempts with a controlled provider, and schedule rollback |
| `GITGUD_TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:32768/gitgud_test GITGUD_TEST_ORIGIN=http://127.0.0.1:3387 node tests/browser-sync.integration.mjs` | Passed against real Next.js HTTP routes and Chromium IndexedDB. Covers partial completion through offline reload and lost-response retry, authoritative rewards, conflict resolution, deletion, interrupted pagination with an intervening write, transaction abort, account mismatch and reauthentication |
| `npm run build` with local `DATABASE_URL`, `NEXTAUTH_URL` and a disposable `NEXTAUTH_SECRET` | Passed with network access. Initial sandboxed build failed fetching Google Fonts |
| `GITGUD_API_ORIGIN=https://gitgud.example.invalid npm run mobile:build` and `android/gradlew -p android assembleDebug` | Passed with JDK 21, SDK 37 and Gradle 9.8.2. The APK contains the React bundle and CSS. The example origin is a packaging fixture |
| `GITGUD_ANDROID_FIXTURE=/tmp/gitgud-fixture-final bash tests/helpers/build-android-test-apk.sh` | Built a QA APK with the loopback TLS fixture using the committed setup helper |
| `adb -s emulator-5570 install -r /tmp/gitgud-fixture-final/emulator-debug.apk` | Installed the loopback QA build on an Android 14 x86-64 emulator |
| `GITGUD_TEST_EMULATOR=emulator-5570 GITGUD_TEST_ORIGIN=http://127.0.0.1:3387 GITGUD_TEST_LOSS_TRACE=/tmp/gitgud-fixture-final/loss.ndjson GITGUD_TEST_MIC_PERMISSION=1 node tests/android-sync.integration.mjs` | Passed through the actual React WebView. Verified offline 1/2 progress and pending state across force-stop, same-ID retry after the relay discarded a committed response, exactly 30 XP and 3 coins, streak 1, correct day log, concurrent web edit conflict, offline deletion across force-stop, and reward reversal. Also verified microphone denial and grant and the unavailable-recognizer message. |

The PostgreSQL suite uses controlled OpenAI and Gemini protocol responses. Live provider calls remain unverified. The Android image supplies a microphone permission controller and has no configured recognition service. Live transcription and playback through a device speech service remain unverified. CI definitions are present locally. No remote recovery commit or CI result is recorded.

## Open release checks

The emulator verified the core native acceptance path against an authenticated loopback HTTPS backend. Physical-device coverage remains open, including reboot, actual speech transcription and playback, and long-term WebView persistence. Remaining product gaps are described in the feature parity matrix and the architecture audit.

Dependencies added for this effort are esbuild for the mobile bundle, Jiti for Prisma TypeScript integration tests and Playwright Core for Chromium. Existing dependency advisories reported by npm require separate triage. Apply the task change feed and reward journal migrations before deploying recovery code.

The browser test also verified that an already open web dashboard shows the new progress and today's XP after synchronization. The test exposed a display discrepancy on the Asia/Kolkata host. PostgreSQL `DATE` values written from local midnight appeared under the previous day when interpreted as timestamps. The dashboard now uses the server-provided business-date key. Historical records produced after a server time-zone change have ambiguous provenance and need separate review.
# Mobile redesign preview

| Check | Environment and command | Result |
| --- | --- | --- |
| Static checks and unit tests | Linux, Node 26. `npm run lint`, `npx tsc --noEmit`, `npm test`, `git diff --check` | Passed, including 20 unit tests |
| Web release build | `npm run build` with disposable database and NextAuth configuration | Passed |
| PostgreSQL integration | `node --test tests/task-transactions.integration.mjs` with a migrated local `gitgud_test` | Passed. Covers assistant date validation, account-isolated context and productivity, replay, concurrency, rewards, approvals and controlled provider failures |
| Browser integration | `node tests/browser-sync.integration.mjs` with Chromium, local Next.js and disposable PostgreSQL | Passed. Covers mobile tab selection, no document scrolling, session exchange, replay, recovery and sync conflicts |
| Android builds | `GITGUD_API_ORIGIN=https://gitgud-hq.vercel.app npm run mobile:build`, `android/gradlew -p android assembleDebug`, and `bash tests/helpers/build-android-test-apk.sh` with JDK 21 and SDK 37 | Public-origin build and local loopback fixture build passed |
| Android execution | `GITGUD_TEST_MIC_PERMISSION=1 node tests/android-sync.integration.mjs` with the Android 14 AOSP emulator, loss-injecting TLS relay and disposable backend | Passed. Checked password sign-in, offline Google entry message, tab switches, playback after Home, force-stop, response loss, exactly-once rewards, concurrent-edit conflict, deletion and microphone permission denial and grant |
| Android system bars | `adb shell uiautomator dump` and `adb shell dumpsys window` on a 720×1280 Android 14 AVD with software navigation | The WebView spanned y=48–1184. The visible status bar ended at 48 and the navigation bar began at 1184 |

During retries, the browser test encountered a duplicate selector for a hidden desktop panel, the Android test met the local signup rate limit, and Android 14 reported a symbolic media state instead of the expected numeric state. The selectors were corrected, the disposable server restarted, and the checks passed on rerun.

The existing production URL responds to the Google sign-in entry route and lists Google as a configured provider. Its mobile readiness endpoint returned 404 during this verification. The redesigned APK requires that endpoint to report ready. This change introduces no Prisma migration. Production database credentials and Google OAuth sign-in with a real account remain unverified.

Wake-by-name, real-device voice input and spoken output, live OpenRouter inference, imported Android audio, mixed Android ambience and broader assistant actions remain open in this preview.

## Android redesign and device QA

The previous layout used similar surfaces for progress, tasks and actions, made the first screen hard to scan, and left the native system bars visually disconnected from the app. The assistant opened with instructions and configuration competing with the composer. Native audio queried Media3 every 1.5 seconds while the app was visible, even when audio was idle. The redesigned shell uses a compact progress card, task search and sections, a focus dial with presets, and actionable empty-chat suggestions. Playback uses Media3 events and refreshes when the app comes to the foreground. The cold startup path reuses the snapshot read to determine whether it needs to check backend readiness.

| Check | Environment and result |
| --- | --- |
| `npm run lint`, `npx tsc --noEmit`, `npm test` | Linux. Lint, TypeScript and all 20 unit tests passed. |
| `node --test tests/task-transactions.integration.mjs` | Disposable PostgreSQL 16. Passed receipt contention and replay, rollback, task rewards, weekly instances and assistant approval checks. |
| `node tests/browser-sync.integration.mjs` | Chromium, local Next.js and disposable PostgreSQL. Passed rewards, sync recovery, conflicts, reauthentication and offline assistant commands. |
| `GITGUD_API_ORIGIN=https://gitgud-hq.vercel.app npm run mobile:build`, `GITGUD_ANDROID_ABI=arm64-v8a android/gradlew -p android assembleDebug` | JDK 21 and Android SDK 37. Built and installed on a realme RMX5108 running Android 16 with an existing account. Verified five tabs at 360 CSS pixels with the document stationary, progress, search, task and Fam sections, wallpaper switching, the timer, cross-tab audio and local assistant help. |
| `bash tests/helpers/build-android-test-apk.sh`, `node tests/android-sync.integration.mjs` | Android 14 x86-64 emulator, loopback TLS relay and disposable PostgreSQL. Verified native audio behind Home, offline partial completion across force-stop, dropped push response and exact replay, rewards, conflict resolution, offline deletion, and the Android microphone and background listening lifecycle. |
| Live Gemma request | The app used the account’s saved `google/gemma-4-26b-a4b-it:free` setting. Both neutral read-only requests encountered OpenRouter HTTP 429. A successful model reply remains unverified. |

The architecture-specific APK saves roughly 33 MB compared with the earlier universal APK and includes the same bundled music and ambience. Cold-launch samples were not consistent enough to establish a startup speed improvement. Live Google consent, real spoken transcription and wake phrase recognition, and authenticated Fam writes on the physical phone were outside this pass. The emulator microphone check covers permission prompts and the service lifecycle. This redesign introduces no database migration.
