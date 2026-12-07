import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !specifier.endsWith(".ts") && context.parentURL) {
      const candidate = fileURLToPath(new URL(`${specifier}.ts`, context.parentURL));
      if (existsSync(candidate)) return nextResolve(`${specifier}.ts`, context);
    }
    return nextResolve(specifier, context);
  },
});

const { calendarDateInput } = await import("../src/lib/dates.ts");
const { localCalendarDateStart } = await import("../src/lib/assistant/taskSearch.ts");

test("client calendar dates stay on the intended local day when queued for sync", () => {
  const originalTimeZone = process.env.TZ;
  process.env.TZ = "Asia/Kolkata";
  try {
    const localMidnight = new Date("2026-12-06T18:30:00.000Z");
    assert.equal(localMidnight.toISOString(), "2026-12-06T18:30:00.000Z");
    assert.equal(calendarDateInput(localMidnight), "2026-12-07");
    const queuedServerDate = new Date(`${calendarDateInput(localMidnight)}T12:00:00`);
    const start = localCalendarDateStart(new Date("2026-12-07T04:00:00.000Z"), "Asia/Kolkata");
    const end = localCalendarDateStart(new Date("2026-12-07T04:00:00.000Z"), "Asia/Kolkata", 1);
    assert.ok(queuedServerDate >= start && queuedServerDate < end,
      "An offline-created Dec 7 item remains inside the assistant's Dec 7 date-only query range.");
    assert.equal(calendarDateInput("2026-12-08"), "2026-12-08");
    assert.equal(calendarDateInput(null), null);
    assert.equal(calendarDateInput(new Date("invalid")), null);
  } finally {
    if (originalTimeZone === undefined) delete process.env.TZ;
    else process.env.TZ = originalTimeZone;
  }
});
