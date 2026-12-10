import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";
import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";

const url = new URL(process.env.GITGUD_TEST_DATABASE_URL ?? "");
assert.ok(["127.0.0.1", "localhost"].includes(url.hostname) && url.pathname === "/gitgud_test",
  "Integration test requires the disposable local gitgud_test database.");

const jiti = createJiti(import.meta.url, { alias: {
  "@": fileURLToPath(new URL("../src", import.meta.url)),
  "@/lib/api": fileURLToPath(new URL("./fixtures/routine-auth.ts", import.meta.url)),
} });
const { PrismaClient } = await jiti.import("../prisma/generated/client.ts");
const pool = new Pool({ connectionString: url.href });
const db = new PrismaClient({ adapter: new PrismaPg(pool) });
globalThis.prisma = db;

const originalFetch = globalThis.fetch;
const originalProvider = process.env.AI_PROVIDER;
const originalApiKey = process.env.AI_API_KEY;
const originalModel = process.env.AI_MODEL;
const user = await db.user.create({ data: { email: `${randomUUID()}@example.invalid` } });
const otherUser = await db.user.create({ data: { email: `${randomUUID()}@example.invalid` } });
globalThis.routineTestUser = user;

try {
  process.env.AI_PROVIDER = "openai";
  process.env.AI_API_KEY = "synthetic-only";
  process.env.AI_MODEL = "synthetic-tool-model";
  await db.assistantSettings.create({ data: { userId: user.id, onlineEnabled: true, memoryEnabled: false } });

  const ownTitle = `Skar synthetic reminder ${randomUUID().slice(0, 8)}`;
  const privateTitle = `Other account secret reminder ${randomUUID().slice(0, 8)}`;
  const createdTitle = `Skar provider reminder ${randomUUID().slice(0, 8)}`;
  const createdAt = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
  const scheduledAt = new Date(Date.now() + 60 * 60 * 1000);
  await db.reminder.create({ data: { userId: user.id, clientRequestId: randomUUID(), title: ownTitle,
    scheduledAt, timeZone: "Asia/Kolkata", status: "SCHEDULED", repeatDays: "1,2,3,4,5",
    deliveries: { create: { deviceId: `synthetic-${randomUUID().slice(0, 12)}`, notificationId: 170001,
      notificationIds: [170001, 170002], status: "scheduled", scheduledAt, lastAction: "snoozed", lastActionAt: new Date(),
      snoozedUntil: new Date(Date.now() + 10 * 60 * 1000) } } } });
  await db.reminder.create({ data: { userId: otherUser.id, clientRequestId: randomUUID(), title: privateTitle,
    scheduledAt, timeZone: "Asia/Kolkata", status: "SCHEDULED" } });

  const { POST } = await jiti.import("../src/app/api/assistant/chat/route.ts");
  let providerCalls = 0;
  globalThis.fetch = async (_input, init) => {
    providerCalls++;
    const body = JSON.parse(init.body);
    assert.equal(body.model, "synthetic-tool-model");
    assert.equal(body.stream, false);
    const sceneMessage = body.messages.find(message => typeof message.content === "string" && message.content.includes("<scene>"));
    assert.ok(sceneMessage);
    assert.doesNotMatch(sceneMessage.content, /pendingTasks|scheduledCommitments/,
      "Reminder inspection does not attach unrelated task or timetable data.");
    if (providerCalls === 1) {
      const reminderTool = body.tools.find(item => item.function.name === "list_reminders");
      assert.ok(reminderTool, "The actual provider contract exposes reminder inspection for reminder requests.");
      assert.equal(body.tools.some(item => item.function.name === "search_tasks"), false,
        "A reminder-only request does not expose task search.");
      assert.deepEqual(reminderTool.function.parameters.properties, {});
      assert.match(reminderTool.function.description, /does not prove.*displayed or delivered/i);
      return new Response(JSON.stringify({ choices: [{ message: { content: null, tool_calls: [
        { id: "synthetic-reminders", type: "function", function: { name: "list_reminders", arguments: "{}" } },
      ] } }] }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (providerCalls === 2) {
      const toolResult = body.messages.findLast(message => message.role === "tool");
      assert.ok(toolResult);
      assert.match(toolResult.content, new RegExp(ownTitle));
      assert.doesNotMatch(toolResult.content, new RegExp(privateTitle));
      assert.match(toolResult.content, /operating system.*displayed or delivered/i);
      return new Response(JSON.stringify({ choices: [{ message: { content:
        `You have one saved reminder, “${ownTitle}”. Its saved schedule is not proof of OS delivery.` } }] }),
      { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (providerCalls === 3) {
      const createTool = body.tools.find(item => item.function.name === "create_reminder");
      assert.ok(createTool, "Reminder creation appears only in the reminder-scoped provider contract.");
      assert.equal(body.tools.some(item => item.function.name === "search_tasks"), false);
      return new Response(JSON.stringify({ choices: [{ message: { content: null, tool_calls: [
        { id: "synthetic-reminder-create", type: "function", function: { name: "create_reminder", arguments: JSON.stringify({
          title: createdTitle, scheduledAt: createdAt, timeZone: "Asia/Kolkata",
        }) } },
      ] } }] }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    assert.equal(providerCalls, 4, "The provider receives the create receipt before its final response.");
    const toolResult = body.messages.findLast(message => message.role === "tool");
    assert.ok(toolResult);
    assert.match(toolResult.content, new RegExp(createdTitle));
    assert.match(toolResult.content, /saved-pending-device-reconciliation/);
    assert.match(toolResult.content, /does not confirm operating-system scheduling or delivery/i);
    return new Response(JSON.stringify({ choices: [{ message: { content:
      `The reminder “${createdTitle}” is saved and will reconcile with the device. Its saved state does not confirm OS delivery.` } }] }),
    { status: 200, headers: { "Content-Type": "application/json" } });
  };

  const requestId = randomUUID().replaceAll("-", "");
  const response = await POST(new Request("http://localhost/api/assistant/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-GitGud-Account": user.id },
    body: JSON.stringify({ requestId, message: "What reminders do I have saved?", history: [],
      scene: { screen: "assistant", timeZone: "Asia/Kolkata" } }),
  }));
  const payload = await response.json();
  assert.equal(response.status, 200, JSON.stringify(payload));
  assert.equal(payload.workflowStatus, "COMPLETED", JSON.stringify(payload));
  assert.equal(providerCalls, 2);
  assert.match(payload.reply, new RegExp(ownTitle));
  assert.doesNotMatch(payload.reply, new RegExp(privateTitle));
  const called = payload.toolResults.find(item => item.tool === "list_reminders");
  assert.ok(called?.ok);
  assert.equal(called.result.reminders.length, 1);
  assert.equal(called.result.reminders[0].title, ownTitle);
  assert.equal(called.result.reminders[0].status, "SCHEDULED");
  assert.equal(called.result.reminders[0].timeZone, "Asia/Kolkata");
  assert.equal("id" in called.result.reminders[0], false);
  assert.equal("taskId" in called.result.reminders[0], false);
  assert.equal(called.result.reminders[0].deviceSchedules.length, 1);
  assert.equal(called.result.reminders[0].deviceSchedules[0].status, "scheduled");
  assert.equal(called.result.reminders[0].deviceSchedules[0].lastAction, "snoozed");
  assert.doesNotMatch(JSON.stringify(called.result), /deviceId|notificationId|170001|170002/);
  assert.match(called.result.deliveryDisclaimer, /do not verify/i);

  const saved = await db.assistantWorkflow.findFirstOrThrow({ where: { userId: user.id, requestId }, select: { id: true, status: true } });
  const step = await db.assistantWorkflowStep.findFirstOrThrow({ where: { workflowId: saved.id }, select: { capabilityId: true, state: true } });
  assert.equal(saved.status, "COMPLETED");
  assert.deepEqual(step, { capabilityId: "assistant.reminders.read", state: "COMPLETED" });
  assert.equal(await db.reminder.count({ where: { userId: user.id, title: ownTitle } }), 1,
    "The read path leaves the reminder state unchanged.");
  assert.equal(await db.reminder.count({ where: { userId: otherUser.id, title: privateTitle } }), 1,
    "The read path neither exposes nor mutates another account's reminder.");

  const createRequestId = randomUUID().replaceAll("-", "");
  const createResponse = await POST(new Request("http://localhost/api/assistant/chat", {
    method: "POST", headers: { "Content-Type": "application/json", "X-GitGud-Account": user.id },
    body: JSON.stringify({ requestId: createRequestId, message: `Save a reminder named ${createdTitle} for ${createdAt}`, history: [],
      scene: { screen: "assistant", timeZone: "Asia/Kolkata" } }),
  }));
  const createdPayload = await createResponse.json();
  assert.equal(createResponse.status, 200, JSON.stringify(createdPayload));
  assert.equal(createdPayload.workflowStatus, "COMPLETED", JSON.stringify(createdPayload));
  assert.equal(createdPayload.reply.includes(createdTitle), true);
  const createResult = createdPayload.toolResults.find(item => item.tool === "create_reminder");
  assert.equal(createResult?.ok, true);
  assert.equal(createResult.result.saved, true);
  assert.equal(createResult.result.scheduleState, "saved-pending-device-reconciliation");
  assert.match(createResult.result.deliveryDisclaimer, /does not confirm/i);
  const persisted = await db.reminder.findFirstOrThrow({ where: { userId: user.id, title: createdTitle },
    select: { scheduledAt: true, timeZone: true, status: true, deliveries: { select: { id: true } } } });
  assert.equal(persisted.scheduledAt.toISOString(), createdAt);
  assert.equal(persisted.timeZone, "Asia/Kolkata");
  assert.equal(persisted.status, "PENDING_DELIVERY");
  assert.equal(persisted.deliveries.length, 0, "Persistence does not imply a device schedule exists.");
  console.log("Verified synthetic-provider reminder read and create through authenticated chat, shared service and disposable PostgreSQL; device scheduling remains pending.");
} finally {
  globalThis.fetch = originalFetch;
  if (originalProvider === undefined) delete process.env.AI_PROVIDER; else process.env.AI_PROVIDER = originalProvider;
  if (originalApiKey === undefined) delete process.env.AI_API_KEY; else process.env.AI_API_KEY = originalApiKey;
  if (originalModel === undefined) delete process.env.AI_MODEL; else process.env.AI_MODEL = originalModel;
  await db.user.deleteMany({ where: { id: { in: [user.id, otherUser.id] } } });
  await db.$disconnect();
  await pool.end();
}
