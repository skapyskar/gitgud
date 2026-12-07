# Skar voice readiness

Updated: 2026-12-08

This documents the existing voice integration points for a later hands-free overhaul. It does not claim always-on wake-word, interruption, or physical-device acceptance.

## Existing path

- `src/lib/voice/speech.ts` is the shared browser/Capacitor facade. On web it uses the browser Web Speech API when available. On Android it calls the `GitGudSpeech` Capacitor plugin for on-device recognition and TTS. It segments recognition, filters filler-only transcripts, and exposes wake start/stop/state/resume.
- `src/lib/voice/speechEndpoint.ts` owns endpoint timing: meaningful speech has a 2-second quiet window; filler-only recovery has a 5-second window. Android dictation has a longer hard ceiling while it waits for recognition segments.
- `android/app/src/main/java/com/gitgud/app/GitGudSpeech.java` requests microphone and notification permission for wake listening, can request the Android default-assistant role, manages speech recognition and offline TTS, and stops/resumes the wake service around dictation and speech output.
- `GitGudWakeService.java` is the opt-in foreground wake listener. It uses a bundled/downloaded Vosk model, a visible ongoing notification and a foreground microphone service. It requires Android 12+ and the app selected as the system assistant. It is not an unconditional background listener.
- `SkarInteractionService.java` and `SkarSessionService.java` are the Android voice-interaction entry points. The selected assistant role can launch the app from wake; user choice and OS policy remain required.
- `src/app/dashboard/components/VoiceAssistantDock.tsx` owns chat submission, speech UI state, spoken response, cancellation and the app-side device workflow handoff. Online requests route through `/api/assistant/chat`; recognized text still uses the normal chat router.
- `src/lib/assistant/focusCommands.ts` and `audioCommands.ts` dispatch typed browser events to the mounted Focus timer and audio player. The same functions are called by `routineDeviceClient.ts` after server claim. A device action is acknowledged only after its adapter returns a state snapshot accepted by `routineDeviceAction.ts` and the authenticated route persists the receipt.
- Android playback is hosted by `GitGudPlayback` and `GitGudPlaybackService` using Media3 `ExoPlayer`/`MediaSession`; audio focus and noisy-route handling are enabled. Browser playback and ambience use the existing `useAudioDock` WebAudio engine.

## Readiness limits

- Browser wake support depends on Web Speech availability and the page being available; it does not provide a cross-app Android wake word.
- Background wake is an explicit Android opt-in that requires assistant-role selection, microphone permission, notification permission and an eligible OS version. OEM battery policy and OS foreground-service rules can still stop or limit it.
- This milestone did not physically exercise a phone, wake recognition, audio focus, Bluetooth/headset interruption, TTS barge-in, screen-off behavior, reboot recovery or concurrent audio. Automated receipts for device adapters are simulated unless a browser event handler was actually observed.
- Native speech has explicit stop/speak and wake handoff hooks, but the end-to-end interaction does not yet establish robust barge-in during TTS or guaranteed interruption of every audio route. These require device tests and a subsequent voice-focused design.
- Browser and Android capability must be checked at runtime. Unsupported operations should return unavailable/unknown, not an inferred success.

## Next voice-overhaul integration points

1. Keep `speech.ts` as the facade and extend its typed capability report for recognition, TTS, wake, interruption and audio focus by platform.
2. Route recognized text through the existing assistant chat/workflow path; do not create a voice-only executor.
3. Use the existing `GitGudSpeech`/`GitGudWakeService` bridge for Android wake lifecycle and add explicit barge-in/audio-focus behavior there, protected by native tests and device acceptance.
4. Keep the existing `routineDeviceClient` claim/receipt flow as the only handoff for remote plans. Include observed timer/player state in receipts and retain uncertain-outcome no-replay behavior.
5. Verify Android foreground notification, permission denial/recovery, wake-to-command, spoken confirmation, user interruption, app backgrounding and playback focus on physical supported devices before claiming hands-free readiness.
