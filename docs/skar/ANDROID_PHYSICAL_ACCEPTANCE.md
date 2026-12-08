# Skar physical Android acceptance

Updated: 2026-12-08

## Current status: installation authorization required

The USB-connected device is a realme RMX5108 running Android 16 (API 36). ADB can read package metadata. The existing `com.gitgud.app` package is installed as version `1.2.4` / version code 7, is debuggable, and uses `arm64-v8a`. Its granted runtime state currently denies both `RECORD_AUDIO` and `POST_NOTIFICATIONS`. The system assistant role is held by Google; GitGud is not selected.

No app was launched, installed, updated, uninstalled, or granted permissions during this readiness pass. The installed package's API origin was inspected but never contacted. The previously built `app-debug.apk` points to `https://example.invalid`, so it is unsuitable for isolated acceptance.

## Isolated test backend and APK

- `.env.local` configures the disposable `gitgud_manual` PostgreSQL database on loopback port 32781 and the local app at `http://localhost:3000`. No production database or account was accessed.
- Host checks after restarting the local development server returned HTTP 200 for `/api/auth/session` (719 ms), `/login` (1.41 s) and `/dashboard` (908 ms). The supplied development-server log also showed successful dashboard, sync, assistant-session, auth-session, login, routine and chat requests. These are host/browser-server measurements, not Android app connectivity evidence.
- The candidate physical-test APK uses `http://127.0.0.1:3000` and is built as `com.gitgud.app.physicaltest` version `1.2.4-physical-test`, with the visible label `GitGud Physical Test`. Its debug-only native API policy permits HTTP only to `localhost` or `127.0.0.1`, and its Android network security config denies other cleartext destinations; release builds remain HTTPS-only. ADB reverse forwarding is the intended USB bridge. The APK is signed with the same Android debug certificate as the existing package, but the distinct application ID gives it separate app storage and avoids replacing the installed package.
- The synthetic `skar_manual_test` account exists in `gitgud_manual`; no password was read or authentication attempted.
- Candidate: `android/app/build/outputs/apk/physical-test/skar-physical-test.apk` (161 MB; SHA-256 `55d995140db929e9740f45d5f00abf084b5b24c07dd4e77a7b9a5a260fa06186`). The embedded native API origin was checked inside the APK and is loopback. The original `android/app/build/outputs/apk/debug/app-debug.apk` was preserved byte-for-byte (SHA-256 `a53e5b6caafae8f985b64c7b38f064b95349ad9d8ff7bda0061b8ff68d48145f`).
- The backend was not reached through the installed GitGud app because the test APK has not been authorized or installed. A raw `adb shell nc` probe sent no bytes, and an `app_process` network probe was aborted by Android before making a request; neither is counted as connectivity evidence. No reverse mapping is active. The local development server is currently running on `127.0.0.1:3000` for the manual acceptance session.

## Physical results

| Journey | Status | Evidence / blocker |
|---|---|---|
| Foreground microphone recognition and TTS | BLOCKED | Test APK is not installed; existing package microphone permission is denied. |
| Wake phrase plus same-breath command | BLOCKED | GitGud is not the selected assistant; no wake service was started. |
| Wake from another app while unlocked | BLOCKED | Requires installation, microphone/notification permissions, and selecting GitGud as assistant. |
| Follow-up conversation | BLOCKED | Requires installed app and speech input. |
| Focus and music controls | BLOCKED | No physical app/device action was issued. Browser results are recorded separately in `VOICE_ACCEPTANCE.md`. |
| Spoken approval, cancellation, correction | BLOCKED | No proposal or voice confirmation was created. |
| Touch-to-interrupt TTS | BLOCKED | No physical TTS output was started. |
| Offline command and unavailable-provider behavior | BLOCKED | No physical app session was started. |
| Permission revocation, backgrounding, audio-focus interruption | BLOCKED | Requires the test app to be installed and user permissions/assistant selection. |

Wake success, lost words, transcription accuracy, recognizer confidence, recognition/response latency, actual mic ownership, and speaker/headset behavior have **no physical measurements yet**. No app logcat was collected because the app was not launched. Acoustic barge-in remains unimplemented.

## Authorization needed

Authorize installing this exact isolated APK **side-by-side**:

```sh
adb install /home/aayushdwivedi/Projects/gitgud/android/app/build/outputs/apk/physical-test/skar-physical-test.apk
```

This creates package `com.gitgud.app.physicaltest`; it does not replace, uninstall, or clear data for `com.gitgud.app`. After installation, Android will still require explicit user action to grant microphone and notification permissions and to select GitGud as the assistant. The local backend must remain running, and this temporary USB mapping can expose only the loopback backend on the phone:

```sh
adb reverse tcp:3000 tcp:3000
```

No install or permission grant will happen until this method is explicitly authorized.

## Acceptance protocol after authorization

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
