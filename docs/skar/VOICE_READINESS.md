# Skar voice readiness

Updated: 2026-12-08

This records the Android-first voice lifecycle work and its acceptance boundary. It does not claim cross-app always-on recording, acoustic barge-in, or physical-device acceptance.

## Existing path and changes

- `src/lib/voice/speech.ts` remains the shared browser/Capacitor facade. Browser recognition receives interim and final transcripts; Android uses one on-device `SpeechRecognizer` session per turn rather than restarting it after each result. Both paths carry optional confidence and partial transcript callbacks.
- `src/lib/voice/voiceSession.ts` owns a single turn ID and lifecycle (`idle`, `listening`, `processing`, `speaking`, `follow-up`, `cancelled`, `error`). It rejects stale/duplicate results and prevents a new microphone claim while output is active. `VoiceAssistantDock.tsx` uses this controller and continues to send voice and text through the same chat, authorization, workflow and device paths.
- `src/lib/voice/speechEndpoint.ts` owns bounded endpoint choices. The user can choose 1/1.5/2/3 seconds of silence before sending and a 15/30/45 second maximum recognition session. Filler-only recovery remains at least five seconds. Follow-up inactivity remains configurable separately at 30/60/120/300 seconds.
- Spoken approval requires recognizer confidence of at least 0.75 and is sent to the same account-scoped approval endpoint as the UI. Low-confidence or absent-confidence speech leaves the preview pending. General speech with a reported score below 0.45 is rejected; providers that omit confidence can still submit ordinary commands, but cannot approve by voice.
- `src/lib/voice/spokenSummary.ts` uses verified receipts and workflow status ahead of provider prose for action summaries. It strips URLs, common operation IDs, JSON fragments and code blocks from spoken text.
- `android/app/src/main/java/com/gitgud/app/GitGudSpeech.java` requests microphone and notification permission for wake listening, can request the Android default-assistant role, manages on-device recognition and offline TTS, and stops/resumes the wake service around dictation. TTS requests transient audio focus and stops if focus is lost.
- `GitGudWakeService.java` is the opt-in foreground wake listener. Vosk owns live microphone recognition and can return the wake phrase plus adjacent command in one transcript; it does not persist or retain raw audio in app storage. The app keeps only a bounded command string and confidence until handoff, then releases the microphone before `GitGudSpeech` starts dictation. If Vosk returns only the wake phrase, the assistant opens an interactive prompt and recognition begins as a new turn. It uses a visible notification and foreground microphone service. It requires Android 12+ and the app selected as the system assistant.
- `SkarInteractionService.java` and `SkarSessionService.java` are the Android voice-interaction entry points. The selected assistant role can launch the app from wake; user choice and OS policy remain required.
- `src/app/dashboard/components/VoiceAssistantDock.tsx` owns chat submission, speech UI state, spoken response, cancellation and app-side device handoff. Online requests route through `/api/assistant/chat`; recognized text uses the normal chat router.
- `focusCommands.ts` and `audioCommands.ts` dispatch typed browser events to the mounted Focus timer and audio player. `routineDeviceClient.ts` uses the same adapter after server claim. An action is acknowledged only after its adapter returns an observed state accepted by `routineDeviceAction.ts` and the authenticated route persists the receipt.
- Android playback uses Media3 `ExoPlayer`/`MediaSession` with audio focus and noisy-route handling; browser music and ambience use the existing `useAudioDock` WebAudio engine.

## Behavior and platform boundaries

- Tapping the mic while TTS speaks stops output before opening recognition. This is explicit touch-to-interrupt, not acoustic hands-free barge-in. Recognition is not opened during TTS, which avoids recognizing the assistant's own voice. Android acoustic echo cancellation and simultaneous wake listening are not implemented.
- Android confidence is optional because `SpeechRecognizer` may omit `CONFIDENCE_SCORES`; spoken approval then fails closed and the user can use the visible approval button. Existing server authorization, approval expiry, account scope and reauthentication remain authoritative.
- Browser wake depends on Web Speech availability and the page being available; it does not provide cross-app Android wake.
- Background wake is an Android opt-in requiring assistant-role selection, microphone permission, notification permission and an eligible OS version. OEM battery policy and foreground-service restrictions can still stop or limit it. The service is visible and not guaranteed after background restriction, interruption or reboot.
- This implementation rejects wake handoff while the device is locked. It does not claim stealth recording or permission bypass.
- Nine Android JVM unit tests pass and the loopback-only physical-test APK builds with a temporary checksum-verified JDK 21. On a realme RMX5108 running Android 16, the separately installed test package authenticated to the isolated backend and loaded Today with synthetic tasks; a typed offline backlog query returned five cached items. Physical voice checks await the user's choice on Android's microphone permission dialog, notification permission, and selecting GitGud as assistant; no speech, wake, TTS, audio or approval measurements have been collected yet. See `ANDROID_PHYSICAL_ACCEPTANCE.md` for the per-journey ledger.

## Acceptance evidence and physical retest

The browser acceptance trace at `docs/skar/DEVICE_BROWSER_ACCEPTANCE_TRACE.json` enters through a synthetic Web Speech transcript, reaches the authenticated chat endpoint unchanged, asserts the expected three-step typed plan before execution, and verifies actual browser Focus state, paused music, workflow steps and durable device receipts. The provider response is a request-specific synthetic fixture. This is not live-model or Android evidence.

Physical retest checklist (run only after authorizing/installing the isolated test package):

1. Enable wake listening while GitGud is foregrounded and select GitGud as the Android assistant if prompted.
2. With the phone unlocked, say “Skar, [command]” in one breath and verify the transcript and resulting action.
3. Test a spoken approval and a low-confidence/misheard “approve”; the latter must leave the proposal pending. Use the approval button as fallback.
4. Tap the mic while Skar speaks and confirm output stops before recognition begins. Test music/ambience on speaker, wired headset and Bluetooth.
5. Revoke microphone and notification permissions; background, lock, interrupt with a call and reboot to observe OS restrictions.

Cancellation stops speech or waiting; it does not reverse a committed task or device effect. Check workflow state before retrying any uncertain operation.
