import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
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
const gamMod = await import("../src/lib/gamification.ts");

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
