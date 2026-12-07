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
const user = await db.user.create({ data: { email: `${randomUUID()}@example.invalid` } });
globalThis.routineTestUser = user;
let otherUser;
try {
  const { GET, PATCH, POST, PUT, DELETE } = await jiti.import("../src/app/api/assistant/memory/route.ts");
  const { parsePreferenceCommand } = await jiti.import("../src/lib/assistant/memoryPolicy.ts");
  const request = (method, body, account = user.id) => new Request("http://localhost/api/assistant/memory", {
    method, headers: { "Content-Type": "application/json", "X-GitGud-Account": account },
    ...(body && { body: JSON.stringify(body) }),
  });
  const get = async () => GET(request("GET"));
  const call = async (handler, method, body, account) => handler(request(method, body, account));

  let response = await get();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { enabled: false, memories: [] });
  response = await call(POST, "POST", { content: "I study after 10 AM", scope: "schedule" });
  assert.equal(response.status, 409, "Preference persistence is blocked while memory consent is disabled.");
  assert.equal(await db.assistantMemory.count({ where: { userId: user.id } }), 0);

  response = await call(PATCH, "PATCH", { enabled: true });
  assert.equal((await response.json()).enabled, true);
  response = await call(POST, "POST", { content: "I study after 10 AM", scope: "schedule" });
  assert.equal(response.status, 201);
  const saved = (await response.json()).memory;
  assert.equal(await db.assistantMemory.count({ where: { userId: user.id, content: "I study after 10 AM", scope: "schedule" } }), 1);

  assert.deepEqual(parsePreferenceCommand("What do you remember about my preferences?"), { kind: "read" });
  response = await get();
  assert.deepEqual((await response.json()).memories.map(item => item.content), ["I study after 10 AM"]);
  const command = parsePreferenceCommand('Change preference "I study after 10 AM" to "I study after 9 AM"');
  assert.equal(command.kind, "update");
  response = await call(PUT, "PUT", { id: saved.id, content: command.content, scope: "schedule" });
  assert.equal((await response.json()).memory.content, "I study after 9 AM");
  assert.equal(await db.assistantMemory.count({ where: { id: saved.id, userId: user.id, content: "I study after 9 AM" } }), 1);

  otherUser = await db.user.create({ data: { email: `${randomUUID()}@example.invalid` } });
  await db.assistantSettings.create({ data: { userId: otherUser.id, memoryEnabled: true, onlineEnabled: false } });
  const otherMemory = await db.assistantMemory.create({ data: { userId: otherUser.id, content: "Other account preference", kind: "preference" } });
  response = await call(PUT, "PUT", { id: otherMemory.id, content: "Changed by wrong account" });
  assert.equal(response.status, 404);
  assert.equal((await db.assistantMemory.findUniqueOrThrow({ where: { id: otherMemory.id } })).content, "Other account preference");

  const removal = parsePreferenceCommand("Forget that preference");
  assert.equal(removal.kind, "remove");
  response = await call(DELETE, "DELETE", { id: saved.id });
  assert.deepEqual(await response.json(), { deleted: true });
  assert.equal(await db.assistantMemory.count({ where: { id: saved.id, userId: user.id } }), 0);
  response = await call(DELETE, "DELETE", { id: saved.id });
  assert.equal(response.status, 404, "Deletion only claims success when a preference row was actually removed.");
  assert.equal((await response.json()).deleted, undefined);

  response = await call(POST, "POST", { content: "I like quiet mornings", scope: "focus" });
  assert.equal(response.status, 201);
  const retainedMemoryId = (await response.json()).memory.id;
  await call(PATCH, "PATCH", { enabled: false });
  response = await get();
  assert.deepEqual((await response.json()).memories, [], "Disabled consent must not expose durable preferences to conversation retrieval.");
  assert.equal(await db.assistantMemory.count({ where: { id: retainedMemoryId, userId: user.id } }), 1,
    "Disabling memory suppresses use without silently deleting the user's saved preference.");
  response = await call(POST, "POST", { content: "I prefer a quiet workspace" });
  assert.equal(response.status, 409);
  assert.equal(await db.assistantMemory.count({ where: { userId: user.id } }), 1,
    "Turning consent off prevents new durable preferences while preserving already-saved rows.");
  console.log("Verified conversational preference lookup/update/removal, consent gating, persisted state and account isolation");
} finally {
  if (otherUser) await db.user.delete({ where: { id: otherUser.id } });
  await db.user.delete({ where: { id: user.id } });
  await db.$disconnect();
  await pool.end();
}
