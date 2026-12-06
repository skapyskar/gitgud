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

const { evaluateAssistantRule, validateAssistantRule } = await import("../src/lib/assistant/rulePolicy.ts");
const { parseAssistantRuleCommand } = await import("../src/lib/assistant/ruleCommands.ts");
const base = { name: "Morning briefing", triggerType: "DAY_START", notificationTitle: "Good morning", notificationBody: "Review your tasks",
  timeZone: "Asia/Kolkata", triggerTime: "08:00", weekdays: [1, 2, 3, 4, 5], quietHoursStart: "22:00", quietHoursEnd: "07:00", maxPerDay: 1, expiresAt: null };

test("rule validation accepts a bounded weekday briefing and focus event notifications", () => {
  assert.equal(validateAssistantRule(base).valid, true);
  const focus = validateAssistantRule({ ...base, name: "Focus wrap-up", triggerType: "FOCUS_ENDED", triggerTime: null, weekdays: [] });
  assert.equal(focus.valid, true);
  assert.equal(focus.definition.triggerTime, null);
  const focusStart = validateAssistantRule({ ...base, name: "Focus start", triggerType: "FOCUS_STARTED", triggerTime: null, weekdays: [] });
  assert.equal(focusStart.valid, true);
  assert.equal(validateAssistantRule({ ...base, name: "Evening review", triggerType: "DAY_END", triggerTime: "20:00", weekdays: [0, 1, 2, 3, 4, 5, 6] }).valid, true);
  assert.equal(validateAssistantRule({ ...base, name: "Weekly review", triggerType: "WEEK_REVIEW", triggerTime: "18:00", weekdays: [0] }).valid, true);
});

test("rule validation rejects unknown fields, malformed schedules, timezone, weekdays and expiry", () => {
  assert.match(validateAssistantRule({ ...base, execute: "delete all" }).error, /unsupported/);
  assert.match(validateAssistantRule({ ...base, triggerTime: "25:91" }).error, /valid local time/);
  assert.match(validateAssistantRule({ ...base, timeZone: "Mars/Olympus" }).error, /IANA/);
  assert.match(validateAssistantRule({ ...base, weekdays: [1, 1] }).error, /unique weekdays/);
  assert.match(validateAssistantRule({ ...base, quietHoursStart: "22:00", quietHoursEnd: "22:00" }).error, /Quiet hours/);
  assert.match(validateAssistantRule({ ...base, maxPerDay: 6 }).error, /frequency cap/);
  assert.match(validateAssistantRule({ ...base, expiresAt: "2026-01-01T00:00:00Z" }, Date.parse("2026-12-01T00:00:00Z")).error, /Expiry/);
});

const rule = { enabled: true, triggerType: "DAY_START", triggerTime: "08:00", weekdays: "0,1,2,3,4,5,6",
  quietHoursStart: "22:00", quietHoursEnd: "07:00", timeZone: "Asia/Kolkata", maxPerDay: 1, expiresAt: null };

test("event policy honors matching triggers, day/time window, quiet hours, daily cap, and expiry", () => {
  assert.equal(evaluateAssistantRule(rule, { triggerType: "DAY_START", occurredAt: "2026-12-06T03:30:00Z" }, { priorCountToday: 0 }).state, "READY");
  assert.equal(evaluateAssistantRule({ ...rule, triggerType: "DAY_END", triggerTime: "20:00", weekdays: "0,1,2,3,4,5,6" }, { triggerType: "DAY_END", occurredAt: "2026-12-06T14:30:00Z" }, { priorCountToday: 0 }).state, "READY");
  assert.equal(evaluateAssistantRule({ ...rule, triggerType: "WEEK_REVIEW", triggerTime: "18:00", weekdays: "0" }, { triggerType: "WEEK_REVIEW", occurredAt: "2026-12-06T12:30:00Z" }, { priorCountToday: 0 }).state, "READY");
  assert.match(evaluateAssistantRule(rule, { triggerType: "FOCUS_ENDED", occurredAt: "2026-12-06T03:30:00Z" }, { priorCountToday: 0 }).outcome, /does not match/);
  assert.match(evaluateAssistantRule({ ...rule, triggerTime: "06:30", quietHoursStart: "06:00", quietHoursEnd: "07:00" }, { triggerType: "DAY_START", occurredAt: "2026-12-06T01:00:00Z" }, { priorCountToday: 0 }).outcome, /quiet hours/i);
  assert.match(evaluateAssistantRule(rule, { triggerType: "DAY_START", occurredAt: "2026-12-06T06:30:00Z" }, { priorCountToday: 0 }).outcome, /two-hour/);
  assert.match(evaluateAssistantRule(rule, { triggerType: "DAY_START", occurredAt: "2026-12-06T03:30:00Z" }, { priorCountToday: 1 }).outcome, /frequency cap/);
  assert.equal(evaluateAssistantRule({ ...rule, expiresAt: "2026-12-01T00:00:00Z" }, { triggerType: "DAY_START", occurredAt: "2026-12-06T03:30:00Z" }, { priorCountToday: 0 }).state, "EXPIRED");
});

test("quiet hours correctly wrap across midnight", () => {
  const overnight = { ...rule, triggerTime: "06:30", quietHoursStart: "23:00", quietHoursEnd: "07:00" };
  assert.match(evaluateAssistantRule(overnight, { triggerType: "DAY_START", occurredAt: "2026-12-06T01:00:00Z" }, { priorCountToday: 0 }).outcome, /quiet hours/i);
});

test("voice/chat rule commands parse bounded list, exact disable and creation intents", () => {
  assert.deepEqual(parseAssistantRuleCommand("What automations are enabled?"), { kind: "list" });
  assert.deepEqual(parseAssistantRuleCommand('Stop reminding me about “Weekday morning briefing”.'), { kind: "disable", name: "Weekday morning briefing" });
  assert.deepEqual(parseAssistantRuleCommand("set up a morning briefing at 8:30 am every weekday"), {
    kind: "create", triggerType: "DAY_START", triggerTime: "08:30", weekdays: [1, 2, 3, 4, 5], name: "Weekday morning briefing",
  });
  assert.deepEqual(parseAssistantRuleCommand("create a focus-end reminder"), {
    kind: "create", triggerType: "FOCUS_ENDED", triggerTime: null, weekdays: [], name: "Focus-end reminder",
  });
  assert.deepEqual(parseAssistantRuleCommand("create a focus-start reminder"), {
    kind: "create", triggerType: "FOCUS_STARTED", triggerTime: null, weekdays: [], name: "Focus-start reminder",
  });
  assert.deepEqual(parseAssistantRuleCommand("set up an evening review at 8 pm"), {
    kind: "create", triggerType: "DAY_END", triggerTime: "20:00", weekdays: [0, 1, 2, 3, 4, 5, 6], name: "Evening review",
  });
  assert.deepEqual(parseAssistantRuleCommand("create a weekly review"), {
    kind: "create", triggerType: "WEEK_REVIEW", triggerTime: "18:00", weekdays: [0], name: "Weekly progress review",
  });
  assert.equal(parseAssistantRuleCommand("create a morning briefing at 25:00"), null);
  assert.equal(parseAssistantRuleCommand("tell me a story about morning briefings"), null);
});
