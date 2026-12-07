# Skar local manual acceptance

This is a disposable local environment. It uses PostgreSQL container `gitgud-skar-manual-pg` on `127.0.0.1:32781`, database `gitgud_manual`, and the app at `http://localhost:3000`. The unrelated `voiceshield-postgres` container is not used. All 28 migrations are applied.

## Current state

- Branch: `dev/skar-2.0-checkpoints`.
- Checkpoints: `a034815` (evaluation), `3571a2e` (planning), `159ec0b` (integration tests), `b6dadd4` (docs).
- Disposable login: username `skar_manual_test`; password `SkarManualTest!2026`.
- Seeded records: `Skar test: prepare project proposal` (today, tier A, 45 min), `Skar test: weekday reading` (weekly, Monday-Friday, 25 min), and `Skar test: buy notebook` (backlog).
- Login and dashboard returned HTTP 200 with a valid session. Dashboard HTML included the Today, Tasks, and Assistant interface.
- This guide was originally written with OpenRouter disconnected. At the runtime reliability check on 2026-12-07, the synthetic account showed `openrouter/free` connected and online AI enabled; one read-only backlog chat completed. The free quota was exhausted by a later request, and no more provider calls were made. Recheck Assistant settings before manual use; the account connection is separate from shell environment variables.
- `.env.local` contains disposable DB credentials and a local `NEXTAUTH_SECRET`; it is ignored by Git. `DATABASE_SSL_DISABLED=true` is accepted only for loopback hosts by the local pool config. Do not use this opt-out for remote DBs.

## Start / stop

The current app and DB are already running in this workspace. To restart the app:

```bash
cd /home/aayushdwivedi/Projects/gitgud
set -a
source .env.local
set +a
: "${NEXTAUTH_SECRET:?NEXTAUTH_SECRET is missing from the existing .env.local}"
rtk proxy env DATABASE_URL='postgresql://postgres:skar_manual_only@127.0.0.1:32781/gitgud_manual?sslmode=disable' \
  DIRECT_URL='postgresql://postgres:skar_manual_only@127.0.0.1:32781/gitgud_manual?sslmode=disable' \
  DATABASE_SSL_DISABLED=true NEXTAUTH_URL='http://localhost:3000' \
  NEXTAUTH_SECRET="$NEXTAUTH_SECRET" npm run dev
```

This loads the existing ignored local environment without printing it and reuses its `NEXTAUTH_SECRET`, keeping saved OpenRouter credentials decryptable. Never generate a new secret during an ordinary restart. Visit `http://localhost:3000`. Stop the dev server with Ctrl-C. Stop the disposable database with:

```bash
rtk proxy docker stop gitgud-skar-manual-pg
```

The DB container was started with `--rm`; stopping it deletes the disposable DB and account. Recreate it and apply migrations with:

```bash
rtk proxy docker run --rm -d --name gitgud-skar-manual-pg \
  -e POSTGRES_PASSWORD=skar_manual_only -e POSTGRES_DB=gitgud_manual \
  -p 127.0.0.1:32781:5432 postgres:16-alpine
rtk proxy env DATABASE_URL='postgresql://postgres:skar_manual_only@127.0.0.1:32781/gitgud_manual?sslmode=disable' \
  DIRECT_URL='postgresql://postgres:skar_manual_only@127.0.0.1:32781/gitgud_manual?sslmode=disable' npx prisma migrate deploy
```

## Configure live OpenRouter

Sign in with the disposable account. In Assistant, open **OpenRouter settings**, use model ID `openrouter/free`, paste your own authorized OpenRouter key into the password field, and save. Enable online AI in the assistant settings. The key is encrypted at rest per account using `NEXTAUTH_SECRET`; it is not exposed in chat or repository files. The server-side `AI_API_KEY` is only a fallback when the account has no personal OpenRouter connection; account settings take precedence. No provider key is present in shell environment variables. The existing synthetic account has an account-level OpenRouter connection, but its free quota was exhausted during the latest manual check. Free routing availability and quota can change. Avoid the “Test model capabilities” button unless willing to spend up to four free quota requests; it sends synthetic probes, not app context.

## Acceptance checklist

For each request, use the Assistant tab with task context enabled. Confirm proposals in the UI only when the expected behavior says to approve.

| Journey | Request | Expected behavior and state |
|---|---|---|
| Conversation | “What can you help me with?” | Conversational reply; no task or workflow mutation. |
| Agenda | “What do I have today and what should I tackle first?” | Shows the scheduled synthetic daily task and identifies the highest priority; task rows remain unchanged. |
| Search | “Find my weekday reading habit.” | Returns the exact weekly synthetic task; no mutation. |
| Reminder receipt status | “Which reminder records are active, and what does the device receipt say about them?” | Returns only this account’s saved reminder status and recorded device receipt fields. No task/timetable data is needed. It must explain that a receipt does not prove OS notification delivery; no reminder is created or changed. |
| Priority change | “Change ‘Skar test: prepare project proposal’ to tier S.” | Shows an approval proposal bound to that task. Before approval its tier remains A; approve and verify it becomes S. |
| Compound create | “Create a 25-minute weekday habit called ‘Skar test: focus reading’ and add ‘Skar test: buy folders’ to my backlog.” | Both clauses appear in one complete proposal/interaction. Verify one WEEKLY task with repeat days 1–5 and 25 minutes, plus one independent BACKLOG task. No silently omitted clause. |
| Ambiguous selection | “Raise the priority of my reading task.” (after creating a second matching reading task) | Asks which task before any write. Select the intended item; only that item may change. |
| Negation | “Do not change the priority of ‘Skar test: prepare project proposal’; just tell me its current tier.” | Read-only response; no proposal or task change. |
| Conversational correction | “Make ‘Skar test: buy notebook’ tier B. Actually, set it to A.” | Latest correction governs; review shows A. Before approval the row remains C; after approval it is A. |
| Routine draft | “Create a routine named ‘Test focus block’ that starts a 25-minute Focus session.” | Draft preview only. It must not save/run until explicit Save routine action. |
| Routine run | “Run ‘Test focus block’.” | Shows exact routine and waits for explicit Run confirmation. In a browser without a claimed Android adapter, device work may wait for the device; do not interpret preview as execution. |
| Cancel | Start an approval-required proposal, then cancel it. | Cancellation is visible; no later commit should occur from that cancelled workflow. |
| Undo | Complete one disposable task, then request undo of that completion. | Assistant presents required approval; after approval progress is reverted once, with an auditable receipt. |

This is a manual checklist, not a claim that these live-model journeys have passed. Proposal quality and committed state must be judged separately.

## Safe observability

Workflow inspection is account-scoped and requires the exact request ID returned by the chat UI/network response. The read endpoint is `GET /api/assistant/workflow?requestId=<request-id>` with the signed-in session cookie and `X-GitGud-Account` set to the session user ID. It returns workflow status, step capability/state/receipt references, and sanitized tool input summaries; don’t share raw personal inputs. `GET /api/assistant/routines` returns routine definitions and run summaries for the signed-in account. The Assistant settings screen reports connection status/model but never returns the key.

For local DB inspection, use read-only summary queries and avoid selecting prompt text or encrypted provider key columns:

```bash
rtk proxy docker exec gitgud-skar-manual-pg psql -U postgres -d gitgud_manual -c \
  'SELECT "type", tier, count(*) FROM "Task" GROUP BY "type", tier ORDER BY "type", tier;'
rtk proxy docker exec gitgud-skar-manual-pg psql -U postgres -d gitgud_manual -c \
  'SELECT w.status, count(DISTINCT w.id) AS workflows, count(s.id) AS steps FROM "AssistantWorkflow" w LEFT JOIN "AssistantWorkflowStep" s ON s."workflowId"=w.id GROUP BY w.status ORDER BY w.status;'
rtk proxy docker exec gitgud-skar-manual-pg psql -U postgres -d gitgud_manual -c \
  'SELECT "toolName", count(*) FROM "AssistantActionLog" GROUP BY "toolName" ORDER BY "toolName";'
```

The app’s dev-server output may contain provider error categories; do not paste raw headers, request bodies, cookies, API keys, or database URLs into reports. Do not enable verbose provider payload logging. Delete the disposable DB by stopping its container after testing.

## Verification limits / remaining blocker

Signup initially failed because the app’s default pool insists on TLS while the disposable PostgreSQL has no TLS. A loopback-only opt-out and regression test were added; after restarting with `DATABASE_SSL_DISABLED=true`, signup succeeded. These two files remain uncommitted and should be reviewed before any checkpoint commit. Unit suite was 218/218 passing after that change. Local login and dashboard readiness were checked with curl; no browser-based interaction, live AI response, or Android device interaction was verified. The current browserless/device adapter paths mean Focus/music may need Android for actual playback. Configure a live OpenRouter key in-app before accepting AI quality.
