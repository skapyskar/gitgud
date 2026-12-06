import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";
import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";

const url = new URL(process.env.GITGUD_TEST_DATABASE_URL ?? "");
assert.ok(["127.0.0.1", "localhost"].includes(url.hostname) && url.pathname === "/gitgud_test");
const jiti = createJiti(import.meta.url, { alias: {
  "@/lib/api": fileURLToPath(new URL("./fixtures/routine-auth.ts", import.meta.url)),
  "@": fileURLToPath(new URL("../src", import.meta.url)),
} });
const { PrismaClient } = await jiti.import("../prisma/generated/client.ts");
const pool = new Pool({ connectionString: url.href });
const db = new PrismaClient({ adapter: new PrismaPg(pool) });
globalThis.prisma = db;
const user = await db.user.create({ data: { email: `${randomUUID()}@example.invalid` } });
globalThis.routineTestUser = user;
try {
  const { POST } = await jiti.import("../src/app/api/assistant/routines/[routineId]/run/route.ts");
  const routine = await db.assistantRoutine.create({ data: { userId: user.id, name: "Focus check", normalizedName: "focus check", version: 1,
    stepsJson: [{ capabilityId: "focus.start", input: { minutes: 25, taskSelection: "none" } }] } });
  const requestId = randomUUID();
  const body = { confirmed: true, expectedVersion: 1, requestId };
  const invoke = (data, account = user.id) => POST(new Request("http://localhost/api/assistant/routines/test/run", { method: "POST",
    headers: { "Content-Type": "application/json", "X-GitGud-Account": account }, body: JSON.stringify(data) }),
  { params: Promise.resolve({ routineId: routine.id }) });
  assert.equal((await invoke(body, "other-account")).status, 403);
  const first = await invoke(body);
  assert.equal(first.status, 202);
  const pending = await first.json();
  assert.equal(pending.status, "WAITING_DEVICE");
  const tokens = [randomUUID(), randomUUID()];
  const attempts = await Promise.all(tokens.map(token => invoke({ ...body, claimAction: { actionId: pending.pendingAction.actionId, token } })));
  assert.deepEqual(attempts.map(response => response.status).sort(), [200, 409]);
  const winner = tokens[attempts.findIndex(response => response.status === 200)];
  const receipt = { actionId: pending.pendingAction.actionId, ordinal: 1, success: true, message: "Focus session started." };
  assert.equal((await invoke({ ...body, claimToken: randomUUID(), deviceReceipt: receipt })).status, 409);
  const completed = await invoke({ ...body, claimToken: winner, deviceReceipt: receipt });
  assert.equal((await completed.json()).status, "COMPLETED");
  const replay = await invoke({ ...body, claimToken: winner, deviceReceipt: receipt });
  assert.equal((await replay.json()).status, "COMPLETED");
  assert.equal((await invoke({ ...body, claimToken: winner, deviceReceipt: { ...receipt, message: "Different result" } })).status, 409);
  const failedBody = { ...body, requestId: randomUUID() };
  const failedPending = await (await invoke(failedBody)).json();
  const failedToken = randomUUID();
  assert.equal((await invoke({ ...failedBody, claimAction: { actionId: failedPending.pendingAction.actionId, token: failedToken } })).status, 200);
  const failedReceipt = { actionId: failedPending.pendingAction.actionId, ordinal: 1, success: false, message: "Outcome uncertain." };
  const failed = await (await invoke({ ...failedBody, claimToken: failedToken, deviceReceipt: failedReceipt })).json();
  assert.equal(failed.status, "PARTIALLY_COMMITTED");
  const blocked = await invoke({ ...failedBody, resumeRunId: failed.runId, resumeConfirmed: true });
  assert.equal(blocked.status, 409);
  const interruptedBody = { ...body, requestId: randomUUID() };
  const interrupted = await (await invoke(interruptedBody)).json();
  const interruptedWorkflow = await db.assistantWorkflow.findFirstOrThrow({ where: { id: interrupted.workflowId, userId: user.id } });
  await db.assistantWorkflowStep.updateMany({ where: { workflowId: interruptedWorkflow.id }, data: { state: "RUNNING" } });
  await db.assistantRoutineRun.update({ where: { id: interrupted.runId }, data: { status: "RUNNING", updatedAt: new Date(Date.now() - 120_000) } });
  const checks = await Promise.all([invoke(interruptedBody), invoke(interruptedBody)]);
  assert.ok(checks.every(response => [200, 202].includes(response.status)));
  assert.equal((await db.assistantRoutineRun.findUniqueOrThrow({ where: { id: interrupted.runId } })).status, "FAILED");
  assert.equal((await db.assistantWorkflowStep.findFirstOrThrow({ where: { workflowId: interruptedWorkflow.id } })).state, "FAILED");
  const resumed = await (await invoke({ ...interruptedBody, resumeRunId: interrupted.runId, resumeConfirmed: true })).json();
  assert.equal(resumed.runId, interrupted.runId);
  assert.equal(resumed.status, "WAITING_DEVICE");
  const topTask = await db.task.create({ data: { userId: user.id, title: "Important task", tier: "S", type: "DAILY", category: "ACADEMICS", plannedDate: new Date() } });
  await db.task.create({ data: { userId: user.id, title: "Lower priority", tier: "C", type: "DAILY", category: "ACADEMICS", plannedDate: new Date() } });
  await db.task.createMany({ data: Array.from({ length: 501 }, (_, index) => ({ userId: user.id,
    title: `Exhausted ${index}`, tier: "S", type: "DAILY", category: "ACADEMICS", plannedDate: new Date("2020-01-01T00:00:00Z"),
    frequency: 1, completedFrequency: 1 })) });
  const priorityRoutine = await db.assistantRoutine.create({ data: { userId: user.id, name: "Priority focus", normalizedName: "priority focus", version: 1,
    stepsJson: [{ capabilityId: "tasks.priority.resolve", input: {} }, { capabilityId: "focus.start", input: { minutes: 25, taskSelection: "highest_priority" } }] } });
  const priorityResponse = await POST(new Request("http://localhost/api/assistant/routines/test/run", { method: "POST",
    headers: { "Content-Type": "application/json", "X-GitGud-Account": user.id }, body: JSON.stringify({ ...body, requestId: randomUUID() }) }),
  { params: Promise.resolve({ routineId: priorityRoutine.id }) });
  const priorityResult = await priorityResponse.json();
  assert.equal(priorityResult.status, "WAITING_DEVICE");
  assert.equal(priorityResult.pendingAction.input.taskId, topTask.id);
  assert.equal(priorityResult.pendingAction.input.taskTitle, topTask.title);
  const fullRoutine = await db.assistantRoutine.create({ data: { userId: user.id, name: "Study with break", normalizedName: "study with break", version: 1,
    stepsJson: [
      { capabilityId: "focus.start", input: { minutes: 25, taskSelection: "none" } },
      { capabilityId: "audio.music.control", input: { action: "play" } },
      { capabilityId: "focus.break-reminder", input: {} },
    ] } });
  const fullBody = { confirmed: true, expectedVersion: 1, requestId: randomUUID() };
  const invokeFull = data => POST(new Request("http://localhost/api/assistant/routines/test/run", { method: "POST",
    headers: { "Content-Type": "application/json", "X-GitGud-Account": user.id }, body: JSON.stringify(data) }),
  { params: Promise.resolve({ routineId: fullRoutine.id }) });
  let pendingStep = await (await invokeFull(fullBody)).json();
  assert.equal(pendingStep.pendingAction.capabilityId, "focus.start");
  for (const [expectedCapability, expectedMessage] of [
    ["focus.start", "Focus session started."],
    ["audio.music.control", "Playing Study mix."],
    ["focus.break-reminder", "Break cue scheduled for the end of Focus."],
  ]) {
    assert.equal(pendingStep.pendingAction.capabilityId, expectedCapability);
    const action = pendingStep.pendingAction;
    const claimToken = randomUUID();
    assert.equal((await invokeFull({ ...fullBody, claimAction: { actionId: action.actionId, token: claimToken } })).status, 200);
    const receipt = { actionId: action.actionId, ordinal: action.ordinal, success: true, message: expectedMessage };
    const response = await invokeFull({ ...fullBody, claimToken, deviceReceipt: receipt });
    pendingStep = await response.json();
    if (expectedCapability !== "focus.break-reminder") assert.equal(pendingStep.status, "WAITING_DEVICE");
  }
  assert.equal(pendingStep.status, "COMPLETED");
  assert.deepEqual(pendingStep.results.map(item => item.capabilityId), ["focus.start", "audio.music.control", "focus.break-reminder"]);
  console.log("Verified routine endpoint claim contention, device receipt and replay");
} finally {
  await db.user.delete({ where: { id: user.id } });
  await db.$disconnect();
  await pool.end();
}
