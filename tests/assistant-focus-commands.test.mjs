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

const { boundedFocusAdjustment, parseFocusCommand, dispatchFocusCommand, dispatchFocusCompleted } = await import("../src/lib/assistant/focusCommands.ts");

test("Focus completion emits one event carrying the linked task to device-side assistance", () => {
  const original = globalThis.window;
  try {
    let observed;
    globalThis.window = { dispatchEvent(event) { observed = event; return true; } };
    assert.equal(dispatchFocusCompleted("task-7"), true);
    assert.equal(observed.type, "gitgud:focus-session-completed");
    assert.deepEqual(observed.detail, { taskId: "task-7" });
    assert.equal(dispatchFocusCompleted(), true);
    assert.deepEqual(observed.detail, { taskId: null });
  } finally {
    if (original === undefined) delete globalThis.window; else globalThis.window = original;
  }
});

test("Focus duration adjustments apply one bounded delta to elapsed timer and session duration", () => {
  assert.deepEqual(boundedFocusAdjustment(1200, 1500, 600), { appliedSeconds: 600, remainingSeconds: 1800, durationSeconds: 2100 });
  assert.deepEqual(boundedFocusAdjustment(10_600, 10_700, 600), { appliedSeconds: 100, remainingSeconds: 10_700, durationSeconds: 10_800 });
  assert.equal(boundedFocusAdjustment(50, 80, -600), null, "An adjustment cannot reverse direction at the minimum-duration boundary.");
  assert.equal(boundedFocusAdjustment(1200, 1500, 0), null);
});

test("focus voice commands handle natural starts, controls, remaining-time queries and bounds", () => {
  assert.deepEqual(parseFocusCommand("start 50-minute focus session"), { kind: "start", minutes: 50 });
  assert.deepEqual(parseFocusCommand("start focus session for 25 minutes"), { kind: "start", minutes: 25 });
  assert.deepEqual(parseFocusCommand("let's focus for 35 minutes"), { kind: "start", minutes: 35 });
  assert.deepEqual(parseFocusCommand("please start a 20-minute focus timer"), { kind: "start", minutes: 20 });
  assert.deepEqual(parseFocusCommand("start 25-minute focus on DBMS"), { kind: "start", minutes: 25, taskQuery: "dbms" });
  assert.deepEqual(parseFocusCommand("start focus for 40 minutes on Data Structures"), { kind: "start", minutes: 40, taskQuery: "data structures" });
  assert.deepEqual(parseFocusCommand("focus on Operating Systems for 30 minutes"), { kind: "start", minutes: 30, taskQuery: "operating systems" });
  assert.deepEqual(parseFocusCommand("start a 25-minute focus on DBMS"), { kind: "start", minutes: 25, taskQuery: "dbms" });
  assert.deepEqual(parseFocusCommand("pause the timer"), { kind: "pause" });
  assert.deepEqual(parseFocusCommand("pause my focus"), { kind: "pause" });
  assert.deepEqual(parseFocusCommand("continue focus"), { kind: "resume" });
  assert.deepEqual(parseFocusCommand("stop the focus session"), { kind: "stop" });
  assert.deepEqual(parseFocusCommand("how much time is left on my focus session?"), { kind: "status" });
  assert.deepEqual(parseFocusCommand("time remaining in focus timer"), { kind: "status" });
  assert.deepEqual(parseFocusCommand("extend focus by 10 minutes"), { kind: "adjust", seconds: 600 });
  assert.deepEqual(parseFocusCommand("add 5 minutes to my focus session"), { kind: "adjust", seconds: 300 });
  assert.deepEqual(parseFocusCommand("shorten my focus timer by 3 minutes"), { kind: "adjust", seconds: -180 });
  assert.deepEqual(parseFocusCommand("remove 2 minutes from focus"), { kind: "adjust", seconds: -120 });
  assert.equal(parseFocusCommand("start 181-minute focus"), null);
  assert.equal(parseFocusCommand("extend focus by 181 minutes"), null);
  assert.equal(parseFocusCommand("start work now"), null);
});

test("shared Focus dispatch reports handler state and rejects missing or unchanged handlers", () => {
  const original = globalThis.window;
  try {
    globalThis.window = { dispatchEvent(event) {
      if (event.type === "gitgud:start-focus") {
        event.detail.handled = true;
        event.detail.state = { state: "running", remainingSeconds: 1500, durationSeconds: 1500, taskId: "task-1", taskTitle: "Study" };
      }
      return true;
    } };
    const started = dispatchFocusCommand({ kind: "start", minutes: 25 }, { id: "task-1", title: "Study" });
    assert.equal(started.success, true);
    assert.equal(started.state.taskId, "task-1");
    assert.match(started.message, /Study/);
    globalThis.window = { dispatchEvent(event) {
      event.detail.handled = true;
      event.detail.state = { state: "running", remainingSeconds: 100, durationSeconds: 1500, taskId: null, taskTitle: null };
      return true;
    } };
    assert.equal(dispatchFocusCommand({ kind: "pause" }).success, false);
    globalThis.window = { dispatchEvent() { return true; } };
    assert.equal(dispatchFocusCommand({ kind: "status" }).success, false);
  } finally {
    if (original === undefined) delete globalThis.window; else globalThis.window = original;
  }
});
