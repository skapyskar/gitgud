# Android device validation checklist

## Source/build facts

The application source currently uses Android application ID `com.gitgud.app`, version `1.2.4` / versionCode `7`, minSdk 26, targetSdk 37. The mobile bundle and debug APK were rebuilt after reminder notification actions were added; see `TEST_REPORT.md` for the exact artifact SHA-256. The app registers tap, Dismiss, and Snooze 10 min handling and queues action receipts per account for retry. `adb devices -l` returned no attached devices, so all notification, wake, and audio behavior below remains unobserved.

## Device journey checklist

1. Install the debug APK and sign in with an isolated test account.
2. Configure a test OpenRouter key, verify it is masked/not returned, and verify online AI is off until explicitly enabled.
3. Exercise typed task commands online and offline; observe queued/synced/conflict outcomes and reward correctness.
4. Grant/deny/revoke microphone and notification permissions; select/deselect GitGud as Android's digital assistant. Test both “Skar” alone and “Skar, what do I have today?” in one breath; verify the latter reaches chat without clipped words or a second microphone start.
5. While hands-free listening is active, trigger a temporary microphone interruption (for example, start another app's voice capture), release it, and observe whether Skar reconnects. Confirm recovery stops after three attempts, shows the actionable unavailable state, and can be restarted from Assistant settings. Verify explicit disable and successful wake handoff cancel any pending retry.
6. Test “Skar” with screen unlocked, app foreground/background, screen locked, battery saver, reboot, force-stop, and OEM battery restrictions. Record which states work; do not infer from emulator success.
7. Test voice with media playing, wired and Bluetooth headsets, noise, pauses/fillers, long utterances and corrected transcripts.
8. Stop/cancel while listening, speaking, awaiting provider, and during a proposed/applying action; reconcile state before retrying.
9. Verify system bars/insets, keyboard resize, navigation, low-memory behavior, notification actions and accessibility.
10. For reminders, test one-time and weekly schedules, tap, Dismiss, Snooze 10 min, offline action receipt retry, cancellation of recurrence and snooze IDs, reboot, timezone change, notification permission revocation, force-stop and battery restrictions. A server action receipt alone does not prove Android delivered the notification.

| Scenario | Device / OS / OEM | Result | Evidence |
|---|---|---|---|
| Physical-device run | Not performed | Unverified | `adb devices -l` returned no attached devices |
| Wake latency / false accepts | Not measured | Unverified | Requires target device and recorded test protocol |
| Wake recovery after microphone error | Not performed | Unverified | New bounded retry policy has JVM tests only; trigger and observe on target device |
| ASR accuracy / clipping | Not measured | Unverified | Requires target device and speech set |
| Battery / thermal behavior | Not measured | Unverified | Requires sustained idle/load measurement |
| External audio / music coexistence | Not performed | Unverified | Requires headset and playback tests |

Do not mark this checklist complete using an emulator alone.
