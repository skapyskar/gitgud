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

try {
  const { GET } = await jiti.import("../src/app/api/assistant/receipt/route.ts");
  const requestId = randomUUID();
  await db.assistantActionLog.create({ data: { userId: user.id, requestId, toolName: "pending_approval",
    argsJson: { changes: [{ kind: "update", title: "Skar test: reading", input: { tier: "S" } }] } } });
  await db.assistantActionLog.create({ data: { userId: user.id, requestId, toolName: "approved",
    argsJson: { changes: [{ kind: "update", taskId: "must-not-leak", title: "Skar test: reading",
      input: { taskId: "must-not-leak", tier: "S", userId: "private" } }] }, resultJson: { appliedCount: 1 } } });

  const req = { nextUrl: new URL(`http://localhost/api/assistant/receipt?requestId=${requestId}`),
    headers: new Headers({ "X-GitGud-Account": user.id }) };
  const response = await GET(req);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.confirmed, true);
  assert.equal(data.actions.length, 1, "Only the committed action appears; the pending proposal is not a receipt.");
  assert.deepEqual(data.actions[0].changes, [{ title: "Skar test: reading", kind: "update", fields: [{ field: "tier", value: "S" }] }]);
  assert.equal(JSON.stringify(data).includes("must-not-leak"), false);
  assert.equal(JSON.stringify(data).includes("private"), false);
  console.log("Verified authenticated receipt reports committed change fields, excludes pending proposals, and omits task/account IDs");
} finally {
  await db.user.delete({ where: { id: user.id } });
  await db.$disconnect();
  await pool.end();
}
