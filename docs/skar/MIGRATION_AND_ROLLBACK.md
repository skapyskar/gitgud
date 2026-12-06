# Skar migration and rollback

## Migrations in this implementation slice

Migration `20261205000000_assistant_settings` adds `AssistantSettings`, a one-to-one account row with `onlineEnabled` defaulting to false and cascading deletion with its user. It does not read or modify task, reward, conversation, provider-key, or account content. Existing OpenRouter connections remain saved but do not grant consent.

Migration `20261206000000_assistant_memory` adds account-scoped `AssistantMemory` preferences with a cascading user foreign key and scope index. No prior chat history is imported. The feature is opt-in and rows are only added through explicit user action.

Migration `20261206010000_reminders` adds account-scoped reminder rows, optional task links, and per-device delivery receipts. It does not schedule notifications during migration and does not backfill reminders from ordinary tasks. Account deletion cascades reminder deletion; task deletion clears the optional task link; reminder deletion cascades delivery rows.

Migration `20261206020000_reminder_notification_ids` adds a PostgreSQL integer array for all notification IDs associated with one per-device receipt, backfilling existing rows from their original single notification ID. It does not schedule or cancel device notifications.

Migration `20261206060000_reminder_interactions` adds the latest account/device reminder action (`opened`, `dismissed`, or `snoozed`), its timestamp, and optional snooze expiry to each delivery receipt. Existing receipts remain valid with null action fields. It neither confirms historical notification delivery nor schedules/cancels device notifications. Client-side queued receipts are stored in account-keyed local storage and are not migrated or uploaded automatically when accounts change.

Migration `20261206030000_assistant_routines` adds account-scoped routine definitions, immutable version snapshots, and run records. Routine deletion is a soft delete so run history remains; deleted names are reusable through a partial unique index over active routines. User deletion cascades routines and runs. The migration does not create routines or run actions for existing users.

Migration `20261206040000_assistant_sessions` adds the opt-in `AssistantSettings.sessionSyncEnabled` flag (default false) and account-scoped `AssistantSession` rows containing bounded chat transcripts and limited recovery metadata. Existing device-local sessions are not uploaded by the migration; a signed-in user must enable sync in assistant settings. Turning sync off deletes server copies while retaining the local copy on that device. User deletion cascades synced sessions.

Migration `20261206050000_assistant_weekly_availability` adds nullable JSONB `AssistantSettings.availabilityProfile`. Null preserves the prior transient-window behavior; the new editor saves the user's timezone, weekly windows and dated overrides. Rolling back removes only this availability field and leaves tasks and schedules untouched. The migration was applied to the disposable local `gitgud_test` database; production migration status was not queried or changed.

Migration `20261205010000_assistant_workflows` adds account-scoped assistant turn, event, and ordered tool-step tables and links existing assistant action logs to their workflow when created. Workflow steps store capability IDs, argument fingerprints, state, and receipt references; they do not duplicate prompt text or tool arguments. Existing action history is retained and is not backfilled into workflow records.

The settings migration also adds assistant operation identifiers/fingerprints and indexes to existing action logs. It does not rewrite existing action history.

## Deployment requirements

Apply the additive Prisma migrations using the normal deployment migration process before exposing settings, workflow, memory, reminder, routine, session-sync, or assistant receipt paths. Until then, affected endpoints fail closed when they cannot read their required tables. Generate Prisma Client from the repository schema as part of the standard build. All 23 migrations were applied to a fresh disposable local PostgreSQL database; no live database was accessed.

## Rollback

To roll back application code, redeploy the previous application build. The new tables and columns are additive and can remain unused. Do not drop them while a newer application build is running. If a database rollback is explicitly required, first verify no newer version depends on them, preserve any user-created preference/reminder records according to operational policy, and use a reviewed migration; this change did not run a production migration.

## Local validation commands

```sh
DATABASE_URL='postgresql://postgres:postgres@127.0.0.1:5432/gitgud?sslmode=disable' \
DIRECT_URL='postgresql://postgres:postgres@127.0.0.1:5432/gitgud?sslmode=disable' \
npx prisma validate
```

The placeholder URL is syntactic configuration for validation/build only. It is not a real credential and must not be used to connect to production.
