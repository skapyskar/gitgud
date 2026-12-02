#!/usr/bin/env bash
set -euo pipefail

: "${GITGUD_ANDROID_FIXTURE:?Set GITGUD_ANDROID_FIXTURE to a disposable absolute directory}"
mkdir -p "$GITGUD_ANDROID_FIXTURE"/res/{raw,xml}
openssl req -x509 -newkey rsa:2048 -sha256 -nodes -days 1 \
  -subj /CN=127.0.0.1 -addext subjectAltName=IP:127.0.0.1 \
  -keyout "$GITGUD_ANDROID_FIXTURE/key.pem" -out "$GITGUD_ANDROID_FIXTURE/cert.pem"
cp "$GITGUD_ANDROID_FIXTURE/cert.pem" "$GITGUD_ANDROID_FIXTURE/res/raw/gitgud_qa_ca.pem"
cat > "$GITGUD_ANDROID_FIXTURE/res/xml/gitgud_qa_network.xml" <<'XML'
<network-security-config>
  <domain-config cleartextTrafficPermitted="false">
    <domain>127.0.0.1</domain>
    <trust-anchors><certificates src="@raw/gitgud_qa_ca"/></trust-anchors>
  </domain-config>
</network-security-config>
XML
cat > "$GITGUD_ANDROID_FIXTURE/AndroidManifest.xml" <<'XML'
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
  <application android:networkSecurityConfig="@xml/gitgud_qa_network"/>
</manifest>
XML
cat > "$GITGUD_ANDROID_FIXTURE/overlay.gradle" <<'GRADLE'
gradle.beforeProject { project ->
    if (project.path == ':app') {
        project.pluginManager.withPlugin('com.android.application') {
            def fixture = System.getenv('GITGUD_ANDROID_FIXTURE')
            project.android.sourceSets.debug.manifest.srcFile(fixture + '/AndroidManifest.xml')
            project.android.sourceSets.debug.res.srcDir(fixture + '/res')
        }
    }
}
GRADLE
GITGUD_API_ORIGIN=https://127.0.0.1:3443 npm run mobile:build
android/gradlew -p android -I "$GITGUD_ANDROID_FIXTURE/overlay.gradle" assembleDebug
cp android/app/build/outputs/apk/debug/app-debug.apk "$GITGUD_ANDROID_FIXTURE/emulator-debug.apk"
