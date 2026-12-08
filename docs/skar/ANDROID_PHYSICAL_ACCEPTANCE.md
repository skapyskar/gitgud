# Skar physical Android acceptance

Updated: 2026-12-08

## Current status: installed; voice checks await phone-side consent

The USB-connected device is a realme RMX5108 running Android 16 (API 36). ADB can read package metadata. The original `com.gitgud.app` package is version `1.2.4` / version code 7, debuggable, and ARM64. The isolated `com.gitgud.app.physicaltest` package is installed separately. Both apps currently deny `RECORD_AUDIO` and `POST_NOTIFICATIONS`. The system assistant role is held by Google; GitGud is not selected.

During the initial readiness pass, no app was launched or modified. After the user explicitly authorized the side-by-side method, the isolated `com.gitgud.app.physicaltest` APK was installed and launched. The existing `com.gitgud.app` package and its data remain present and untouched. No runtime permission or assistant-role setting was changed. The original package's configured API origin was inspected but never contacted. The baseline `app-debug.apk` points to `https://example.invalid`, so it is unsuitable for isolated acceptance.

## Isolated test backend and APK

- `.env.local` configures the disposable `gitgud_manual` PostgreSQL database on loopback port 32781 and the local app at `http://localhost:3000`. No production database or account was accessed.
- Host checks after restarting the local development server returned HTTP 200 for `/api/auth/session` (719 ms), `/login` (1.41 s) and `/dashboard` (908 ms). After installation, the Android app signed into the disposable account and rendered its dashboard. The development-server log recorded `POST /api/auth/credentials-login` 200, `/api/mobile/health` 200, `/api/sync/pull` 200, and successful assistant availability/rules/routines/connection/session requests. This confirms the installed Android app reached the isolated backend through the USB reverse tunnel; the host curl timings above are not Android latency measurements.
- The candidate physical-test APK uses `http://127.0.0.1:3000` and is built as `com.gitgud.app.physicaltest` version `1.2.4-physical-test`, with the visible label `GitGud Physical Test`. Its debug-only native API policy permits HTTP only to `localhost` or `127.0.0.1`, and its Android network security config denies other cleartext destinations; release builds remain HTTPS-only. ADB reverse forwarding is the intended USB bridge. The APK is signed with the same Android debug certificate as the existing package, but the distinct application ID gives it separate app storage and avoids replacing the installed package.
- The synthetic `skar_manual_test` account exists in `gitgud_manual`. Authentication succeeded through the installed app. Credential values are not recorded in this report or its logs.
- Candidate: `android/app/build/outputs/apk/physical-test/skar-physical-test.apk` (161 MB; SHA-256 `55d995140db929e9740f45d5f00abf084b5b24c07dd4e77a7b9a5a260fa06186`). The embedded native API origin was checked inside the APK and is loopback. The original `android/app/build/outputs/apk/debug/app-debug.apk` was preserved byte-for-byte (SHA-256 `a53e5b6caafae8f985b64c7b38f064b95349ad9d8ff7bda0061b8ff68d48145f`).
- Earlier raw connectivity probes were inconclusive: `adb shell nc` sent no bytes, and an `app_process` network probe was aborted. They are superseded by the successful in-app credential login and authenticated API requests recorded above. The local development server is running on `127.0.0.1:3000`; the temporary reverse mapping `tcp:3000 -> tcp:3000` is currently active for this acceptance session.

## Physical results

| Journey | Status | Evidence / blocker |
|---|---|---|
| Side-by-side launch and isolated backend login/sync | PASS | Installed package launched on Android 16; app UI reached Today dashboard. Server recorded credential login, mobile health and sync pull as HTTP 200 over the reverse tunnel. Existing package remained installed. |
| Offline simple local read (typed, not voice) | PASS | With `adb reverse tcp:3000` temporarily removed, the installed app answered “Show my backlog” with five cached open tasks. The tunnel was restored immediately; no task state changed. This is a local text-path result, not microphone acceptance. |
| Foreground microphone recognition and TTS | BLOCKED | Tapping the mic opened Android's `RECORD_AUDIO` consent dialog. No option was selected, so recognition/TTS has not started. |
| Wake phrase plus same-breath command | BLOCKED | GitGud is not the selected assistant; no wake service was started. |
| Wake from another app while unlocked | BLOCKED | Test app is installed, but microphone/notification permissions are denied and Google remains the selected system assistant. |
| Follow-up conversation | BLOCKED | Requires user-granted microphone permission and physical speech input. |
| Focus and music controls | BLOCKED | No physical app/device action was issued. Browser results are recorded separately in `VOICE_ACCEPTANCE.md`. |
| Spoken approval, cancellation, correction | BLOCKED | No proposal or voice confirmation was created. |
| Touch-to-interrupt TTS | BLOCKED | No physical TTS output was started. |
| Offline command and unavailable-provider behavior | BLOCKED | App session is active, but voice input and assistant path require microphone permission; no offline spoken command was tested. |
| Permission revocation, backgrounding, audio-focus interruption | BLOCKED | Requires user-granted permissions and voice session setup; no revocation or interruption was induced. |

Wake success, lost words, transcription accuracy, recognizer confidence, recognition/response latency, actual mic ownership, and speaker/headset behavior have **no physical measurements yet**. A sanitized logcat slice was checked after app launch; no speech/wake events were present because no voice session was started. The Android microphone permission dialog is currently open and awaits the user's choice. Acoustic barge-in remains unimplemented.

## Installed test setup and remaining phone-side actions

The user authorized the isolated APK and it was installed **side-by-side** using:

```sh
adb install /home/aayushdwivedi/Projects/gitgud/android/app/build/outputs/apk/physical-test/skar-physical-test.apk
```

This created package `com.gitgud.app.physicaltest`; it did not replace, uninstall, or clear data for `com.gitgud.app`. The test app is installed. Android still requires user action to grant microphone and notification permissions and to select GitGud as the assistant. The local backend must remain running; the temporary USB mapping exposes only the loopback backend on the phone:

```sh
adb reverse tcp:3000 tcp:3000
```

Do not reinstall the test package. The phone is currently on its signed-in Today screen. Before voice tests, grant microphone and notification permissions for **GitGud Physical Test**, then select GitGud as the Android assistant for wake tests. Make those OS-level choices on the phone; they have not been changed by ADB.

## Acceptance protocol after permissions and assistant selection

Use the isolated test account and the app's visible status/receipts. Before each write, record the task/workflow state. Then test:

1. Foreground: issue a short read command and a TTS reply; verify transcript and speaker output.
2. One breath: say “Skar, pause my focus timer”; record recognized text, confidence if provided, elapsed recognition time and visible timer state.
3. Cross-app wake: while unlocked in another app, say “Skar, start a 15-minute focus session”; verify wake, transcript, timer, assistant response and receipt.
4. Follow-up: ask a read question, then refer to the result (“pause it”) and verify contextual resolution.
5. Device workflow: start Focus linked to a named task, then pause music; inspect workflow steps, device receipts, timer and MediaSession/player state.
6. Approval: prepare a reversible task priority change. Test clear spoken approval, cancellation, a correction, ambiguous response, low-confidence approval, and unrelated speech. Only the exact current preview may commit.
7. Touch interrupt: start a longer spoken response and tap the mic; verify TTS stops before recognition begins.
8. Offline: disable network while retaining the app, try a simple supported local command, and verify provider-dependent compounds disclose the limitation without partial writes. Reconnect and compare persisted state.
9. Interruptions/routes: revoke then restore permissions through Android Settings; background the app, lock/unlock it, take a call, and test phone speaker and any available headset. Record OEM/OS behavior without claiming unsupported locked-device wake.

Capture only relevant logcat tags (`GitGudSpeech`, `GitGudWakeService`, `GitGudApi`, `Capacitor`) and redact cookies, account identifiers, speech content not needed for diagnosis, and tokens. Compare the account's before/after rows and workflow/device receipts. Do not replay an action with an uncertain receipt.

## Local build evidence

The loopback policy unit tests pass (9 total Android JVM tests, 0 failures), and `assembleDebug` succeeds under a temporary JDK 21. Android target 37 and device API 36 are compatible at the manifest level; runtime behavior still requires physical exercise. The baseline APK remains unchanged at its documented path.
