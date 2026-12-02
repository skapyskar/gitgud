# GitGud on Android

Capacitor loads a bundled React build of the GitGud dashboard, themes and focus media. Its native bridge sends API requests to the HTTPS origin configured at build time. The backend uses its database session, and the bridge keeps the session cookie out of JavaScript. The local IndexedDB snapshot and mutation queue are scoped to the account. Signing out clears the native session and preserves the account queue for its next sign-in.

Use Node 24, JDK 21, Android SDK 37 and the repository Gradle wrapper. Set `JAVA_HOME` and `ANDROID_HOME` for your installation. Deploy the API and apply Prisma migrations in the target environment first.

```sh
npm ci
GITGUD_API_ORIGIN=https://your-gitgud-host.example npm run mobile:build
android/gradlew -p android assembleDebug
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

Use an existing GitGud username and password to sign in. Android OAuth onboarding and credential setup currently use the web experience. First sign-in needs connectivity. Fam operations and provider-backed chat require connectivity. Android speech input depends on the installed recognition service and the microphone permission. The app ID is `com.gitgud.app`.
