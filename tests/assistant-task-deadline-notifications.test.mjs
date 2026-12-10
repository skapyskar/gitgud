import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith(".") && !specifier.endsWith(".ts") && context.parentURL) {
    const candidate = fileURLToPath(new URL(`${specifier}.ts`, context.parentURL));
    if (existsSync(candidate)) return nextResolve(`${specifier}.ts`, context);
  }
  return nextResolve(specifier, context);
} });

const { buildDeadlineAlerts, DEFAULT_DEADLINE_ALERT_SETTINGS } = await import("../src/lib/assistant/taskDeadlineNotifications.ts");

test("deadline alerts are opt-in and omit completed, skipped, and undated tasks", () => {
  const now = Date.parse("2026-12-10T08:00:00Z");
  const tasks = [
    { id: "open", title: "Submit lab", deadlineTime: "2026-12-10T10:00:00Z" },
    { id: "done", title: "Already done", deadlineTime: "2026-12-10T10:00:00Z", isCompleted: true },
    { id: "skip", title: "Skipped", deadline: "2026-12-10", isSkipped: true },
    { id: "none", title: "No date" },
  ];
  assert.deepEqual(buildDeadlineAlerts({ accountId: "acct", tasks, settings: DEFAULT_DEADLINE_ALERT_SETTINGS, now }), []);
  const alerts = buildDeadlineAlerts({ accountId: "acct", tasks, settings: { ...DEFAULT_DEADLINE_ALERT_SETTINGS, enabled: true }, now });
  assert.deepEqual(alerts.map(item => [item.taskId, item.leadMinutes, item.at.toISOString()]), [
    ["open", 60, "2026-12-10T09:00:00.000Z"], ["open", 15, "2026-12-10T09:45:00.000Z"],
  ]);
});

test("date-only deadlines use the end of the account-local calendar day", () => {
  const alerts = buildDeadlineAlerts({ accountId: "acct", now: Date.parse("2026-12-10T06:00:00Z"),
    tasks: [{ id: "d", title: "Due today", deadline: "2026-12-11" }],
    settings: { ...DEFAULT_DEADLINE_ALERT_SETTINGS, enabled: true, leadMinutes: [60], timeZone: "Asia/Kolkata", quietHoursStart: "00:00", quietHoursEnd: "00:00" } });
  assert.equal(alerts[0].at.toISOString(), "2026-12-11T17:29:00.000Z");
});

test("quiet hours shift a scheduled alert to their end without crossing the deadline", () => {
  const alerts = buildDeadlineAlerts({ accountId: "acct", now: Date.parse("2026-12-09T20:00:00Z"),
    tasks: [{ id: "d", title: "Morning review", deadlineTime: "2026-12-10T02:00:00Z" }],
    settings: { ...DEFAULT_DEADLINE_ALERT_SETTINGS, enabled: true, leadMinutes: [60], timeZone: "Asia/Kolkata" } });
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].at.toISOString(), "2026-12-10T01:30:00.000Z");
});

test("overdue alerts are one per task/deadline identity and account-scoped", () => {
  const input = { now: Date.parse("2026-12-10T12:00:00Z"), tasks: [{ id: "d", title: "Late task", deadlineTime: "2026-12-10T10:00:00Z" }],
    settings: { ...DEFAULT_DEADLINE_ALERT_SETTINGS, enabled: true, leadMinutes: [], overdue: true, overdueAfterMinutes: 60, timeZone: "UTC", quietHoursStart: "00:00", quietHoursEnd: "00:00" } };
  const first = buildDeadlineAlerts({ ...input, accountId: "acct-a" });
  const repeated = buildDeadlineAlerts({ ...input, accountId: "acct-a" });
  const otherAccount = buildDeadlineAlerts({ ...input, accountId: "acct-b" });
  assert.equal(first.length, 1);
  assert.equal(first[0].kind, "overdue");
  assert.equal(first[0].at.toISOString(), "2026-12-10T12:01:00.000Z");
  assert.equal(first[0].id, repeated[0].id);
  assert.notEqual(first[0].id, otherAccount[0].id);
});
