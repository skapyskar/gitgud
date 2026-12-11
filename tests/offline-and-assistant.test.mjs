import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const candidate = fileURLToPath(new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url));
      if (existsSync(candidate)) return nextResolve(candidate);
    }
    if (specifier.startsWith(".") && !specifier.endsWith(".ts") && !specifier.endsWith(".js") && context.parentURL) {
      const candidate = fileURLToPath(new URL(`${specifier}.ts`, context.parentURL));
      if (existsSync(candidate)) {
        return nextResolve(`${specifier}.ts`, context);
      }
    }
    return nextResolve(specifier, context);
  },
});

// In-memory IndexedDB polyfill for testing src/lib/offline/db.ts & syncEngine.ts
function installMockIndexedDB() {
  const databases = new Map();

  function makeReq(executor) {
    const req = { result: undefined, error: null, onsuccess: null, onerror: null, onupgradeneeded: null, onblocked: null };
    queueMicrotask(() => executor(req));
    return req;
  }

  globalThis.indexedDB = {
    open(name) {
      return makeReq((req) => {
        let stores = databases.get(name);
        const isNew = !stores;
        if (!stores) {
          stores = new Map();
          databases.set(name, stores);
        }
        const db = {
          objectStoreNames: { contains: (s) => stores.has(s) },
          createObjectStore(s, opts) {
            stores.set(s, { keyPath: opts?.keyPath ?? "id", map: new Map() });
          },
          transaction() {
            const tx = {
              oncomplete: null,
              onerror: null,
              objectStore(s) {
                const st = stores.get(s);
                return {
                  put(val) {
                    return makeReq((r) => {
                      st.map.set(val[st.keyPath], structuredClone(val));
                      r.result = val[st.keyPath];
                      r.onsuccess?.();
                      queueMicrotask(() => tx.oncomplete?.());
                    });
                  },
                  delete(key) {
                    return makeReq((r) => {
                      st.map.delete(key);
                      r.onsuccess?.();
                      queueMicrotask(() => tx.oncomplete?.());
                    });
                  },
                  get(key) {
                    return makeReq((r) => {
                      r.result = structuredClone(st.map.get(key));
                      r.onsuccess?.();
                      queueMicrotask(() => tx.oncomplete?.());
                    });
                  },
                  getAll() {
                    return makeReq((r) => {
                      r.result = Array.from(st.map.values()).map((v) => structuredClone(v));
                      r.onsuccess?.();
                      queueMicrotask(() => tx.oncomplete?.());
                    });
                  },
                };
              },
            };
            return tx;
          },
          close() {},
        };
        req.result = db;
        if (isNew) req.onupgradeneeded?.();
        req.onsuccess?.();
      });
    },
    deleteDatabase(name) {
      return makeReq((req) => {
        databases.delete(name);
        req.onsuccess?.();
      });
    },
  };
  return databases;
}

installMockIndexedDB();

const dbMod = await import("../src/lib/offline/db.ts");
const syncMod = await import("../src/lib/offline/syncEngine.ts");
const taskApi = await import("../src/app/dashboard/components/taskApi.ts");
const gamMod = await import("../src/lib/gamification.ts");
const mutationOutcome = await import("../src/lib/assistant/mutationOutcome.ts");

test("local assistant distinguishes queued task changes from failed or unsynced outcomes", () => {
  assert.equal(mutationOutcome.describeLocalMutation({ success: true, syncState: "queued" }, "Task completed.", "Sync needs attention."),
    "Task completed. It’s saved on this device and queued to sync.");
  assert.equal(mutationOutcome.describeLocalMutation({ success: true }, "Task completed.", "Sync needs attention."), "Task completed.");
  assert.equal(mutationOutcome.describeLocalMutation({ success: true, syncState: "conflict" }, "Task completed.", "Sync needs attention."),
    "Sync needs attention.");
  assert.equal(mutationOutcome.describeLocalMutation(null, "Task completed.", "Sync needs attention."), "Sync needs attention.");
});

test("offline enqueue persists task locally, survives simulated restart, and clears on account logout", async () => {
  const userA = "user_a";
  const userB = "user_b";
  await dbMod.clearAccountData(userA);
  await dbMod.clearAccountData(userB);

  await syncMod.enqueueOfflineMutation(userA, "CREATE_TASK", "TASK", "local_1", {
    id: "local_1",
    title: "Finish DBMS assignment",
    type: "BACKLOG",
    tier: "A",
  });
  await syncMod.enqueueOfflineMutation(userB, "CREATE_TASK", "TASK", "local_2", {
    id: "local_2",
    title: "User B private task",
    type: "DAILY",
    tier: "B",
  });

  const snapA = await syncMod.getOfflineSnapshot(userA);
  assert.equal(snapA.tasks.length, 1);
  assert.equal(snapA.tasks[0].title, "Finish DBMS assignment");

  const statusA = await syncMod.getSyncStatus(userA);
  assert.equal(statusA.pendingCount, 1);

  // Account isolation: clearing userA must not affect userB
  await dbMod.clearAccountData(userA);
  const snapAAfter = await syncMod.getOfflineSnapshot(userA);
  const snapBAfter = await syncMod.getOfflineSnapshot(userB);
  assert.equal(snapAAfter.tasks.length, 0);
  assert.equal(snapBAfter.tasks.length, 1);
  assert.equal(snapBAfter.tasks[0].title, "User B private task");
});

test("compound offline task creation enqueues every validated record together with ordered stable receipts", async () => {
  const userId = "compound_user";
  await dbMod.clearAccountData(userId);
  const items = [
    { id: "local_habit", payload: { title: "Reading", type: "WEEKLY", repeatDays: "1,3,5" } },
    { id: "local_backlog", payload: { title: "Buy a notebook", type: "BACKLOG" } },
  ];
  const rows = await syncMod.enqueueOfflineTaskCreations(userId, items);
  assert.equal(rows.length, 2);
  assert.ok(rows[0].createdAt < rows[1].createdAt);
  assert.deepEqual(rows.map(row => row.payload.title), ["Reading", "Buy a notebook"]);
  assert.equal(new Set(rows.map(row => row.clientMutationId)).size, 2);
  const snapshot = await syncMod.getOfflineSnapshot(userId);
  assert.deepEqual(snapshot.tasks.map(task => task.title), ["Reading", "Buy a notebook"]);
  assert.equal((await syncMod.getSyncStatus(userId)).pendingCount, 2);
});

test("offline compound metadata updates validate together and project all changes from the outbox", async () => {
  const userId = "compound_update_user";
  await dbMod.clearAccountData(userId);
  await syncMod.hydrateLocalSnapshot(userId, { userProfile: { id: userId }, tasks: [
    { id: "task-a", title: "Compiler revision", type: "BACKLOG", tier: "C", version: 3, isCompleted: false },
    { id: "task-b", title: "DBMS notes", type: "DAILY", tier: "B", version: 4, isCompleted: false },
  ] });
  const mutations = await syncMod.enqueueOfflineTaskMutations(userId, [
    { operation: "UPDATE_TASK", entityId: "task-a", payload: { expectedVersion: 3, tier: "A" } },
    { operation: "UPDATE_TASK", entityId: "task-b", payload: { expectedVersion: 4, title: "Review query plans" } },
  ]);
  assert.equal(mutations.length, 2);
  assert.ok(mutations[0].createdAt < mutations[1].createdAt);
  const snapshot = await syncMod.getOfflineSnapshot(userId);
  assert.deepEqual(snapshot.tasks.map(task => [task.id, task.title, task.tier]), [
    ["task-a", "Compiler revision", "A"], ["task-b", "Review query plans", "B"],
  ]);
  const before = await dbMod.getOutbox(userId);
  await assert.rejects(() => syncMod.enqueueOfflineTaskMutations(userId, [
    { operation: "UPDATE_TASK", entityId: "task-a", payload: { tier: "S" } },
    { operation: "DELETE_TASK", entityId: "task-b", payload: {} },
  ]), /invalid compound task update/i);
  assert.equal((await dbMod.getOutbox(userId)).length, before.length);
});

test("mixed offline task batch queues creates and versioned updates atomically", async () => {
  const userId = "mixed_compound_user";
  await dbMod.clearAccountData(userId);
  await syncMod.hydrateLocalSnapshot(userId, { userProfile: { id: userId }, tasks: [
    { id: "existing-task", title: "Compiler revision", type: "BACKLOG", tier: "C", version: 2, isCompleted: false },
  ] });
  const rows = await syncMod.enqueueOfflineTaskBatch(userId, [
    { operation: "CREATE_TASK", entityId: "local-reading", payload: { id: "local-reading", title: "Read chapter 7", type: "BACKLOG" } },
    { operation: "UPDATE_TASK", entityId: "existing-task", payload: { expectedVersion: 2, tier: "A" } },
  ]);
  assert.deepEqual(rows.map(row => row.operation), ["CREATE_TASK", "UPDATE_TASK"]);
  assert.ok(rows[0].createdAt < rows[1].createdAt);
  const snapshot = await syncMod.getOfflineSnapshot(userId);
  assert.deepEqual(snapshot.tasks.map(task => [task.id, task.title, task.tier]), [
    ["existing-task", "Compiler revision", "A"], ["local-reading", "Read chapter 7", "C"],
  ]);
  const before = await dbMod.getOutbox(userId);
  await assert.rejects(() => syncMod.enqueueOfflineTaskBatch(userId, [
    { operation: "CREATE_TASK", entityId: "local-not-queued", payload: { id: "local-not-queued", title: "Another item", type: "BACKLOG" } },
    { operation: "UPDATE_TASK", entityId: "existing-task", payload: { tier: "invalid" } },
  ]), /invalid compound task batch/i);
  assert.equal((await dbMod.getOutbox(userId)).length, before.length);
});

test("task API validates mixed creation and update against the active account before enqueue", async () => {
  const userId = "mixed_task_api_user";
  await dbMod.clearAccountData(userId);
  await syncMod.hydrateLocalSnapshot(userId, { userProfile: { id: userId }, tasks: [
    { id: "api-existing", title: "Compiler revision", type: "BACKLOG", tier: "C", version: 5, isCompleted: false },
  ] });
  taskApi.setActiveOfflineUserId(userId);
  const before = await dbMod.getOutbox(userId);
  assert.equal(await taskApi.createAndUpdateTasks([{ title: "Read chapter 7", type: "BACKLOG" }], [
    { taskId: "api-existing", expectedVersion: 4, tier: "A" },
  ]), null);
  assert.equal((await dbMod.getOutbox(userId)).length, before.length);
  const result = await taskApi.createAndUpdateTasks([{ title: "Read chapter 7", type: "BACKLOG" }], [
    { taskId: "api-existing", expectedVersion: 5, tier: "A" },
  ]);
  assert.equal(result.syncState, "queued");
  assert.equal(result.taskIds.length, 2);
  const snapshot = await syncMod.getOfflineSnapshot(userId);
  assert.equal(snapshot.tasks.find(task => task.id === "api-existing").tier, "A");
  assert.equal(snapshot.tasks.find(task => task.title === "Read chapter 7").type, "BACKLOG");
  taskApi.setActiveOfflineUserId(null);
});

test("offline task projection keeps a skipped habit occurrence incomplete and can restore it", () => {
  const template = { id: "habit-1", title: "Gym", type: "WEEKLY", repeatDays: "1,3,5", tier: "A",
    isCompleted: false, completedFrequency: 0, version: 4 };
  const skipped = syncMod.projectTasks([template], [{ operation: "SKIP_HABIT_OCCURRENCE", entityId: "habit-1",
    payload: { instanceId: "local_occurrence", scheduledDate: "2026-12-06T00:00:00.000Z" }, createdAt: Date.now() }], "user-1");
  const occurrence = skipped.find(task => task.id === "local_occurrence");
  assert.equal(occurrence.templateId, template.id);
  assert.equal(occurrence.isSkipped, true);
  assert.equal(occurrence.isCompleted, false);
  assert.equal(occurrence.completedFrequency, 0);
  const restored = syncMod.projectTasks(skipped, [{ operation: "RESTORE_HABIT_OCCURRENCE", entityId: "habit-1",
    payload: { instanceId: "local_occurrence", scheduledDate: "2026-12-06T00:00:00.000Z" }, createdAt: Date.now() }], "user-1");
  assert.equal(restored.find(task => task.id === "local_occurrence").isSkipped, false);
  assert.equal(restored.find(task => task.id === template.id).repeatDays, "1,3,5");
});

test("offline habit exceptions keep the selected future day and preserve occurrence state", () => {
  const template = { id: "habit-2", title: "Read", type: "WEEKLY", repeatDays: "0,6", tier: "B", version: 1 };
  const scheduledDate = "2026-12-13";
  const skipped = syncMod.projectTasks([template], [{ operation: "SKIP_HABIT_OCCURRENCE", entityId: template.id,
    payload: { instanceId: "local_sunday", scheduledDate }, createdAt: Date.now() }], "user-1");
  const occurrence = skipped.find(task => task.id === "local_sunday");
  assert.equal(occurrence.scheduledDate.slice(0, 10), scheduledDate);
  assert.equal(occurrence.isSkipped, true);
  const existingCompleted = { ...occurrence, isSkipped: true, isCompleted: true, completedFrequency: 1 };
  const restored = syncMod.projectTasks([template, existingCompleted], [{ operation: "RESTORE_HABIT_OCCURRENCE", entityId: template.id,
    payload: { instanceId: "local_sunday", scheduledDate }, createdAt: Date.now() }], "user-1");
  const restoredOccurrence = restored.find(task => task.id === "local_sunday");
  assert.equal(restoredOccurrence.scheduledDate.slice(0, 10), scheduledDate);
  assert.equal(restoredOccurrence.isSkipped, false);
  assert.equal(restoredOccurrence.isCompleted, true);
  assert.equal(restoredOccurrence.completedFrequency, 1);
});

test("synchronizeNow coalesces concurrent calls, handles conflicts, and applies tombstones", async () => {
  const userId = "user_sync";
  await dbMod.clearAccountData(userId);
  await dbMod.putTasks(userId, [{ id: "t_deleted", title: "Old task", type: "DAILY", tier: "C", version: 1 }]);
  await syncMod.enqueueOfflineMutation(userId, "UPDATE_TASK", "TASK", "t_conflict", {
    taskId: "t_conflict",
    title: "Local edited title",
    expectedVersion: 1,
  });

  let pushCalls = 0;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith("/api/sync/push")) {
      pushCalls++;
      const body = JSON.parse(init.body);
      return new Response(
        JSON.stringify({
          success: true,
          serverTime: new Date().toISOString(),
          results: body.mutations.map((m) => ({
            clientMutationId: m.clientMutationId,
            status: "CONFLICT",
            data: { serverTask: { id: "t_conflict", title: "Server edited title", version: 2 } },
            error: "Version conflict",
          })),
        }),
        { status: 200 }
      );
    }
    return new Response(
      JSON.stringify({
        success: true,
        serverTime: new Date().toISOString(),
        hasMore: false,
        tasks: [],
        deletedTaskIds: ["t_deleted"],
      }),
      { status: 200 }
    );
  };

  try {
    // Concurrent sync calls should coalesce via inFlightSyncs lock
    const [s1, s2] = await Promise.all([syncMod.synchronizeNow(userId), syncMod.synchronizeNow(userId)]);
    assert.equal(pushCalls, 1);
    assert.equal(s1.state, "conflict");
    assert.equal(s2.conflicts.length, 1);

    // Tombstone deleted t_deleted from local IndexedDB
    const localTasks = await dbMod.getLocalTasks(userId);
    assert.equal(localTasks.some((t) => t.id === "t_deleted"), false);

    // Conflict must remain in outbox until explicitly resolved
    const outboxBefore = await dbMod.getOutbox(userId);
    assert.equal(outboxBefore.length, 1);

    // Resolving with keep_server stores serverTask and clears conflict
    const resolved = await syncMod.resolveConflict(userId, outboxBefore[0].clientMutationId, "keep_server");
    assert.equal(resolved.state, "synced");
    assert.equal(resolved.conflicts.length, 0);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("sync persists the independent shared cursor and invalidates shared views only on server changes", async () => {
  const userId = "shared_cursor_user";
  await dbMod.clearAccountData(userId);
  const originalFetch = globalThis.fetch;
  const originalWindow = globalThis.window;
  const events = [];
  globalThis.window = { dispatchEvent: event => { events.push(event); return true; } };
  const requested = [];
  globalThis.fetch = async url => {
    requested.push(new URL(String(url), "http://localhost").searchParams);
    return new Response(JSON.stringify({
      success: true, serverTime: new Date().toISOString(), hasMore: false,
      nextCursor: "0", sharedCursor: "7", sharedChanged: true, sharedKinds: ["AssistantMemory"], sharedSnapshotIncluded: true,
      tasks: [], deletedTaskIds: [],
    }), { status: 200 });
  };
  try {
    await syncMod.synchronizeNow(userId);
    assert.equal(requested[0].get("after"), "0");
    assert.equal(requested[0].get("sharedAfter"), "0");
    assert.equal(requested[0].get("sharedBootstrap"), "1");
    assert.equal(await dbMod.getMeta(userId, "sharedChangeCursor"), "7");
    const invalidation = events.find(event => event.type === "gitgud:shared-state-invalidated");
    assert.deepEqual(invalidation.detail.kinds, ["AssistantMemory"]);

    events.length = 0;
    requested.length = 0;
    globalThis.fetch = async url => {
      requested.push(new URL(String(url), "http://localhost").searchParams);
      return new Response(JSON.stringify({
        success: true, serverTime: new Date().toISOString(), hasMore: false,
        nextCursor: "0", sharedCursor: "7", sharedChanged: false, sharedKinds: [], sharedSnapshotIncluded: false,
        tasks: [], deletedTaskIds: [],
      }), { status: 200 });
    };
    await syncMod.synchronizeNow(userId);
    assert.equal(requested[0].get("sharedAfter"), "7");
    assert.equal(requested[0].get("sharedBootstrap"), "0");
    assert.ok(!events.some(event => event.type === "gitgud:shared-state-invalidated"));
  } finally {
    globalThis.fetch = originalFetch;
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  }
});

test("Realtime invalidation during a single-flight pull schedules one authoritative catch-up pull", async () => {
  const userId = "shared_cursor_race_user";
  await dbMod.clearAccountData(userId);
  const originalFetch = globalThis.fetch;
  let releaseFirstPull;
  let markFirstPullStarted;
  const firstPullStarted = new Promise(resolve => { markFirstPullStarted = resolve; });
  const firstPullGate = new Promise(resolve => { releaseFirstPull = resolve; });
  const queries = [];
  globalThis.fetch = async url => {
    const params = new URL(String(url), "http://localhost").searchParams;
    queries.push(params);
    if (queries.length === 1) {
      markFirstPullStarted();
      await firstPullGate;
      return new Response(JSON.stringify({ success: true, serverTime: new Date().toISOString(), hasMore: false,
        nextCursor: "0", sharedCursor: "1", sharedChanged: false, sharedSnapshotIncluded: true,
        tasks: [], deletedTaskIds: [] }), { status: 200 });
    }
    return new Response(JSON.stringify({ success: true, serverTime: new Date().toISOString(), hasMore: false,
      nextCursor: "0", sharedCursor: "2", sharedChanged: true, sharedSnapshotIncluded: false,
      tasks: [], deletedTaskIds: [] }), { status: 200 });
  };
  try {
    const first = syncMod.synchronizeNow(userId);
    await firstPullStarted;
    const invalidation = syncMod.synchronizeNow(userId, true);
    assert.equal(invalidation, first);
    releaseFirstPull();
    await Promise.all([first, invalidation]);
    assert.equal(queries.length, 2);
    assert.equal(queries[1].get("sharedAfter"), "1");
    assert.equal(await dbMod.getMeta(userId, "sharedChangeCursor"), "2");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("computeBackoffMs increases with retries", () => {
  const b0 = syncMod.computeBackoffMs(0);
  const b4 = syncMod.computeBackoffMs(4);
  assert.ok(b0 >= 1000 && b0 < 2000);
  assert.ok(b4 >= 16000 && b4 < 17000);
});

test("gamification computeTaskReward applies diminishing returns, streak, duration, and weekly bonus", () => {
  const normal = gamMod.computeTaskReward({
    tier: "S",
    tierCountToday: 0,
    streakDays: 7,
    fraction: 0.5,
    durationMet: true,
    isWeekly: true,
  });
  // S base=100 * 0.5 = 50 * 1.3 (7d streak) = 65 * 1.25 (duration) = 81.25 + 5 (weekly*0.5) = 86
  assert.equal(normal.totalXP, 86);
  assert.equal(normal.coins, 8);

  const diminished = gamMod.computeTaskReward({
    tier: "C",
    tierCountToday: 10,
    streakDays: 1,
    fraction: 1,
    durationMet: false,
    isWeekly: false,
  });
  // C base=10 * 0.1 = 1 XP
  assert.equal(diminished.totalXP, 1);
});

test("offline progress summary includes rank and coins and labels stale cached totals", () => {
  assert.equal(gamMod.formatProgressSummary({ xp: 500, coins: 50, streakDays: 3, synced: true }),
    "Your last synced totals: level 2 · Script Kiddie, 500 XP, 50 coins, and a 3-day streak. 1500 XP to the next level.");
  assert.match(gamMod.formatProgressSummary({ xp: 10, coins: 1, streakDays: 0, synced: false }), /changes waiting to sync/);
});
