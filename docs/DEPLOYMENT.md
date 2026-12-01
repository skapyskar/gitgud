# Deployment Guide — GitGud

## Database Migration
Run the new migration against your PostgreSQL / Supabase database:
```bash
npx prisma migrate deploy
```
Migration `20261202000000_offline_sync_and_assistant` adds `Task.version`, `SyncMutation`, and `AssistantActionLog` non-destructively.

## Web Deployment (Vercel)
Ensure `.env` / Vercel environment variables include `DATABASE_URL`, `DIRECT_URL`, `NEXTAUTH_SECRET`, `NEXTAUTH_URL`, and optional `AI_PROVIDER`, `AI_MODEL`, `AI_API_KEY`, `NEXT_PUBLIC_OFFLINE_WARNING_MINUTES`.

## Android Release
Configure signing in `android/app/build.gradle` (never commit keystores or passwords) and run `./gradlew bundleRelease`.
