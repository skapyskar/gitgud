import test from "node:test";
import assert from "node:assert/strict";
import { createJiti } from "jiti";

const { runRoutineWithDeviceActions } = await createJiti(import.meta.url).import("../src/lib/assistant/routineDeviceClient.ts");

test("a pending Focus action is claimed once and an interrupted action is not repeated", async () => {
  const original = { fetch: globalThis.fetch, window: globalThis.window, localStorage: globalThis.localStorage,
    navigator: Object.getOwnPropertyDescriptor(globalThis, "navigator") };
  const values = new Map();
  const action = { actionId: "a7acb00d-babd-4f14-b529-4eed4f750601", operationId: "routine_abcdefghi_1", ordinal: 1,
    capabilityId: "focus.start", input: { minutes: 25, taskSelection: "none" } };
  let executions = 0;
  let receipt;
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { locks: { request: async (_key, callback) => callback() } } });
  globalThis.localStorage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  globalThis.window = { dispatchEvent(event) { executions++; event.detail.handled = true;
    if (event.type === "gitgud:start-focus") event.detail.state = { state: "running", remainingSeconds: 1500, durationSeconds: 1500, taskId: null, taskTitle: null };
    return true; } };
  globalThis.fetch = async (_url, options) => {
    const body = JSON.parse(options.body);
    if (body.claimAction) return Response.json({ status: "CLAIMED" });
    if (body.deviceReceipt) { receipt = body.deviceReceipt; return Response.json({ status: "COMPLETED" }); }
    return Response.json({ status: "WAITING_DEVICE", pendingAction: action });
  };
  try {
    const body = { confirmed: true, expectedVersion: 1, requestId: "test-request-1" };
    assert.equal((await runRoutineWithDeviceActions("user-1", "routine-1", body)).status, "COMPLETED");
    assert.equal(executions, 1);
    assert.equal(receipt.success, true);
    values.set(`skar:routine-device:user-1:${action.actionId}`, "started");
    await runRoutineWithDeviceActions("user-1", "routine-1", body);
    assert.equal(executions, 1);
    assert.equal(receipt.success, false);
    assert.match(receipt.message, /uncertain/);
    globalThis.fetch = async (_url, options) => JSON.parse(options.body).claimAction
      ? Response.json({ error: "Claimed by another device" }, { status: 409 })
      : Response.json({ status: "WAITING_DEVICE", pendingAction: action });
    await assert.rejects(runRoutineWithDeviceActions("user-1", "routine-1", body), /another device/);
    assert.equal(executions, 1);
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: {} });
    await assert.rejects(runRoutineWithDeviceActions("user-1", "routine-1", body), /cannot safely coordinate/);
    assert.equal(executions, 1);
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { locks: { request: async (_key, callback) => callback() } } });
    const musicAction = { ...action, actionId: "b7acb00d-babd-4f14-b529-4eed4f750601", capabilityId: "audio.music.control", input: { action: "pause" } };
    globalThis.window.dispatchEvent = event => { event.detail.handled = true; event.detail.execute = async () => "The music player did not pause.";
      event.detail.snapshot = async () => ({ playing: true, asset: "track" }); return true; };
    globalThis.fetch = async (_url, options) => {
      const request = JSON.parse(options.body);
      if (request.claimAction) return Response.json({ status: "CLAIMED" });
      if (request.deviceReceipt) { receipt = request.deviceReceipt; return Response.json({ status: "PARTIALLY_COMMITTED" }); }
      return Response.json({ status: "WAITING_DEVICE", pendingAction: musicAction });
    };
    await runRoutineWithDeviceActions("user-1", "routine-1", body);
    assert.equal(receipt.success, false);
    assert.match(receipt.message, /did not pause/);

    const reminderAction = { ...action, actionId: "c8acb00d-babd-4f14-b529-4eed4f750601", capabilityId: "focus.break-reminder", input: {} };
    globalThis.window.dispatchEvent = event => { event.detail.handled = true; event.detail.execute = async () => ({ ok: true, message: "Break cue scheduled for the end of Focus." }); return true; };
    globalThis.fetch = async (_url, options) => {
      const request = JSON.parse(options.body);
      if (request.claimAction) return Response.json({ status: "CLAIMED" });
      if (request.deviceReceipt) { receipt = request.deviceReceipt; return Response.json({ status: "COMPLETED" }); }
      return Response.json({ status: "WAITING_DEVICE", pendingAction: reminderAction });
    };
    await runRoutineWithDeviceActions("user-1", "routine-1", body);
    assert.equal(receipt.success, true);
    assert.equal(receipt.message, "Break cue scheduled for the end of Focus.");
  } finally {
    globalThis.fetch = original.fetch; globalThis.window = original.window; globalThis.localStorage = original.localStorage;
    if (original.navigator) Object.defineProperty(globalThis, "navigator", original.navigator); else delete globalThis.navigator;
  }
});
