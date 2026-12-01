# Android Mobile Setup — GitGud

## Prerequisites
- **JDK:** 17+
- **Android Studio:** Ladybug or newer with Android SDK 35 (`compileSdk 35`, `minSdk 24`)
- **Node.js:** 20+

## Configuration
- `capacitor.config.ts`: Configures `appId: "com.gitgud.app"`, `appName: "GitGud"`, and `CAPACITOR_SERVER_URL`.
- `android/app/src/main/AndroidManifest.xml`: Grants `INTERNET`, `ACCESS_NETWORK_STATE`, `RECORD_AUDIO`, and registers deep link `com.gitgud.app://auth`.

## Build & Install
1. Open `android/` in Android Studio or run Gradle from `android/`:
   - Debug APK: `./gradlew assembleDebug` (outputs `android/app/build/outputs/apk/debug/app-debug.apk`)
   - Release AAB: `./gradlew bundleRelease`
2. Install on a connected device with USB debugging enabled:
   - `adb install -r android/app/build/outputs/apk/debug/app-debug.apk`
