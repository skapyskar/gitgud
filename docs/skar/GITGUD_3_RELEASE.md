# GitGud 3.0.0 production release status

## Prepared source

- Production source branch observed: GitHub default `main` (`3d3e6dc08c7740a47bb96548ff124cb5fcd545c7`). `dev/skar-2.0-checkpoints` is a direct descendant; its merge-base with `main` is exactly that commit. GitHub metadata confirms public repository `skapyskar/gitgud`, default branch `main`.
- Prepared local release worktree branch: `release/gitgud-3.0.0`; source consolidation was a conflict-free fast-forward from `main`. Release package settings are checkpointed at `de9b3c9` (version `3.0.0`, code `8`, test-only physical debug suffix removed). This branch is local and has not been pushed.
- Production Android application ID in `main`: `com.gitgud.app`, version `1.2.4`, version code `7`. This is the repository baseline only; Play/release history was not available, so a higher production version code is unverified. Skar test APKs use other IDs/configuration and are not a production release.
- The latest test APK signing certificate is Android debug signing. It is not evidence of compatibility with the user's production signing key.
- GitHub's latest production-named release is `GitGud Android 1.2.4` at tag `android-preview-3d3e6dc`, targeting the `main` base commit; its published asset metadata gives SHA-256 `cc2bf1daa144b357a367c437e74b3502100c0fbd0857fc8243806d72d85cbf5b`. Its release notes warn that 1.2.3 used a different signing certificate and required uninstall before 1.2.4, while 1.2.2 could update in place. This is a strong reason to verify the intended installed baseline, not assume signer continuity. Attempted read-only local inspection of the public APK asset was incomplete/malformed, so no manifest or signer claim is made from that download.

## Production state: not verified or changed

- Repository documentation and CI identify Vercel as the intended web host and use `https://gitgud-hq.vercel.app` for Android CI packaging. The Vercel project/environment and current deployment status were not accessible, so the live backend/origin is not independently confirmed.
- `.env.example` describes a Supabase pooled runtime DB and direct migration DB. This is template guidance, not proof of the live database provider/project/instance or migration status.
- The only local `.env.local` is documented as disposable `gitgud_manual`; credentials were not printed or reused for production. Production database is not connected or inspected.
- No production migration history, live schema compatibility, pending migration list, or backup was verified. The Skar branch adds 12 migrations dated 2026-12-05/06. They must be reviewed against the actual production migration table and a verified restorable backup before approval.
- No production deployment, migration, health check, data access, or Android signing operation has occurred.

## APK status

Built APK: `/tmp/GitGud-3.0.0.apk` (local artifact, not installed or published). It uses package `com.gitgud.app`, version code `8` (above published 1.2.4 code `7`), version `3.0.0`, and `https://gitgud-hq.vercel.app`. The SHA-256 is `4e7da36ed7414c04cfb069a385d234e4c06e5f1c366cd81fe3ba0b7890450ed5`. Its signer SHA-256 `af50cc07fa74abbc8c06e01c01d0e3c9dead6c00d7d005503f3a5c7a5ce8d5da` matches the exact published 1.2.4 APK signer. The published APK asset itself was downloaded and locally verified against the GitHub release digest. This proves compatibility with that published APK, not necessarily with an older/different build installed on the user's phone.

The APK was produced as the production package using the existing Android debug signing key because the published production APK is also signed by that key. No signing key was generated or replaced. It is installable as a same-signer update to the published 1.2.4 artifact. Install command (not run): `adb install -r /tmp/GitGud-3.0.0.apk`. Verify the phone's installed app signer/package first; never uninstall it to work around an incompatibility.

When production values and the authorized signing route are available, build from `release/gitgud-3.0.0` with `GITGUD_API_ORIGIN` set to the confirmed production HTTPS origin and set version name/code to `3.0.0`/a verified higher code. Use the existing production signing mechanism; never generate a replacement key. Verify application ID, version, packaged origin, absence of credentials, certificate compatibility, and SHA-256 before delivery.

## Go/no-go gate — currently NO-GO

| Gate | Evidence | State |
|---|---|---|
| Source consolidation | Local fast-forward worktree, `main` ancestor, no merge conflicts | Prepared, not pushed |
| Production target | Vercel documented; CI uses `https://gitgud-hq.vercel.app`; no connected Vercel control plane/deploy workflow | Partially identified; live status blocked |
| Production DB | No authorized connection or migration history inspection | Blocked |
| Backup/recovery | No production backup or restore verification | Blocked |
| Migration compatibility | 12 additive Skar migrations exist; live status unknown | Blocked |
| Android package/version/signer | APK manifest, package, version and certificate checked; signer matches published 1.2.4 APK | Verified for that published baseline; phone's installed signer not inspected |
| Stable production API origin | APK embeds the Vercel origin used by CI; live deployment not independently checked | Packaged; runtime health unverified |
| Regression baseline | Skar checkpoint: 304 tests passed; lint 0 errors/1 warning; TypeScript passed | Verified at source checkpoint |

**Do not approve migration/deployment yet.** To prepare one meaningful go/no-go approval, provide access to the existing deployment control plane and production database backup/migration status, and identify the authorized production signing source (keystore or managed store; do not send key material in chat). Then inspect/verify these values without exposing secrets and present the final backup, migration, target, and rollback summary for one approval. Approval alone cannot substitute for a verified backup or signing compatibility.

## Preserved data and rollback

No production rows were touched. The release plan is to use additive migrations only after compatibility review and restorable backup verification. Rollback should redeploy the previous backend commit and restore the verified database backup only if forward-compatible rollback is unsafe; coordinate app/backend compatibility and preserve queued offline operations. Never reset, truncate, reseed, replace the database, or uninstall the installed production app.

## Acceptance and limitations

After authorized deployment, perform only non-destructive health/session checks and verify existing accounts still resolve; then install the APK as an in-place update only after confirming the device has the published-compatible signer/package. Physical speech/device behavior and live-model quality remain unverified/deferred. Web regression evidence (304/304), lint and typecheck are from the unchanged Skar source checkpoint; the release-only Android version/config change was built successfully with `npm run mobile:build` and `./gradlew assembleDebug`. No production migration/deployment or post-deploy health check has run.
