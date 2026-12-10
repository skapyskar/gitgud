# GitGud 3.0.0 production release status

## Prepared source

- Production source branch observed: GitHub default `main` (`3d3e6dc08c7740a47bb96548ff124cb5fcd545c7`). `dev/skar-2.0-checkpoints` is a direct descendant; its merge-base with `main` is exactly that commit. GitHub metadata confirms public repository `skapyskar/gitgud`, default branch `main`.
- Prepared local release worktree branch: `release/gitgud-3.0.0`; source consolidation was a conflict-free fast-forward from `main`. Release package settings are checkpointed at `de9b3c9` (version `3.0.0`, code `8`, test-only physical debug suffix removed). This branch is local and has not been pushed.
- Production Android application ID in `main`: `com.gitgud.app`, version `1.2.4`, version code `7`. This is the repository baseline only; Play/release history was not available, so a higher production version code is unverified. Skar test APKs use other IDs/configuration and are not a production release.
- The latest test APK signing certificate is Android debug signing. It is not evidence of compatibility with the user's production signing key.
- GitHub's latest production-named release is `GitGud Android 1.2.4` at tag `android-preview-3d3e6dc`, targeting the `main` base commit; its published asset metadata gives SHA-256 `cc2bf1daa144b357a367c437e74b3502100c0fbd0857fc8243806d72d85cbf5b`. Its release notes warn that 1.2.3 used a different signing certificate and required uninstall before 1.2.4, while 1.2.2 could update in place. This is a strong reason to verify the intended installed baseline, not assume signer continuity. Attempted read-only local inspection of the public APK asset was incomplete/malformed, so no manifest or signer claim is made from that download.

## Production state: read-only discovery; no changes

- Vercel CLI authenticated as the project owner. Project `gitgud` is linked to `skapyskar/gitgud`, uses Next.js and production branch `main`. The latest READY production deployment is `https://gitgud-hq.vercel.app`, sourced from `main` commit `3d3e6dc08c7740a47bb96548ff124cb5fcd545c7`. The Skar release branch is not deployed.
- `GET https://gitgud-hq.vercel.app/api/auth/providers` returned HTTP 200 and listed GitHub, Google and credentials providers. Vercel production environment has the expected auth and database variable names. No auth secrets were displayed.
- `GET https://gitgud-hq.vercel.app/api/mobile/health` returned HTTP 200 with `{"status":"ready"}`. This verifies DB connectivity and the baseline schema checks implemented by that endpoint only; it does not validate the 12 Skar migrations.
- Route inventory comparison against deployed commit `3d3e6dc` confirms the release adds assistant workflow, memory, reminder, routine, rule, session, availability, receipt and device routes absent from deployed source. The current backend therefore is not compatible with the prepared APK's full Skar functionality. Basic auth and mobile-health endpoints are responding.
- The Vercel CLI refuses to inject hidden `DATABASE_URL` and `DIRECT_URL` values into local commands (“Secret values cannot be pulled”). This was checked without a repository `.env.local`; no local test value was mistaken for production. Consequently the database origin/name/provider instance and production `_prisma_migrations` history remain unidentified. No production DB connection has been made.
- Static review of the 12 new Skar migrations found additive table/type/column/index/foreign-key operations and no destructive table drops, truncation, row deletion or data-rewrite statements. This is not evidence of live schema compatibility or successful migration application.
- No production backup or isolated restore has been performed because a verified production database connection is unavailable. No production deployment, migration, mutation or data access has occurred.

## APK status

Built APK: `/tmp/GitGud-3.0.0.apk` (local artifact, not installed or published). It uses package `com.gitgud.app`, version code `8` (above published 1.2.4 code `7`), version `3.0.0`, and `https://gitgud-hq.vercel.app`. The SHA-256 is `4e7da36ed7414c04cfb069a385d234e4c06e5f1c366cd81fe3ba0b7890450ed5`. Its signer SHA-256 `af50cc07fa74abbc8c06e01c01d0e3c9dead6c00d7d005503f3a5c7a5ce8d5da` matches the exact published 1.2.4 APK signer. The published APK asset itself was downloaded and locally verified against the GitHub release digest. This proves compatibility with that published APK, not necessarily with an older/different build installed on the user's phone.

The APK was produced as the production package using the existing Android debug signing key because the published production APK is also signed by that key. No signing key was generated or replaced. It is installable as a same-signer update to the published 1.2.4 artifact. Install command (not run): `adb install -r /tmp/GitGud-3.0.0.apk`. Verify the phone's installed app signer/package first; never uninstall it to work around an incompatibility.

When production values and the authorized signing route are available, build from `release/gitgud-3.0.0` with `GITGUD_API_ORIGIN` set to the confirmed production HTTPS origin and set version name/code to `3.0.0`/a verified higher code. Use the existing production signing mechanism; never generate a replacement key. Verify application ID, version, packaged origin, absence of credentials, certificate compatibility, and SHA-256 before delivery.

## Go/no-go gate — currently NO-GO

| Gate | Evidence | State |
|---|---|---|
| Source consolidation | Local fast-forward worktree, `main` ancestor, no merge conflicts | Prepared, not pushed |
| Production target | Vercel project, linked repository, production branch, current READY origin and commit inspected read-only | Verified; release branch not deployed |
| Production DB | Vercel hides DB secret values from CLI; no connection or migration-history inspection | Blocked: private DB access required |
| Backup/recovery | No production backup or restore verification | Blocked |
| Migration compatibility | Static review of 12 migrations only; live migration table/catalog unavailable | Partially reviewed; not approved |
| Android package/version/signer | APK manifest, package, version and certificate checked; signer matches published 1.2.4 APK | Verified for that published baseline; phone's installed signer not inspected |
| Stable production API origin | APK embeds the confirmed Vercel origin; deployed mobile health and auth providers return 200 | Origin/live base health verified; Skar API compatibility fails until backend release |
| Regression baseline | Skar checkpoint: 304 tests passed; lint 0 errors/1 warning; TypeScript passed | Verified at source checkpoint |

**NO-GO: do not migrate or deploy yet.** Deployment identity and current target are confirmed, but live DB identity/history and a restorable backup are not. I need a private read-only PostgreSQL connection URL (preferably the existing direct/migration URL with read-only privileges for inspection; a separate authorized backup-capable URL is needed for `pg_dump`) so I can inspect migration history and create/restore-test a protected backup. Do not paste it into chat. Once database verification is complete, I will present the requested single go/no-go summary before any migration or deployment.

## Preserved data and rollback

No production rows were touched. The release plan is to use additive migrations only after compatibility review and restorable backup verification. Rollback should redeploy the previous backend commit and restore the verified database backup only if forward-compatible rollback is unsafe; coordinate app/backend compatibility and preserve queued offline operations. Never reset, truncate, reseed, replace the database, or uninstall the installed production app.

## Acceptance and limitations

After authorized deployment, perform only non-destructive health/session checks and verify existing accounts still resolve; then install the APK as an in-place update only after confirming the device has the published-compatible signer/package. Physical speech/device behavior and live-model quality remain unverified/deferred. Web regression evidence (304/304), lint and typecheck are from the unchanged Skar source checkpoint; the release-only Android version/config change was built successfully with `npm run mobile:build` and `./gradlew assembleDebug`. No production migration/deployment or post-deploy health check has run.
