import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";
import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";

const url = new URL(process.env.GITGUD_TEST_DATABASE_URL ?? "");
assert.ok(["127.0.0.1", "localhost"].includes(url.hostname) && url.pathname === "/gitgud_test",
  "Integration tests require a local gitgud_test database");
const jiti = createJiti(import.meta.url, { alias: { "@": fileURLToPath(new URL("../src", import.meta.url)) } });
const { PrismaClient } = await jiti.import("../prisma/generated/client.ts");
const pool = new Pool({ connectionString: url.href });
const db = new PrismaClient({ adapter: new PrismaPg(pool) });
globalThis.prisma = db;
const { createTaskForUser, completeTaskForUser, uncompleteTaskForUser, deleteTaskForUser, updateTaskForUser } = await jiti.import("../src/lib/services/taskService.ts");
const { processTaskMutation } = await jiti.import("../src/lib/services/taskMutation.ts");
const user = await db.user.create({ data: { email: randomUUID() + "@example.invalid" } });
try {
  const { velloreTimetableContext } = await jiti.import("../src/lib/assistant/velloreTimetable.ts");
  const rows = [
    ["BCSE301L", "Software Engineering", "F2+TF2", "SJT423"],
    ["BCSE301P", "Software Engineering Lab", "L27+L28", "SJT316"],
    ["BCSE305L", "Embedded Systems", "A2+TA2", "SJT627"],
    ["BCSE309L", "Cryptography and Network Security", "G2+TG2", "SJT602"],
    ["BCSE309P", "Cryptography and Network Security Lab", "L3+L4", "SJT419"],
    ["BCSE310L", "IoT Architectures and Protocols", "C2+TC2", "SJT408"],
    ["BCSE311L", "Sensors and Actuator Devices", "D2", "SJT421"],
    ["BCSE311P", "Sensors and Actuator Devices Lab", "L29+L30", "SJT516"],
    ["BCSE313L", "Fundamentals of Fog and Edge Computing", "B2+TB2", "SJT505"],
    ["BSTS302P", "Advanced Competitive Coding - II", "E2+TE2", "SJT508"],
  ];
  const copied = rows.map(([code, title, slots, venue]) =>
    `${code} - ${title}\n\n( Theory Only )\n\nVL00000000001\n\n${slots} -\n\n${venue}\n\nRegistered and Approved`).join("\n\n");
  const parsed = velloreTimetableContext(copied);
  assert.equal(parsed.length, 10);
  assert.deepEqual(parsed[1].periods, [
    { slot: "L27", day: "Friday", start: "09:51", end: "10:40" },
    { slot: "L28", day: "Friday", start: "10:41", end: "11:30" },
  ]);
  assert.equal(parsed.flatMap(course => course.periods).length, 26);
  const { executeAssistantTool } = await jiti.import("../src/lib/assistant/tools.ts");
  const { approveChanges } = await jiti.import("../src/lib/assistant/approval.ts");
  const timetableUser = await db.user.create({ data: { email: randomUUID() + "@example.invalid" } });
  try {
    const { runAssistantTurn } = await jiti.import("../src/lib/assistant/provider.ts");
    const liveFetch = globalThis.fetch;
    let calls = 0;
    try {
      globalThis.fetch = async (_url, options) => {
        calls++;
        const payload = JSON.parse(options.body);
        assert.ok(payload.tools.some(tool => tool.function.name === "preview_vellore_timetable"));
        return Response.json({ choices: [{ message: { tool_calls: [{
          id: "class-import", function: { name: "preview_vellore_timetable", arguments: '{"destination":"WEEKLY","tier":"S"}' },
        }] } }] });
      };
      const userRequest = "All classes are s tier of importance get my time table set in habits on every day with venues: " + copied;
      const turn = await runAssistantTurn(timetableUser.id, userRequest, { screen: "assistant" }, [],
        { apiKey: "fake-test-key", model: "nvidia/nemotron-3.5-lightning:free" });
      assert.equal(calls, 1);
      const timetable = turn.toolResults.find(result => result.tool === "preview_vellore_timetable").result;
      assert.equal(timetable.changes.length, 23);
      assert.ok(timetable.changes.every(change => change.input.type === "WEEKLY" && change.input.tier === "S" && change.input.venue));
      assert.equal(await db.task.count({ where: { userId: timetableUser.id } }), 0);
      const approvals = await Promise.all([
        approveChanges(timetableUser.id, timetable.approvalId),
        approveChanges(timetableUser.id, timetable.approvalId),
      ]);
      assert.deepEqual(approvals, [{ appliedCount: 23 }, { appliedCount: 23 }]);
      const habits = await db.task.findMany({ where: { userId: timetableUser.id } });
      assert.equal(habits.length, 23);
      assert.deepEqual([...new Set(habits.map(task => task.repeatDays))].sort(), ["1", "2", "3", "4", "5"]);
      assert.equal(habits.find(task => task.title === "Software Engineering Lab").repeatDays, "5");
      await db.task.deleteMany({ where: { userId: timetableUser.id } });
      globalThis.fetch = async () => new Response(null, { status: 503 });
      const failure = await runAssistantTurn(timetableUser.id, userRequest, { screen: "assistant" }, [],
        { apiKey: "fake-test-key", model: "nvidia/nemotron-3.5-lightning:free" });
      assert.match(failure.reply, /HTTP 503/);
    } finally {
      globalThis.fetch = liveFetch;
    }
    const items = [
      { title: "History seminar", destination: "DAILY", tier: "B", venue: "Room 10", start: "2030-01-07T10:00+05:30", end: "2030-01-07T10:50+05:30" },
      { title: "Design lab", destination: "WEEKLY", tier: "A", start: "2030-01-07T11:00+05:30", end: "2030-01-07T12:40+05:30" },
      { title: "Study group", destination: "BACKLOG", tier: "C", start: "2030-01-08T08:00+05:30", end: "2030-01-08T08:30+05:30" },
    ];
    const preview = await executeAssistantTool(timetableUser.id, "preview_timetable", { items }, { screen: "overview" });
    assert.equal(preview.result.changes.length, 3);
    assert.equal(await db.task.count({ where: { userId: timetableUser.id } }), 0);
    await assert.rejects(approveChanges(user.id, preview.result.approvalId));
    assert.deepEqual(await approveChanges(timetableUser.id, preview.result.approvalId), { appliedCount: 3 });
    assert.deepEqual(await approveChanges(timetableUser.id, preview.result.approvalId), { appliedCount: 3 });
    await assert.rejects(executeAssistantTool(timetableUser.id, "preview_timetable", {
      items: [{ ...items[0], end: "2030-01-07T09:50+05:30" }],
    }, { screen: "overview" }));
    const imported = await db.task.findMany({ where: { userId: timetableUser.id }, orderBy: { plannedStartTime: "asc" } });
    assert.deepEqual(imported.map(task => [task.type, task.tier, task.venue, task.repeatDays]), [
      ["DAILY", "B", "Room 10", null], ["WEEKLY", "A", null, "1"], ["BACKLOG", "C", null, null],
    ]);
    assert.equal(imported[0].plannedStartTime.toISOString(), "2030-01-07T04:30:00.000Z");
  } finally {
    await db.user.delete({ where: { id: timetableUser.id } });
  }
  const { issueMobileCode, exchangeMobileCode } = await jiti.import("../src/lib/mobile-auth.ts");
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const code = await issueMobileCode(user.id, challenge);
  assert.equal(await exchangeMobileCode(code, randomBytes(32).toString("base64url")), null);
  const exchanges = await Promise.all([exchangeMobileCode(code, verifier), exchangeMobileCode(code, verifier)]);
  const response = exchanges.find(Boolean);
  assert.equal(exchanges.filter(Boolean).length, 1);
  assert.deepEqual(await response.json(), { success: true, userId: user.id });
  assert.match(response.headers.get("set-cookie"), /next-auth\.session-token=/);
  const expiredMobileCode = await issueMobileCode(user.id, challenge);
  await db.verificationToken.updateMany({ where: { identifier: `android:${challenge}:${user.id}` },
    data: { expires: new Date(0) } });
  assert.equal(await exchangeMobileCode(expiredMobileCode, verifier), null);
  console.log("Verified Google session handoff challenge, expiry and concurrent replay");

  const create = (title, options) => createTaskForUser(user.id, { title, tier: "A", ...options });
  const task = await create("Concurrent completion");
  const outcomes = await Promise.allSettled(Array.from({ length: 8 }, () => completeTaskForUser(user.id, task.id)));
  assert.equal(outcomes.filter(r => r.status === "fulfilled").length, 1);
  const tasks = await Promise.all([create("Partial", { frequency: 2 }), create("Other")]);
  await Promise.all(tasks.map(t => completeTaskForUser(user.id, t.id)));
  const profile = await db.user.findUniqueOrThrow({ where: { id: user.id } });
  assert.equal(profile.xp, 150);
  assert.equal(profile.coins, 15);
  assert.equal(profile.streakDays, 1);
  const log = await db.dayLog.findFirstOrThrow({ where: { userId: user.id } });
  assert.equal(log.tasksDone, 2);
  assert.equal(log.totalXP, 150);
  const undos = await Promise.allSettled([1, 2].map(() => uncompleteTaskForUser(user.id, task.id)));
  assert.equal(undos.filter(r => r.status === "fulfilled").length, 1);
  const weekly = await create("Weekly", { type: "WEEKLY", frequency: 2, venue: " SJT316 " });
  await Promise.all([1, 2].map(() => completeTaskForUser(user.id, weekly.id)));
  const instances = await db.task.findMany({ where: { userId: user.id, templateId: weekly.id } });
  assert.equal(instances.length, 1);
  assert.equal(instances[0].completedFrequency, 2);
  assert.equal(instances[0].venue, "SJT316");
  assert.equal(instances[0].finalPoints, 70);
  const mutation = {
    clientMutationId: randomUUID(), operation: "COMPLETE_TASK", entityType: "TASK",
    entityId: tasks[0].id, payload: { count: 1, expectedVersion: 2 },
  };
  const results = await Promise.all(Array.from({ length: 12 }, () => processTaskMutation(user.id, mutation)));
  assert.equal(results[0].status, "APPLIED");
  for (const result of results) assert.deepEqual(JSON.parse(JSON.stringify(result)), JSON.parse(JSON.stringify(results[0])));
  const completed = await db.task.findUniqueOrThrow({ where: { id: tasks[0].id } });
  assert.equal(completed.completedFrequency, 2);
  assert.equal(completed.finalPoints, 60);
  const reused = await processTaskMutation(user.id, { ...mutation, payload: { count: 2 } });
  assert.equal(reused.status, "REJECTED");
  for (const [payload, entityId, expected] of [
    [mutation.payload, completed.id, "CONFLICT"],
    [{}, randomUUID(), "REJECTED"],
  ]) {
    const attempt = { ...mutation, clientMutationId: randomUUID(), entityId, payload };
    const first = await processTaskMutation(user.id, attempt);
    assert.equal(first.status, expected);
    const second = await processTaskMutation(user.id, attempt);
    assert.deepEqual(second, JSON.parse(JSON.stringify(first)));
  }
  const other = await db.user.create({ data: { email: randomUUID() + "@example.invalid" } });
  try {
    assert.equal((await processTaskMutation(other.id, mutation)).status, "REJECTED");
  } finally {
    await db.user.delete({ where: { id: other.id } });
  }
  const divided = await create("Rounded coins", { tier: "B", frequency: 2 });
  const before = await db.user.findUniqueOrThrow({ where: { id: user.id } });
  await completeTaskForUser(user.id, divided.id);
  await completeTaskForUser(user.id, divided.id);
  await deleteTaskForUser(user.id, divided.id);
  const after = await db.user.findUniqueOrThrow({ where: { id: user.id } });
  assert.equal(after.xp, before.xp);
  assert.equal(after.coins, before.coins);
  const firstDay = new Date(2031, 1, 1);
  const secondDay = new Date(2031, 1, 2);
  const scheduled = await create("Move possible XP", { scheduledDate: firstDay });
  await updateTaskForUser(user.id, { taskId: scheduled.id, scheduledDate: secondDay, tier: "S", allocatedDuration: 30 });
  const possible = async date => (await db.dayLog.findUniqueOrThrow({
    where: { userId_date: { userId: user.id, date } },
  })).possibleXP;
  assert.equal(await possible(firstDay), 0);
  assert.equal(await possible(secondDay), 125);
  await deleteTaskForUser(user.id, scheduled.id);
  assert.equal(await possible(secondDay), 0);
  const failedId = randomUUID();
  // In the disposable database, reject just this receipt after the domain writes.
  const constraint = "test_receipt_" + failedId.replaceAll("-", "");
  await pool.query(`ALTER TABLE "SyncMutation" ADD CONSTRAINT "${constraint}" CHECK ("clientMutationId" <> '${failedId}')`);
  const candidate = { ...mutation, clientMutationId: failedId, entityId: randomUUID(),
    operation: "CREATE_TASK", payload: { title: "Rollback probe" } };
  try {
    await assert.rejects(processTaskMutation(user.id, candidate));
    assert.equal(await db.task.count({ where: { id: candidate.entityId } }), 0);
  } finally {
    await pool.query(`ALTER TABLE "SyncMutation" DROP CONSTRAINT "${constraint}"`);
  }
  assert.equal((await processTaskMutation(user.id, candidate)).status, "APPLIED");
  const scene = { screen: "overview" };
  const quest = await executeAssistantTool(user.id, "create_task", { title: "Assistant daily quest", frequency: 2 }, scene);
  assert.ok(quest.ok && quest.result.scheduledDate);
  assert.equal(quest.result.frequency, 2);
  assert.equal((await executeAssistantTool(user.id, "create_task", { title: "Invalid", scheduledDate: "whenever" }, scene)).ok, false);
  assert.equal((await executeAssistantTool(user.id, "create_task", { title: "Invalid habit", type: "WEEKLY" }, scene)).ok, false);
  const productivity = await executeAssistantTool(user.id, "get_productivity", { days: 7 }, scene);
  assert.ok(productivity.ok && productivity.result.activity.length);
  const observer = await db.user.create({ data: { email: randomUUID() + "@example.invalid" } });
  try {
    const otherProductivity = await executeAssistantTool(observer.id, "get_productivity", { days: 7 }, scene);
    assert.equal(otherProductivity.result.xp, 0);
    const otherScene = await executeAssistantTool(observer.id, "get_scene", {}, { ...scene, selectedTaskId: quest.result.id });
    assert.equal(otherScene.result.selectedTask, null);
  } finally {
    await db.user.delete({ where: { id: observer.id } });
  }
  const ask = args => executeAssistantTool(user.id, "delete_task", args, scene);
  const denied = await ask({ taskId: candidate.entityId, confirmed: true });
  assert.equal(denied.ok, false);
  const preview = await ask({ taskId: candidate.entityId });
  assert.ok(preview.result.requiresConfirmation);
  assert.ok(await db.task.findUnique({ where: { id: candidate.entityId } }));
  await assert.rejects(approveChanges(other.id, preview.result.approvalId));
  await approveChanges(user.id, preview.result.approvalId);
  assert.deepEqual(await approveChanges(user.id, preview.result.approvalId), { appliedCount: 1 });
  assert.equal(await db.task.count({ where: { id: candidate.entityId } }), 0);
  const { runAssistantTurn } = await jiti.import("../src/lib/assistant/provider.ts");
  const originalFetch = globalThis.fetch;
  const oldProvider = process.env.AI_PROVIDER;
  const oldKey = process.env.AI_API_KEY;
  process.env.AI_PROVIDER = "openai";
  process.env.AI_API_KEY = "mock-provider-key";
  let turns = 0;
  globalThis.fetch = async () => {
    turns++;
    return Response.json({ choices: [{ message: { tool_calls: [{
      id: "call-" + turns, type: "function", function: { name: "delete_task",
        arguments: JSON.stringify({ taskId: weekly.id, ...(turns === 1 ? {} : { confirmed: true }) }) },
    }] } }] });
  };
  try {
    const response = await runAssistantTurn(user.id, "Request deletion", scene);
    assert.equal(turns, 1);
    assert.equal(response.toolResults[1].result.requiresConfirmation, true);
    assert.ok(await db.task.findUnique({ where: { id: weekly.id } }));
  } finally {
    globalThis.fetch = originalFetch;
    if (oldProvider == null) delete process.env.AI_PROVIDER; else process.env.AI_PROVIDER = oldProvider;
    if (oldKey == null) delete process.env.AI_API_KEY; else process.env.AI_API_KEY = oldKey;
  }
  process.env.AI_PROVIDER = "gemini";
  process.env.AI_API_KEY = "mock-provider-key";
  let geminiTurns = 0;
  globalThis.fetch = async (_url, options) => {
    if (++geminiTurns === 1) return Response.json({ candidates: [{ content: { parts: [
      { functionCall: { name: "get_fam_info", args: {} } },
    ] } }] });
    const body = JSON.parse(options.body);
    assert.equal(body.contents.at(-1).parts[0].functionResponse.name, "get_fam_info");
    return Response.json({ candidates: [{ content: { parts: [{ text: "No memberships" }] } }] });
  };
  try {
    const response = await runAssistantTurn(user.id, "Show my Fams", scene);
    assert.equal(response.reply, "No memberships");
    assert.deepEqual(response.toolResults[1].result.memberships, []);
    globalThis.fetch = async () => new Response(null, { status: 503 });
    assert.equal((await runAssistantTurn(user.id, "Create a task", scene)).issue, "provider-503");
    globalThis.fetch = async () => { throw new TypeError("Network interrupted"); };
    assert.equal((await runAssistantTurn(user.id, "Create a task", scene)).issue, "provider-timeout");
  } finally {
    globalThis.fetch = originalFetch;
    if (oldProvider == null) delete process.env.AI_PROVIDER; else process.env.AI_PROVIDER = oldProvider;
    if (oldKey == null) delete process.env.AI_API_KEY; else process.env.AI_API_KEY = oldKey;
  }
  const oldModel = process.env.AI_MODEL;
  const oldSecret = process.env.NEXTAUTH_SECRET;
  try {
    process.env.AI_PROVIDER = "openrouter";
    process.env.AI_API_KEY = "mock-provider-key";
    process.env.AI_MODEL = "paid-model-override";
    globalThis.fetch = async (url, options) => {
      assert.equal(url, "https://openrouter.ai/api/v1/chat/completions");
      assert.equal(JSON.parse(options.body).model, "openrouter/free");
      return new Response(null, { status: 429 });
    };
    assert.match((await runAssistantTurn(user.id, "Show my tasks", scene)).reply, /free limit/);
    process.env.NEXTAUTH_SECRET = "disposable-connection-tests-only";
    const { sealOpenRouterKey, openRouterCredentials } = await jiti.import("../src/lib/assistant/openRouterConnection.ts");
    const ownKey = "sk-or-v1-" + randomUUID().replaceAll("-", "");
    const encryptedKey = sealOpenRouterKey(user.id, ownKey);
    assert.ok(!encryptedKey.includes(ownKey));
    assert.notEqual(sealOpenRouterKey(user.id, ownKey), encryptedKey);
    const connection = await db.assistantConnection.create({ data: {
      userId: user.id, model: "nvidia/nemotron-3.5-lightning:free", encryptedKey,
    } });
    assert.throws(() => openRouterCredentials("different-account", connection));
    assert.throws(() => openRouterCredentials(user.id, { ...connection, model: "paid-model-override" }));
    const credentials = openRouterCredentials(user.id, connection);
    let personalCalls = 0;
    globalThis.fetch = async (url, options) => {
      personalCalls++;
      assert.equal(url, "https://openrouter.ai/api/v1/chat/completions");
      assert.equal(JSON.parse(options.body).model, "nvidia/nemotron-3.5-lightning:free");
      assert.equal(options.headers.Authorization, "Bearer " + ownKey);
      return new Response(null, { status: 401 });
    };
    const rejectedConnection = await runAssistantTurn(user.id, "Show my tasks", scene, [], credentials);
    assert.match(rejectedConnection.reply, /Replace it/);
    assert.equal(personalCalls, 1);
    assert.ok(!JSON.stringify(rejectedConnection).includes(ownKey));
    const longPrompt = "x".repeat(4996) + " end";
    const history = [
      { role: "user", content: "Older question" },
      { role: "assistant", content: "First retained reply" },
      { role: "user", content: longPrompt },
      { role: "assistant", content: "Most recent reply" },
    ];
    globalThis.fetch = async (_url, options) => {
      const request = JSON.parse(options.body);
      assert.equal(request.model, credentials.model);
      assert.ok(request.tools.length > 0);
      assert.deepEqual(request.messages.slice(1, -1), history.slice(-9));
      assert.ok(request.messages.at(-1).content.endsWith(longPrompt));
      return Response.json({ choices: [{ message: { content: "Take a short break." } }] });
    };
    assert.equal((await runAssistantTurn(user.id, longPrompt, scene, history, credentials)).reply, "Take a short break.");
    const paid = openRouterCredentials(user.id, { ...connection, model: "openai/gpt-4o-mini" });
    globalThis.fetch = async (_url, options) => {
      assert.equal(JSON.parse(options.body).model, "openai/gpt-4o-mini");
      return new Response(null, { status: 402 });
    };
    assert.match((await runAssistantTurn(user.id, "Give me a focus tip", scene, [], paid)).reply, /credits/);
    globalThis.fetch = async () => Response.json({ error: { code: 429, message: "Upstream limit" } });
    assert.equal((await runAssistantTurn(user.id, "Give me a focus tip", scene, [], credentials)).issue, "rate-limit");
    let attempts = 0;
    globalThis.fetch = async () => ++attempts === 1 ? Response.json({ choices: [{ finish_reason: "length", message: {
      tool_calls: [{ id: "truncated", function: { name: "delete_task", arguments: '{"taskId":' } }],
    } }] }) : Response.json({ choices: [{ message: { content: [{ type: "text", text: "Please confirm which task." }] } }] });
    const recovered = await runAssistantTurn(user.id, "Delete something", scene, [], credentials);
    assert.equal(recovered.reply, "Please confirm which task.");
    assert.equal(attempts, 2);
    assert.ok(!recovered.toolResults.some(result => result.tool === "delete_task"));
  } finally {
    globalThis.fetch = originalFetch;
    if (oldProvider == null) delete process.env.AI_PROVIDER; else process.env.AI_PROVIDER = oldProvider;
    if (oldKey == null) delete process.env.AI_API_KEY; else process.env.AI_API_KEY = oldKey;
    if (oldModel == null) delete process.env.AI_MODEL; else process.env.AI_MODEL = oldModel;
    if (oldSecret == null) delete process.env.NEXTAUTH_SECRET; else process.env.NEXTAUTH_SECRET = oldSecret;
  }
  const expired = await ask({ taskId: weekly.id });
  await db.assistantActionLog.update({ where: { id: expired.result.approvalId }, data: { createdAt: new Date(0) } });
  await assert.rejects(approveChanges(user.id, expired.result.approvalId));
  const scheduleTasks = await Promise.all([create("Plan A"), create("Plan B")]);
  const plannedStart = Date.now() + 3600000;
  const start = new Date(plannedStart).toISOString();
  const end = new Date(plannedStart + 1800000).toISOString();
  const sceneWithWindow = { ...scene, availability: { start, end: new Date(plannedStart + 10800000).toISOString() } };
  const previewSchedule = items => executeAssistantTool(user.id, "apply_schedule_plan", { items }, sceneWithWindow);
  const overlapping = await previewSchedule(scheduleTasks.map(t => ({ taskId: t.id, start, end })));
  assert.equal(overlapping.ok, false);
  const schedule = await previewSchedule(scheduleTasks.map((t, index) => ({ taskId: t.id,
    start: new Date(plannedStart + index * 3600000).toISOString(),
    end: new Date(plannedStart + index * 3600000 + 1800000).toISOString() })));
  const constraintName = "test_schedule_" + randomUUID().replaceAll("-", "");
  await pool.query(`ALTER TABLE "Task" ADD CONSTRAINT "${constraintName}" CHECK (id <> '${scheduleTasks[1].id}' OR "plannedStartTime" IS NULL)`);
  try {
    await assert.rejects(approveChanges(user.id, schedule.result.approvalId));
    const unchanged = await db.task.findUniqueOrThrow({ where: { id: scheduleTasks[0].id } });
    assert.equal(unchanged.plannedStartTime, null);
  } finally {
    await pool.query(`ALTER TABLE "Task" DROP CONSTRAINT "${constraintName}"`);
  }
  assert.equal((await approveChanges(user.id, schedule.result.approvalId)).appliedCount, 2);
  const conflictingCopy = await processTaskMutation(user.id, {
    clientMutationId: randomUUID(), operation: "CREATE_TASK", entityType: "TASK", entityId: "local_" + randomUUID(),
    payload: { title: "Conflicting paste", type: "DAILY", scheduledDate: start,
      plannedStartTime: start, plannedEndTime: end, pasteTimeZone: "UTC" },
  });
  assert.equal(conflictingCopy.status, "REJECTED");
  assert.match(conflictingCopy.error, /Time clash with “Plan A”/);
  assert.equal(await db.task.count({ where: { userId: user.id, title: "Conflicting paste" } }), 0);
  console.log("Verified assistant deletion approval, expiry, wrong user and single consumption");
  console.log("Verified receipt contention, replay, payload mismatch, ownership and rollback");
  console.log("Concurrent task, weekly instance, partial reward and undo checks passed");
} finally {
  await db.user.delete({ where: { id: user.id } });
  await db.$disconnect();
  await pool.end();
}
