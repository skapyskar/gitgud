// Run against a disposable Next server and a migrated local gitgud_test database.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright-core";
import { build } from "esbuild";
import { Pool } from "pg";

const url = new URL(process.env.GITGUD_TEST_ORIGIN);
const database = new URL(process.env.GITGUD_TEST_DATABASE_URL);
assert.ok(["127.0.0.1", "localhost"].includes(url.hostname));
assert.ok(["127.0.0.1", "localhost"].includes(database.hostname) && database.pathname === "/gitgud_test");
const pool = new Pool({ connectionString: database.href });
const script = await build({ stdin: { contents: `
  import * as api from "./src/app/dashboard/components/taskApi";
  import * as sync from "./src/lib/offline/syncEngine";
  import * as db from "./src/lib/offline/db";
  Object.assign(window, {api, sync, db});`, resolveDir: process.cwd() },
  define: { "process.env.NEXT_PUBLIC_OFFLINE_WARNING_MINUTES": "undefined" },
  bundle: true, write: false, platform: "browser" });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? "/usr/bin/chromium" });
const web = await browser.newContext({ baseURL: url.origin });
const phone = await browser.newContext({ baseURL: url.origin });
const username = "qa" + randomUUID().replaceAll("-", "").slice(0, 12);
const password = randomUUID() + "1aZ!";
try {
  const signup = await web.request.post("/api/auth/signup", { data: { username, password } });
  assert.equal(signup.status(), 200);
  const login = await phone.request.post("/api/auth/credentials-login", { data: { username, password } });
  assert.equal(login.status(), 200);
  const { userId } = await login.json();
  const headers = { "X-GitGud-Account": userId };
  const create = await web.request.post("/api/tasks/create", { data: {
    title: "Release gate", type: "DAILY", tier: "A", frequency: 2, scheduledDate: new Date().toISOString(),
  } });
  assert.equal(create.status(), 200);
  const id = (await create.json()).task.id;
  await phone.route("**/test-client", route => route.fulfill({ contentType: "text/html", body: "<body></body>" }));
  const page = await phone.newPage();
  async function openClient() {
    await page.goto("/test-client");
    await page.addScriptTag({ content: script.outputFiles[0].text });
    await page.evaluate(uid => api.setActiveOfflineUserId(uid), userId);
  }
  await openClient();
  const sync = () => page.evaluate(uid => window.sync.synchronizeNow(uid), userId);
  const snapshot = () => page.evaluate(uid => window.sync.getOfflineSnapshot(uid), userId);
  await sync();
  assert.equal((await snapshot()).tasks[0].id, id);
  await phone.setOffline(true);
  await page.evaluate(id => api.completeTask({ taskId: id }), id);
  await openClient();
  assert.equal((await snapshot()).tasks[0].completedFrequency, 1);
  assert.equal((await snapshot()).tasks[0]._pendingLocal, true);
  await phone.setOffline(false);
  const mutationIds = [];
  await phone.route("**/api/sync/push", async route => {
    mutationIds.push(route.request().postDataJSON().mutations[0].clientMutationId);
    if (mutationIds.length > 1) return route.continue();
    const committed = await route.fetch();
    assert.equal((await committed.json()).results[0].status, "APPLIED");
    await route.abort("failed");
  });
  await assert.rejects(sync());
  assert.equal((await snapshot()).tasks[0]._pendingLocal, true);
  const waitUntil = await page.evaluate(async uid => (await db.getOutbox(uid))[0].nextRetryAt, userId);
  assert.ok(waitUntil > Date.now());
  await new Promise(resolve => setTimeout(resolve, waitUntil - Date.now() + 20));
  await sync();
  assert.equal(mutationIds.length, 2);
  assert.equal(mutationIds[0], mutationIds[1]);
  await phone.unroute("**/api/sync/push");
  const authoritative = await (await web.request.get("/api/sync/pull", { headers })).json();
  assert.equal(authoritative.tasks[0].completedFrequency, 1);
  assert.equal(authoritative.user.xp, 30);
  assert.equal(authoritative.user.coins, 3);
  assert.equal(authoritative.user.streakDays, 1);
  assert.equal(authoritative.dayLogs[0].tasksDone, 0);
  assert.equal(authoritative.dayLogs[0].totalXP, 30);
  assert.deepEqual((await snapshot()).tasks[0], authoritative.tasks[0]);
  await phone.setOffline(true);
  await page.evaluate(id => api.updateTask({ taskId: id, title: "Offline title" }), id);
  const edited = await web.request.patch("/api/tasks/update", { data: { taskId: id, title: "Web title",
    expectedVersion: authoritative.tasks[0].version } });
  assert.equal(edited.status(), 200);
  await phone.setOffline(false);
  const conflict = await sync();
  assert.equal(conflict.conflicts.length, 1);
  await page.evaluate(([uid, mid]) => window.sync.resolveConflict(uid, mid, "keep_server"),
    [userId, conflict.conflicts[0].clientMutationId]);
  assert.equal((await snapshot()).tasks[0].title, "Web title");
  await phone.setOffline(true);
  await page.evaluate(id => api.deleteTask(id), id);
  await openClient();
  await page.evaluate(([uid, data]) => window.sync.hydrateLocalSnapshot(uid, data), [userId, authoritative]);
  assert.equal((await snapshot()).tasks.length, 0);
  await phone.setOffline(false);
  await sync();
  const deleted = await (await web.request.get("/api/sync/pull", { headers })).json();
  assert.deepEqual(deleted.deletedTaskIds, [id]);
  assert.equal(deleted.user.xp, 0);
  assert.equal(deleted.user.coins, 0);
  // Stop after a committed page, write another task from web and resume at the saved revision.
  const createPagedTask = async title => {
    const result = await web.request.post("/api/tasks/create", { data: { title, type: "BACKLOG" } });
    assert.equal(result.status(), 200);
    return (await result.json()).task.id;
  };
  const first = await createPagedTask("First page");
  const second = await createPagedTask("Second page");
  let pageRequests = 0;
  await phone.route("**/api/sync/pull?*", async route => {
    ++pageRequests;
    if (pageRequests === 2) return route.abort("failed");
    const requestUrl = new URL(route.request().url());
    requestUrl.searchParams.set("limit", "1");
    return route.continue({ url: requestUrl.href });
  });
  await assert.rejects(sync());
  assert.deepEqual((await snapshot()).tasks.map(t => t.id), [first]);
  const third = await createPagedTask("Write during pagination");
  await sync();
  assert.deepEqual(new Set((await snapshot()).tasks.map(t => t.id)), new Set([first, second, third]));
  await phone.unroute("**/api/sync/pull?*");
  await page.evaluate(async uid => {
    let failed = false;
    try {
      await db.localTransaction(uid, ["meta"], "readwrite", tx => {
        const req = tx.objectStore("meta").put({ key: "abort-test", value: true });
        req.onsuccess = () => tx.abort();
        return () => true;
      });
    } catch { failed = true; }
    if (!failed || await db.getMeta(uid, "abort-test") !== null) throw new Error("Transaction abort lost");
  }, userId);
  console.log("Chromium and authenticated HTTP verified partial progress, reload, lost response, rewards, conflict, deletion and IDB abort");
} finally {
  await browser.close();
  await pool.query('DELETE FROM "User" WHERE username = $1', [username]);
  await pool.end();
}
