# Android Mobile Setup — GitGud (Capacitor)

## Architecture
- Genuine Capacitor Android project (`@capacitor/core`, `@capacitor/android`, `@capacitor/app`, `@capacitor/network`, `@capacitor/cli`) generated via `npx cap add android`.
- Bundled offline-first shell in `android-web/index.html` synced to `android/app/src/main/assets/public/` via `npx cap sync android`. Launches **100% offline** from Capacitor's local WebView asset server without depending on a hosted URL.
- `MainActivity.java` extends `com.getcapacitor.BridgeActivity` and handles runtime `RECORD_AUDIO` + WebView `PermissionRequest` for microphone access.
- `AndroidManifest.xml` registers `INTERNET`, `ACCESS_NETWORK_STATE`, `RECORD_AUDIO`, and OAuth deep link `com.gitgud.app://auth`.

## Prerequisites
- **JDK:** 17+
- **Android Studio:** Ladybug or newer with Android SDK 35
- **Node.js:** 20+

## Build & Install
1. Sync web assets into Android: `npx cap sync android`
2. Build with the committed Gradle wrapper from `android/`:
   - Debug APK: `./gradlew assembleDebug`
   - Release AAB: `./gradlew bundleRelease`
3. Install on emulator or USB-debugging device:
   - `adb install -r android/app/build/outputs/apk/debug/app-debug.apk`
