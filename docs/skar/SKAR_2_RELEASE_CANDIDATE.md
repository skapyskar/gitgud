# Skar 2.0 Release Candidate

## Candidate state

Feature work is frozen at checkpoint `0981763` on `dev/skar-2.0-checkpoints`. Earlier feature slices are preserved in its ancestry, including opt-in task deadline alerts, bounded event-driven suggestions, schedule preference handling, structured fail-closed offline routing, and the workflow/voice/device capability baseline. See [REMAINING_FUNCTIONAL_COMPLETION.md](REMAINING_FUNCTIONAL_COMPLETION.md) and [CAPABILITY_MATRIX.md](CAPABILITY_MATRIX.md) for boundaries.

**Release-candidate APK built locally:** `android/app/build/outputs/apk/remoteTest/app-remoteTest.apk`.

## Reproducible side-by-side build

The repository contains an uncommitted user-owned `remoteTest` build type in `android/app/build.gradle`. It appends `.physicalremote` to the production app ID, marks the variant debuggable, and uses the same debug signing configuration. Review/preserve this edit before building; do not change the production ID or signing configuration.

With a compatible JDK and Android SDK installed/configured, from the repository root:

```bash
export GITGUD_API_ORIGIN='https://<authorized-isolated-test-backend-host>'
npm run mobile:build
cd android
./gradlew assembleRemoteTest
cd ..
```

`GITGUD_API_ORIGIN` must be the authorized isolated test backend HTTPS origin. `scripts/build-mobile.mjs` rejects non-HTTPS origins. Do not use localhost, production, credentials, or secret query parameters. The generated web assets embed this origin, so verify before build. Expected APK path: `android/app/build/outputs/apk/remoteTest/app-remoteTest.apk`.

After a successful build, verify rather than assume:

```bash
apkanalyzer manifest application-id android/app/build/outputs/apk/remoteTest/app-remoteTest.apk
apkanalyzer manifest version-code android/app/build/outputs/apk/remoteTest/app-remoteTest.apk
apkanalyzer manifest version-name android/app/build/outputs/apk/remoteTest/app-remoteTest.apk
sha256sum android/app/build/outputs/apk/remoteTest/app-remoteTest.apk
```

Inspect the packaged Capacitor configuration/assets to confirm the isolated backend origin and absence of credentials. Do not install or publish this APK as part of this task. It should install side by side as `com.gitgud.app.physicalremote` if the existing variant configuration is retained.

## Verification recorded

- `npm test`: 304 passed, 0 failed.
- `npm run lint`: zero errors; one existing warning at `tests/workflow-plan.integration.mjs:211` (`no-unused-expressions`).
- `npx tsc --noEmit`: passed at the final feature checkpoint (see completion ledger).
- `git diff --check`: passed for the final feature documentation checkpoint.
- No physical Android, live-model, production-data, or OS notification delivery verification is claimed.
- `npm run mobile:build` and `cd android && ./gradlew assembleRemoteTest` succeeded using JDK 21 and the existing Android SDK.
- APK identity verified with `aapt`: `com.gitgud.app.physicalremote`, version code `8`, version name `1.2.4-physical-remote-voice-fix-2`.
- Packaged Capacitor config verified to contain `https://cachyos.tailb61656.ts.net:8443`; no credentials are included in that config.
- APK SHA-256: `83e0906e1f5610a12f1371dda9ba11dc1cb606aeecb3a5a5a27a140962ad70c8`.
- APK signer certificate SHA-256 matches the existing physical-test APK: `af50cc07fa74abbc8c06e01c01d0e3c9dead6c00d7d005503f3a5c7a5ce8d5da`.

## Known limitations / Skar 2.1

- Acoustic barge-in remains deferred: current Android `SpeechRecognizer` does not expose PCM for app-controlled echo cancellation, and Vosk wake capture uses a separate microphone owner. A safe single-owner PCM/AEC/VAD path requires hardware echo/self-trigger validation.
- Offline interpretation remains deterministic and bounded; no advanced local semantic model was added.
- Scheduling is a bounded greedy planner, not a global optimizer.
- Physical speech, focus/audio, notification delivery/reboot behavior, live-model quality, and actual RC backend connectivity remain acceptance items.

## Consolidated acceptance checklist

- [ ] Install the newly built `remoteTest` APK side by side; confirm package, version, signer, backend origin, and checksum before installation. Preserve production app/data.
- [ ] Verify isolated-account login and sync; confirm no production data is accessible.
- [ ] Test task/habit create, update, completion, deletion, recurrence, ambiguity, negation, correction, offline queue, reconnection, and duplicate retry. Verify persisted state and receipts.
- [ ] Test provider plans, approval expiry, cancellation, stale correction, partial/uncertain outcomes, memory consent, routine save/run and cross-turn clarification using authorized synthetic/disposable data.
- [ ] Test reminder scheduling/cancellation, timezone boundary, quiet hours, task reconciliation, restart and permission revoke/grant; distinguish app schedule state from OS delivery.
- [ ] Test scheduling preview/apply, hard conflicts, soft preferences, unscheduled explanations, Focus completion suggestions, caps, quiet hours and deduplication.
- [ ] On physical Android, test foreground and background/locked limitations, wake + same-breath speech, follow-up, TTS interruption, speaker/headset routes, audio focus, Focus timer and music. Acoustic barge-in is not supported.
- [ ] Repeat selected provider journeys with a quota-available authorized model; separate proposals from actual executed outcomes. Stop on quota errors.
- [ ] Export sanitized transcript/receipts and record app build, backend, timezone, network, Android version, permissions and audio route. Do not include credentials or personal data unnecessarily.

## Rollback and recovery

The RC flavor is intended to be a separate app package; uninstalling that side-by-side package should leave production GitGud and its data intact. Do not uninstall/replace production to recover. If the test app has local queued work, sync or export/record it before uninstalling the test flavor; uninstalling it removes its local data. For an update, preserve package ID and signing key and install over the same test flavor. If signature/package validation differs, stop and keep the existing app installed. To recover backend state, use only the disposable isolated test account/database's documented reset procedure; never point the app at production to recover test data.
