import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";
import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";

const url = new URL(process.env.GITGUD_TEST_DATABASE_URL ?? "");
assert.ok(["127.0.0.1", "localhost"].includes(url.hostname) && url.pathname === "/gitgud_test",
  "Integration test requires the disposable local gitgud_test database.");
const jiti = createJiti(import.meta.url, { alias: { "@": fileURLToPath(new URL("../src", import.meta.url)) } });
const { PrismaClient } = await jiti.import("../prisma/generated/client.ts");
const pool = new Pool({ connectionString: url.href });
const db = new PrismaClient({ adapter: new PrismaPg(pool) });
globalThis.prisma = db;
const user = await db.user.create({ data: { email: `${randomUUID()}@example.invalid` } });
try {
  const { ASSISTANT_CAPABILITIES, executeAssistantTool } = await jiti.import("../src/lib/assistant/tools.ts");
  const { createTaskForUser } = await jiti.import("../src/lib/services/taskService.ts");
  const { routineCapabilities } = await jiti.import("../src/lib/assistant/routinePolicy.ts");
  const { executeValidatedWorkflowPlan, validateWorkflowPlan } = await jiti.import("../src/lib/assistant/workflowPlan.ts");
  const devices = routineCapabilities(ASSISTANT_CAPABILITIES).filter(item => item.target === "device");
  const capabilities = [...ASSISTANT_CAPABILITIES, ...devices];
  const constraints = { maxSteps: 8, validateAllBeforeExecution: true };
  const deviceReceipts = [];
  const run = async (name, steps) => {
    const checked = validateWorkflowPlan({ version: 1, constraints, steps }, capabilities,
      capability => capability.requiredPermissions.length === 0);
    assert.equal(checked.valid, true, checked.valid ? undefined : checked.error);
    const requestId = randomUUID();
    return executeValidatedWorkflowPlan({ plan: checked.plan, execute: async (step, args) => {
      if (step.capability.target === "device") {
        const receipt = { plan: name, stepId: step.id, capabilityId: step.capabilityId, args, accepted: true };
        deviceReceipts.push(receipt);
        return { ok: true, result: { accepted: true, sessionId: `sim-${step.id}`, action: args.action } };
      }
      const result = await executeAssistantTool(user.id, step.capability.tool.name, args,
        { screen: "assistant", activeDate: new Date().toISOString(), timeZone: "UTC", contextDomains: ["tasks"] },
        undefined, `${requestId}_${step.id}`, requestId);
      return { ok: result.ok, result: result.result, outcomeUnknown: Boolean(result.result?.outcomeUnknown) };
    } });
  };

  const firstName = `skar-plan-focus-${randomUUID().slice(0, 8)}`;
  const first = await run("create-search-focus", [
    { id: "create", capabilityId: "tasks.create", input: { title: firstName, type: "DAILY", tier: "B" }, dependsOn: [] },
    { id: "find", capabilityId: "tasks.search", input: { query: firstName, list: "all", status: "open" }, dependsOn: ["create"] },
    { id: "focus", capabilityId: "focus.start", input: { minutes: 25, taskSelection: "none",
      taskId: { $result: { stepId: "find", path: "tasks.0.id" } }, taskTitle: { $result: { stepId: "find", path: "tasks.0.title" } } }, dependsOn: ["find"] },
  ]);
  assert.equal(first.status, "COMPLETED");
  const firstTask = await db.task.findFirstOrThrow({ where: { userId: user.id, title: firstName } });
  const firstDevice = deviceReceipts.find(item => item.plan === "create-search-focus");
  assert.equal(firstDevice.args.taskId, firstTask.id);
  assert.equal(firstDevice.args.taskTitle, firstName);

  const sourceTitle = `skar-plan-source-${randomUUID().slice(0, 8)}`;
  await createTaskForUser(user.id, { title: sourceTitle, type: "BACKLOG", tier: "C", category: "LIFE" });
  const second = await run("search-copy-music", [
    { id: "find", capabilityId: "tasks.search", input: { query: sourceTitle, list: "all", status: "open" }, dependsOn: [] },
    { id: "copy", capabilityId: "tasks.create", input: { title: { $result: { stepId: "find", path: "tasks.0.title" } },
      type: "BACKLOG", tier: "C" }, dependsOn: ["find"] },
    { id: "music", capabilityId: "audio.music.control", input: { action: "play" }, dependsOn: ["copy"] },
  ]);
  assert.equal(second.status, "COMPLETED");
  assert.equal(await db.task.count({ where: { userId: user.id, title: sourceTitle } }), 2,
    "The real task service persisted the result-dependent copy.");
  assert.ok(deviceReceipts.some(item => item.plan === "search-copy-music" && item.capabilityId === "audio.music.control"));
  assert.deepEqual(first.outcomes.map(item => item.status), ["COMPLETED", "COMPLETED", "COMPLETED"]);
  assert.deepEqual(second.outcomes.map(item => item.status), ["COMPLETED", "COMPLETED", "COMPLETED"]);

  const { runAssistantTurn } = await jiti.import("../src/lib/assistant/provider.ts");
  const validBatchTitle = `skar-provider-batch-${randomUUID().slice(0, 8)}`;
  const realFetch = globalThis.fetch;
  let fetchIndex = 0;
  globalThis.fetch = async (_url, init) => {
    fetchIndex++;
    const body = JSON.parse(init.body);
    assert.equal(body.stream, false);
    const completion = fetchIndex === 1 ? { choices: [{ message: { content: null, tool_calls: [
      { id: "create-1", type: "function", function: { name: "create_task", arguments: JSON.stringify({ title: validBatchTitle, type: "DAILY", tier: "B" }) } },
      { id: "search-1", type: "function", function: { name: "search_tasks", arguments: JSON.stringify({ query: validBatchTitle, list: "all", status: "open" }) } },
    ] } }] } : { choices: [{ message: { content: "Created the task and confirmed it is in your task list." } }] };
    return new Response(JSON.stringify(completion), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    const response = await runAssistantTurn(user.id, "Create this task and confirm it appears: " + validBatchTitle,
      { screen: "overview", timeZone: "UTC", activeDate: new Date().toISOString() }, [],
      { apiKey: "synthetic-only", model: "synthetic-tool-model" }, undefined, randomUUID());
    assert.equal(response.issue, undefined);
    assert.deepEqual(response.toolResults.filter(item => item.tool !== "get_scene").map(item => item.tool), ["create_task", "search_tasks"]);
    assert.equal(await db.task.count({ where: { userId: user.id, title: validBatchTitle } }), 1,
      "Production provider dispatch persisted its direct task action through the shared plan executor.");
  } finally { globalThis.fetch = realFetch; }

  const rejectedTitle = `skar-provider-invalid-${randomUUID().slice(0, 8)}`;
  globalThis.fetch = async () => new Response(JSON.stringify({ choices: [{ message: { content: null, tool_calls: [
    { id: "create-before-invalid", type: "function", function: { name: "create_task", arguments: JSON.stringify({ title: rejectedTitle }) } },
    { id: "invalid-update", type: "function", function: { name: "update_task", arguments: JSON.stringify({ title: "Missing task identifier" }) } },
  ] } }] }), { status: 200, headers: { "Content-Type": "application/json" } });
  try {
    const response = await runAssistantTurn(user.id, "Create then update a task", { screen: "overview", timeZone: "UTC" }, [],
      { apiKey: "synthetic-only", model: "synthetic-tool-model" }, undefined, randomUUID());
    assert.equal(response.issue, "invalid-action-plan");
    assert.equal(await db.task.count({ where: { userId: user.id, title: rejectedTitle } }), 0,
      "The provider validates every returned action before the first database write.");
  } finally { globalThis.fetch = realFetch; }

  console.log("Verified two three-step plans through one executor with PostgreSQL state assertions and simulated device receipts; live provider batches also use whole-batch prevalidation before dispatch.");
} finally {
  await db.user.delete({ where: { id: user.id } });
  await db.$disconnect();
  await pool.end();
}
