# Skar voice milestone acceptance

Date: 2026-12-08

Branch baseline: `dev/skar-2.0-checkpoints` at `6cf1e81`

Scope: Android-first session and speech lifecycle; no provider benchmark, production data, install or release.

## Verified in this workspace

| Evidence | Result | What it proves |
|---|---|---|
| Focused Node tests | 12 passing across voice session, spoken summary, endpoint, speech text and follow-up | Session transitions, one-submission/stale callback rejection, confidence gates, safe interruption, timeout normalization and receipt-first spoken summaries |
| Browser acceptance | PASS, synthetic speech/provider | A test SpeechRecognition transcript reached `/api/assistant/chat` unchanged. The test asserted the request-specific plan before execution, then exercised authenticated chat, workflow, actual browser Focus and music handlers, and disposable PostgreSQL receipts. |
| Persisted workflow | `COMMITTED`; resolve task → start Focus → pause music steps completed | The plan resolved the highest-priority account task, linked the 25-minute Focus timer, paused browser music and persisted two device receipts. The browser UI reflected running Focus and paused music. |
| Full Node suite | 253 passing, 0 failing at closure | Includes voice lifecycle and regression coverage; does not establish Android behavior. |
| TypeScript | `npx tsc --noEmit` passed at closure | Static checks only; not native/device evidence. |
| ESLint | `npm run lint` passed at closure with 0 errors and 1 existing warning in `tests/workflow-plan.integration.mjs:211` | Static checks only. |
| Android JVM tests | 6 passing, 0 failing (`WakeCommandTest`, `WakeRecoveryPolicyTest`, Capacitor sample test) | Wake phrase prefix extraction and recovery policy; does not exercise microphone hardware. |
| Android debug APK | `assembleDebug` succeeded with verified temporary Temurin JDK 21 | APK package `com.gitgud.app`, version `1.2.4`, compile SDK 37. No installation performed. |

The provider boundary used a local request-specific synthetic fixture. Speech was also synthetic (browser Web Speech test double, confidence 0.98). The browser DOM, authenticated application routes, workflow executor, PostgreSQL state, device event handlers, timer and audio controller were real. This is an integrated browser simulation, not live AI, Android speech, emulator, or physical-device E2E.

Detailed persisted state and sanitized receipts: [`DEVICE_BROWSER_ACCEPTANCE_TRACE.json`](DEVICE_BROWSER_ACCEPTANCE_TRACE.json).

## Implementation notes

- `VoiceSessionController` owns turn identity and rejects duplicate/stale callbacks, concurrent mic starts and low-confidence text. Voice and typed requests continue through the existing `VoiceAssistantDock` and chat/execution architecture.
- Browser speech exposes interim/final transcripts. Android reports partial text and optional final confidence from the existing on-device recognizer. Vosk remains the opt-in offline wake listener and preserves same-breath command text.
- Recognition has user-selectable 15/30/45-second session ceilings and 1/1.5/2/3-second silence endpoints. Filler recovery is at least five seconds; follow-up duration is separate.
- Spoken approval requires confidence >= 0.75. Missing Android confidence fails closed and leaves the proposal pending. No stale approval is authorized by this voice layer; existing approval endpoints and server checks remain authoritative.
- TTS uses transient audio focus and supports touch-to-interrupt from the mic control. The microphone opens only after TTS stops. Acoustic barge-in/AEC is not implemented, to avoid listening to assistant-generated speech.
- Spoken action feedback prefers committed receipts and workflow status. Pending approval, partial commit, failure and unknown outcome have distinct responses. Internal IDs, URLs, JSON and code blocks are filtered from spoken text.

## Not verified / blockers

- `adb devices -l` returned no attached devices.
- Java was absent system-wide. A temporary Temurin JDK 17 was insufficient for the Capacitor Local Notifications toolchain; a temporary Temurin JDK 21 (download checksum verified) allowed the Gradle test and debug build to complete. No system Java configuration was changed.
- `adb devices -l` still lists no attached devices. No app was installed or replaced.
- Physical wake word, microphone handoff, native confidence availability, TTS audio focus, acoustic echo, Bluetooth routes, screen-off/background service behavior, locked-device behavior and native approvals have not been tested.
- Android OS rules and OEM power policy can limit opt-in foreground microphone service. GitGud requires assistant-role selection, microphone/notification permissions and an unlocked device for wake handoff. Do not describe this as guaranteed always-on listening.
- Browser test used a simulated transcript and provider plan; it does not measure recognition or model latency.

## Physical Android retest

1. Review and install the debug APK at `android/app/build/outputs/apk/debug/app-debug.apk` only when a device is attached; preserve the installed package and user data.
2. Grant microphone and notifications, then opt into “Skar” and choose GitGud as the Android assistant when prompted.
3. With the phone unlocked, say “Skar, pause my focus timer” in one breath. Verify transcript, visible timer state and response.
4. Ask for a task update that produces a preview; test low-confidence/misheard “approve” leaves the preview pending, then approve clearly or tap the button and verify persisted state.
5. While Skar is speaking, tap the mic. Confirm TTS stops before listening begins. Test music and ambience over speaker, wired and Bluetooth audio.
6. Revoke permissions, background the app, lock the phone, interrupt with a call and reboot. Confirm the app reports limits and never claims an unverified action.

Cancellation stops waiting or speech; it does not reverse a committed task or device effect. Check the saved workflow before retrying any uncertain operation.
