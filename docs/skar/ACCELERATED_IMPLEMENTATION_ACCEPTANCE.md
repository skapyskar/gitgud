# Skar 2.0 accelerated implementation acceptance checklist

This checklist consolidates the remaining manual and integration evidence after the accelerated implementation work. It does not imply that an unchecked item failed; it marks what still needs the indicated environment or actual user flow.

## Evidence already available

- [x] Full software suite: `npm test` — 270 passed, 0 failed.
- [x] TypeScript: `npx tsc --noEmit` — passed.
- [x] ESLint: `npm run lint` — 0 errors, 1 existing warning at `tests/workflow-plan.integration.mjs:211`.
- [x] Focused capability/schema tests: music seek/shuffle/repeat 41/41; habit occurrence skip/restore 24/24; reminder policy/capability 34/34.
- [x] Machine-readable capability inventory parses and its existing registry-consistency test passes.
- [x] Existing browser acceptance evidence for synthetic-provider Focus/music plans is documented in `BROWSER_CAPABILITY_ACCEPTANCE.md`; it is not physical Android evidence or live-model intelligence evidence.

## Manual offline and conversational checks

- [ ] Offline, create two named tasks in one request with a shared destination; combine task/habit creation with exact-title rename or priority correction. Verify supported clauses queue together and ambiguous, negated, unsupported or conflicting requests queue nothing. Confirm read-only “not synced” remains supported.
- [ ] Disconnect the network. Ask several paraphrases of “what is in my backlog?” and “what should I do next?” Confirm the answer labels cached state and does not mutate anything.
- [ ] Ask about a task by an incomplete or approximate title. Confirm Skar offers versioned candidates and waits for an explicit selection when more than one matches.
- [ ] Start with two similarly named tasks. Use “that one,” correct the selected task, then issue an unrelated query. Confirm the correction updates the reference and the unrelated query clears it.
- [ ] Say “don’t create …” or negate a task action. Confirm no task is created; verify persisted state in the task list after reconnecting.
- [ ] Create a recurring habit using alternate weekday wording. Confirm canonical weekdays, title, and recurrence are correct and no regular DAILY task is also created.
- [ ] Skip one dated habit occurrence and restore it. Confirm only that date changes and the recurring template remains unchanged.
- [ ] Force a sync conflict or rejection if safe test data is available. Ask what is pending; confirm Skar reports the queued/conflicted state without claiming it retried or resolved it.

## Database-backed application capabilities

- [ ] In an isolated account/database, request Fam analytics for an exact membership; try an ambiguous or non-member Fam and confirm clarification/denial without leaking IDs or another account’s data.
- [ ] Create a future reminder with a timezone offset. Verify the account-scoped reminder row and idempotent retry. Confirm the response says it is saved/pending device reconciliation, not delivered.
- [ ] List reminders and their recorded schedule state. Compare the server receipt with the device’s actual pending notification list; do not treat one as proof of the other.
- [ ] Cancel a reminder through the owning-device control. Confirm local cancellation and server state separately; if another device still has a schedule, ensure the response says so.
- [ ] Verify analytics and reward summaries against actual account totals. Confirm no reward-spending action is offered.

## Voice and device behavior

- [ ] In foreground Android, test a short command, a longer sentence, hesitation, and a correction. Confirm the recognized transcript appears once and is not submitted twice.
- [ ] Test wake phrase plus command in one breath, then wake phrase alone. Confirm a bounded handoff and no lost command words. Record failures and latency; do not assume the wake service survived Android background policy.
- [ ] Use a two-turn follow-up (for example: “How many open tasks do I have today?” then “What are their titles?”). Confirm entity context is preserved and the result reflects current tasks.
- [ ] Ask Skar to update a task. Confirm the preview names the right task and change; approve once, then retry the same approval. Confirm one mutation and a receipt-backed summary. Try a correction and ensure it invalidates the old preview.
- [ ] Test low-confidence/unknown-confidence spoken approval. Confirm it fails closed and the visible approval control remains available.
- [ ] Test Focus start, pause, resume, stop and remaining time; test music pause/resume/status and supported volume controls. Compare Skar’s wording with actual timer/player state and receipts.
- [ ] Tap to interrupt TTS, then separately cancel a pending request. Confirm speech stops and pending execution is cancelled only when the workflow reports it; already committed effects must not be described as undone.
- [ ] Acoustic barge-in is not implemented. Do not count speech over active TTS as supported acceptance.
- [ ] Acoustic barge-in requires a single-owner PCM/AEC/VAD capture design and physical echo/self-trigger testing; do not report this capability as passed in software-only checks.
- [ ] Test speaker and headset routes, screen lock, backgrounding, permission denial/revocation, calls and audio-focus interruption. Record Android version, route, permission state and sanitized logs. Locked/background wake is explicitly limited by platform role and service policy.

## Proactive and provider checks

- [ ] Enable per-task alerts on an isolated profile; exercise lead-time choices, timed/date-only deadlines across device-local midnight, quiet hours, completion/deletion/rescheduling reconciliation, dismissal followed by reconciliation, permission denial/grant, app resume and account switch. Compare local schedule/cancellation state with task state; OS display is a separate observation.
- [ ] Enable contextual suggestions; exercise Focus completion, overdue work, a commitment within 30 minutes, a feasible availability gap and no-suggestion cases. Confirm daily cap, quiet hours, deduplication, no task/timer changes and no provider polling.
- [ ] Preview a daily/weekly plan with deadlines, estimates, priorities, one-off/recurring commitments, breaks, saved availability and an explicit time-of-day preference. Confirm hard conflicts are never scheduled, soft preferences may yield, unscheduled reasons are clear and applying remains a separate approval.
- [ ] Enable a DAY_START rule and explicitly insert the optional `{TODAY_BRIEFING}` token. Verify the rendered summary uses the active account’s cached tasks, local date, and no model call; compare with server state after sync.
- [ ] Verify quiet hours, expiry, daily cap and duplicate-event behavior. Confirm rule receipts say “scheduled” rather than claiming Android displayed/delivered the notification.
- [ ] Test rule reconciliation after account switch and timezone change. Confirm stale schedules are cancelled/replaced only when the app syncs and the device timezone matches the configured rule.
- [ ] With the authorized provider available, use synthetic or disposable data to test a compound request and inspect the proposed steps before approval. Stop on quota errors; never infer execution success from a tool proposal.
- [ ] With the provider unavailable, query backlog, agenda, sync status and cached progress. Confirm deterministic reads remain available and compound mutations clarify or disclose limits instead of partially executing.
- [ ] Ask “what exactly did you change?” after a committed action, a failed action and a pending action. Confirm each summary is based on current receipts/state and distinguishes committed, pending, failed and unknown.

## Evidence to attach when reporting results

- [ ] Export the relevant chat as Markdown, including exact utterances and assistant replies.
- [ ] Note app build/package, backend environment (isolated only), account timezone, online/offline state, Android version, permission state and audio route.
- [ ] Attach sanitized workflow/approval/device receipts and before/after persisted state for mutations. Redact account identifiers, tokens, notification IDs and personal task text where not needed.
- [ ] Label each result as automated unit/integration, browser effect, simulated device callback, live provider, or physical Android. Never merge these evidence types.

## Latest implementation closure — 2026-12-10

- `npm test`: 304 passed, 0 failed.
- `npx tsc --noEmit`: passed.
- `npm run lint`: zero errors; one existing warning remains at `tests/workflow-plan.integration.mjs:211` (`no-unused-expressions`).
- Focused local-language/routing/capability regression suites passed 74/74 after the final conflicting-destination fix. The earlier deadline, contextual suggestion, schedule, Focus-event and inventory checks passed 62/62.
- No native Java/Kotlin source changed, so no APK build or install was needed. Physical Android, OS notification delivery, acoustic barge-in and live-model acceptance remain unverified/deferred.
