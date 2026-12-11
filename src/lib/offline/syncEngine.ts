"use client";

import { dayStart } from "../dates";
import { pasteScheduleConflict } from "../taskClipboard";
import {
  localTransaction,
  getMeta,
  getOutbox,
  putOutboxMutation,
  setMeta,
  type OutboxMutation,
} from "./db";

export type SyncState =
  | "synced"
  | "offline"
  | "pending"
  | "syncing"
  | "delayed_warning"
  | "conflict"
  | "error";

export interface SyncStatusSnapshot {
  state: SyncState;
  pendingCount: number;
  lastSyncAt: string | null;
  offlineSince: number | null;
  delayedWarning: boolean;
  conflicts: OutboxMutation[];
  lastError: string | null;
  applied?: Record<string, unknown>;
}

const DEFAULT_WARNING_MINUTES = 10;
const inFlightSyncs = new Map<string, Promise<SyncStatusSnapshot>>();
const syncRequestedAgain = new Set<string>();

export function getOfflineWarningMs(): number {
  const mins = Number(process.env.NEXT_PUBLIC_OFFLINE_WARNING_MINUTES ?? DEFAULT_WARNING_MINUTES);
  return (Number.isFinite(mins) && mins > 0 ? mins : DEFAULT_WARNING_MINUTES) * 60_000;
}

export function computeBackoffMs(retries: number): number {
  const base = Math.min(300_000, 1000 * Math.pow(2, Math.min(retries, 8)));
  const jitter = Math.floor(Math.random() * 500);
  return base + jitter;
}

export function generateMutationId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `mut_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function projectTasks(
  confirmed: Record<string, unknown>[], pending: OutboxMutation[], userId: string
) {
  const tasks = new Map(confirmed.map(task => [task.id, task]));
  for (const { operation, entityId, payload, createdAt, rejected } of pending) {
    if (!entityId) continue;
    const task = tasks.get(entityId);
    if (operation === "DELETE_TASK") tasks.delete(entityId);
    else if (operation === "SKIP_HABIT_OCCURRENCE" || operation === "RESTORE_HABIT_OCCURRENCE") {
      const instanceId = typeof payload.instanceId === "string" ? payload.instanceId : null;
      const template = tasks.get(entityId);
      if (instanceId && template) {
        const current = tasks.get(instanceId);
        const plannedDay = typeof payload.scheduledDate === "string"
          ? /^\d{4}-\d{2}-\d{2}$/.test(payload.scheduledDate)
            ? new Date(`${payload.scheduledDate}T12:00:00`)
            : new Date(payload.scheduledDate)
          : new Date(createdAt);
        const hasExistingOccurrence = !!current;
        tasks.set(instanceId, { ...template, ...current, id: instanceId, type: "DAILY", templateId: entityId,
          plannedDate: plannedDay.toISOString(), scheduledDate: plannedDay.toISOString(),
          isSkipped: operation === "SKIP_HABIT_OCCURRENCE",
          ...(!hasExistingOccurrence && { isCompleted: false, completedFrequency: 0 }),
          version: Number(current?.version ?? 0) + 1, _pendingLocal: true });
      }
    }
    else if (operation === "CREATE_TASK") {
      if (payload.pasteTimeZone && rejected) continue;
      const fields = { ...payload };
      delete fields.pasteTimeZone;
      tasks.set(entityId, { type: "DAILY", tier: "C", category: "LIFE", frequency: 1,
        plannedDate: payload.scheduledDate ?? new Date(createdAt).toISOString(),
        ...fields, id: entityId, userId, version: 1, completedFrequency: 0, isCompleted: false, _pendingLocal: true });
    } else if (task) {
      if (operation === "UPDATE_TASK") {
        const scheduled = payload.plannedDate !== undefined ? payload.plannedDate : payload.scheduledDate;
        tasks.set(entityId, { ...task, ...payload,
          ...(scheduled !== undefined && { scheduledDate: scheduled, plannedDate: scheduled ?? new Date(createdAt).toISOString() }),
          version: Number(task.version ?? 1) + 1, _pendingLocal: true });
      } else {
        const frequency = Number(task.frequency ?? 1);
        const delta = Number(payload.count ?? 1) * (operation === "COMPLETE_TASK" ? 1 : -1);
        const progress = Math.min(frequency, Math.max(0, Number(task.completedFrequency ?? 0) + delta));
        const optimistic = { ...task, version: Number(task.version ?? 1) + 1, completedFrequency: progress,
          isCompleted: progress >= frequency, completedAt: progress >= frequency ? new Date(createdAt).toISOString() : null, _pendingLocal: true };
        if (task.type === "WEEKLY" && typeof payload.instanceId === "string") {
          const date = dayStart(new Date(createdAt)).toISOString();
          tasks.set(payload.instanceId, { ...optimistic, id: payload.instanceId, version: 1,
            type: "DAILY", templateId: entityId, plannedDate: date, scheduledDate: date });
        } else tasks.set(entityId, optimistic);
      }
    }
  }
  return [...tasks.values()];
}

export async function enqueueOfflineMutation(
  userId: string,
  operation: OutboxMutation["operation"],
  entityType: "TASK",
  entityId: string | undefined,
  payload: Record<string, unknown>
): Promise<OutboxMutation> {
  const mut: OutboxMutation = {
    clientMutationId: generateMutationId(),
    operation,
    entityType,
    entityId,
    payload,
    createdAt: Date.now(),
    retries: 0,
  };
  const guardedPaste = operation === "CREATE_TASK" && typeof payload.pasteTimeZone === "string";
  const error = await localTransaction(userId, guardedPaste ? ["meta", "outbox", "tasks"] : ["meta", "outbox"], "readwrite", tx => {
    const meta = tx.objectStore("meta");
    const outbox = tx.objectStore("outbox");
    const sequence = meta.get("lastEnqueuedAt");
    const insert = () => {
      mut.createdAt = Math.max(mut.createdAt, Number(sequence.result?.value ?? 0) + 1);
      meta.put({ key: "lastEnqueuedAt", value: mut.createdAt });
      outbox.put(mut);
    };
    if (!guardedPaste) {
      sequence.onsuccess = insert;
      return () => null;
    }
    const confirmed = tx.objectStore("tasks").getAll();
    const pending = outbox.getAll();
    let conflict: string | null = null;
    pending.onsuccess = () => {
      const tasks = projectTasks(confirmed.result, (pending.result as OutboxMutation[]).sort((a, b) => a.createdAt - b.createdAt), userId);
      conflict = pasteScheduleConflict(payload, tasks);
      if (!conflict) insert();
    };
    return () => conflict;
  });
  if (error) throw new Error(error);
  const offlineSince = await getMeta<number>(userId, "offlineSince");
  if (!offlineSince) await setMeta(userId, "offlineSince", Date.now());
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("gitgud:sync-updated"));
  }
  return mut;
}

/** Enqueue a fully validated set of new tasks atomically in the local account outbox. */
export async function enqueueOfflineTaskCreations(userId: string, tasks: Array<{ id: string; payload: Record<string, unknown> }>): Promise<OutboxMutation[]> {
  return enqueueOfflineTaskBatch(userId, tasks.map(({ id, payload }) => ({ operation: "CREATE_TASK" as const,
    entityId: id, payload: { ...payload, id } })));
}

/** Atomically enqueue a bounded, fully validated set of account-scoped task metadata updates. */
export async function enqueueOfflineTaskMutations(userId: string, updates: Array<{
  operation: "UPDATE_TASK"; entityId: string; payload: Record<string, unknown>;
}>): Promise<OutboxMutation[]> {
  if (updates.some(update => update.operation !== "UPDATE_TASK")) throw new Error("Invalid compound task update.");
  return enqueueOfflineTaskBatch(userId, updates);
}

/** Atomically queue a bounded mixture of validated task creations and metadata updates. */
export async function enqueueOfflineTaskBatch(userId: string, operations: Array<{
  operation: "CREATE_TASK" | "UPDATE_TASK"; entityId: string; payload: Record<string, unknown>;
}>): Promise<OutboxMutation[]> {
  const validCreate = (operation: typeof operations[number]) => operation.operation === "CREATE_TASK" &&
    typeof operation.payload.title === "string" && !!operation.payload.title.trim() && operation.payload.title.length <= 200 &&
    operation.payload.id === operation.entityId && Object.keys(operation.payload).every(key =>
      ["id", "title", "type", "repeatDays", "scheduledDate"].includes(key)) &&
    [undefined, "DAILY", "WEEKLY", "BACKLOG"].includes(operation.payload.type as string | undefined) &&
    (operation.payload.repeatDays === undefined || typeof operation.payload.repeatDays === "string" &&
      /^(?:[0-6](?:,[0-6])*)$/.test(operation.payload.repeatDays)) &&
    (operation.payload.scheduledDate === undefined || typeof operation.payload.scheduledDate === "string" &&
      !Number.isNaN(Date.parse(operation.payload.scheduledDate)));
  const validUpdate = (operation: typeof operations[number]) => operation.operation === "UPDATE_TASK" &&
    Number.isSafeInteger(operation.payload.expectedVersion) &&
    Object.keys(operation.payload).every(key => ["expectedVersion", "title", "tier"].includes(key)) &&
    (operation.payload.title === undefined || typeof operation.payload.title === "string" &&
      !!operation.payload.title.trim() && operation.payload.title.length <= 200) &&
    (operation.payload.tier === undefined || ["S", "A", "B", "C"].includes(String(operation.payload.tier)));
  if (!userId || !operations.length || operations.length > 4 ||
    operations.some(operation => !operation.entityId.trim() ||
      !(validCreate(operation) || validUpdate(operation))) ||
    new Set(operations.map(operation => operation.entityId)).size !== operations.length) {
    throw new Error("Invalid compound task batch.");
  }
  const now = Date.now();
  const mutations: OutboxMutation[] = operations.map((operation, index) => ({
    clientMutationId: generateMutationId(), operation: operation.operation, entityType: "TASK", entityId: operation.entityId,
    payload: { ...operation.payload }, createdAt: now + index, retries: 0,
  }));
  await localTransaction(userId, ["meta", "outbox"], "readwrite", tx => {
    const meta = tx.objectStore("meta");
    const outbox = tx.objectStore("outbox");
    const sequence = meta.get("lastEnqueuedAt");
    sequence.onsuccess = () => {
      const first = Math.max(now, Number(sequence.result?.value ?? 0) + 1);
      mutations.forEach((mutation, index) => {
        mutation.createdAt = first + index;
        outbox.put(mutation);
      });
      meta.put({ key: "lastEnqueuedAt", value: first + mutations.length - 1 });
    };
    return () => undefined;
  });
  const offlineSince = await getMeta<number>(userId, "offlineSince");
  if (!offlineSince) await setMeta(userId, "offlineSince", now);
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("gitgud:sync-updated"));
  return mutations;
}

export async function hydrateLocalSnapshot(
  userId: string,
  data: {
    tasks?: Array<Record<string, unknown>>;
    dayLogs?: Array<Record<string, unknown>>;
    userProfile?: Record<string, unknown>;
    famSummary?: Record<string, unknown> | null;
  }
): Promise<void> {
  await localTransaction(userId, ["tasks", "dayLogs", "meta"], "readwrite", tx => {
    const tasks = tx.objectStore("tasks");
    const meta = tx.objectStore("meta");
    for (const task of data.tasks ?? []) {
      if (typeof task.id !== "string") continue;
      const current = tasks.get(task.id);
      const deleted = meta.get("deleted:" + task.id);
      deleted.onsuccess = () => {
        if (!deleted.result && (!current.result || current.result._pendingLocal ||
            Number(current.result.version) <= Number(task.version))) tasks.put(task);
      };
    }
    const cursor = meta.get("taskChangeCursor");
    cursor.onsuccess = () => {
      if (cursor.result) return;
      for (const log of data.dayLogs ?? []) tx.objectStore("dayLogs").put(log);
      if (data.userProfile) meta.put({ key: "userProfile", value: data.userProfile });
    };
    if (data.famSummary !== undefined) meta.put({ key: "famSummary", value: data.famSummary });
    return () => undefined;
  });
}

export function getOfflineSnapshot(userId: string) {
  return localTransaction(userId, ["tasks", "dayLogs", "meta", "outbox"], "readonly", tx => {
    const tasks = tx.objectStore("tasks").getAll();
    const logs = tx.objectStore("dayLogs").getAll();
    const pending = tx.objectStore("outbox").getAll();
    const profile = tx.objectStore("meta").get("userProfile");
    const fam = tx.objectStore("meta").get("famSummary");
    return () => ({
      tasks: projectTasks(tasks.result, (pending.result as OutboxMutation[]).sort((a,b) => a.createdAt - b.createdAt), userId),
      dayLogs: logs.result as Record<string, unknown>[],
      userProfile: profile.result?.value as Record<string, unknown> | undefined,
      famSummary: fam.result?.value as Record<string, unknown> | undefined,
    });
  });
}

export async function getSyncStatus(userId: string): Promise<SyncStatusSnapshot> {
  const [outbox, lastSyncAt, offlineSince] = await Promise.all([
    getOutbox(userId),
    getMeta<string>(userId, "lastSyncAt"),
    getMeta<number>(userId, "offlineSince"),
  ]);

  const conflicts = outbox.filter((m) => !!m.conflictServerTask || m.rejected);
  const online = typeof navigator === "undefined" ? true : navigator.onLine !== false;
  const delayedWarning =
    !online && offlineSince !== null && Date.now() - offlineSince >= getOfflineWarningMs();

  let state: SyncState = "synced";
  if (conflicts.length > 0) state = "conflict";
  else if (delayedWarning) state = "delayed_warning";
  else if (!online) state = "offline";
  else if (outbox.length > 0) state = "pending";

  return {
    state,
    pendingCount: outbox.length,
    lastSyncAt,
    offlineSince,
    delayedWarning,
    conflicts,
    lastError: outbox.find((m) => m.lastError)?.lastError ?? null,
  };
}

export function canReapplyConflict(mutation: OutboxMutation): boolean {
  return !mutation.rejected && !!mutation.entityId &&
    mutation.conflictServerTask?.id === mutation.entityId &&
    typeof mutation.conflictServerTask.version === "number";
}

export async function resolveConflict(
  userId: string,
  clientMutationId: string,
  resolution: "keep_server" | "force_local"
): Promise<SyncStatusSnapshot> {
  let invalidRetry = false;
  await localTransaction(userId, ["outbox", "tasks", "meta"], "readwrite", tx => {
    const outbox = tx.objectStore("outbox");
    const mutation = outbox.get(clientMutationId);
    mutation.onsuccess = () => {
      const pending = mutation.result as OutboxMutation | undefined;
      if (!pending || (!pending.conflictServerTask && !pending.rejected)) return;
      if (resolution === "force_local") {
        if (!canReapplyConflict(pending)) {
          invalidRetry = true;
          return;
        }
        outbox.put({
          ...pending, clientMutationId: generateMutationId(), rejected: false,
          payload: { ...pending.payload, expectedVersion: pending.conflictServerTask?.version },
          conflictServerTask: undefined, lastError: undefined, nextRetryAt: undefined, retries: 0,
        });
      } else {
        const server = pending.conflictServerTask;
        if (server && typeof server.id === "string" && typeof server.version === "number") {
          const tasks = tx.objectStore("tasks");
          const current = tasks.get(server.id);
          const deleted = tx.objectStore("meta").get("deleted:" + server.id);
          deleted.onsuccess = () => {
            if (!deleted.result && (!current.result || current.result.version < Number(server.version))) tasks.put(server);
          };
        }
      }
      outbox.delete(clientMutationId);
    };
    return () => undefined;
  });
  if (invalidRetry) throw new Error("This change cannot be reapplied. Review or discard it.");
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("gitgud:sync-updated"));
  return synchronizeNow(userId);
}

async function pushNextBatch(userId: string, applied: Record<string, unknown>) {
  const outbox = await getOutbox(userId);
  const blockedEntities = new Set<string>();
  const now = Date.now();
  const pushable: OutboxMutation[] = [];

  for (const m of outbox) {
    if (m.conflictServerTask || m.rejected) {
      if (m.entityId) blockedEntities.add(m.entityId);
      if (typeof m.payload.instanceId === "string") blockedEntities.add(m.payload.instanceId);
      continue;
    }
    if (m.entityId && blockedEntities.has(m.entityId)) continue;
    if (m.nextRetryAt && m.nextRetryAt > now) {
      if (m.entityId) blockedEntities.add(m.entityId);
      if (typeof m.payload.instanceId === "string") blockedEntities.add(m.payload.instanceId);
      continue;
    }
    pushable.push(m);
    if (m.entityId) blockedEntities.add(m.entityId);
    if (typeof m.payload.instanceId === "string") blockedEntities.add(m.payload.instanceId);
    if (pushable.length === 100) break;
  }

  if (!pushable.length) return false;
    let res: Response;
    try {
      res = await fetch("/api/sync/push", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-GitGud-Account": userId },
      body: JSON.stringify({ mutations: pushable }),
    });
      if (res.status >= 500 || res.status === 429) throw new Error(`Temporary push failure (HTTP ${res.status})`);
    } catch (error) {
      for (const mutation of pushable) {
        const retries = mutation.retries + 1;
        await putOutboxMutation(userId, { ...mutation, retries, nextRetryAt: Date.now() + computeBackoffMs(retries),
          lastError: "Upload interrupted. Waiting to retry." });
      }
      throw error;
    }
    if (!res.ok) throw new Error(`Push failed (HTTP ${res.status})`);
      const json = (await res.json()) as {
        results: Array<{
          clientMutationId: string;
          status: "APPLIED" | "DUPLICATE" | "CONFLICT" | "REJECTED";
          data?: { serverTask?: Record<string, unknown> };
          error?: string;
        }>;
      };
      const expected = new Set(pushable.map(m => m.clientMutationId));
      if (!Array.isArray(json.results) || json.results.length !== expected.size ||
          !json.results.every(r => expected.delete(r.clientMutationId) && ["APPLIED", "CONFLICT", "REJECTED"].includes(r.status))) {
        throw new Error("Invalid mutation acknowledgements");
      }
      for (const r of json.results) {
        if (r.status === "APPLIED") {
          applied[r.clientMutationId] = r.data;
          const original = pushable.find(m => m.clientMutationId === r.clientMutationId);
          if (!original) continue;
          await localTransaction(userId, ["tasks", "outbox", "meta"], "readwrite", tx => {
            const tasks = tx.objectStore("tasks");
            const result = r.data as Record<string, unknown> | undefined;
            const task = (result?.task ?? result) as Record<string, unknown> | undefined;
            if (original.operation === "DELETE_TASK" && original.entityId) {
              tasks.delete(original.entityId);
              tx.objectStore("meta").put({ key: "deleted:" + original.entityId, value: true });
            }
            else if (task?.id) tasks.put(task);
            else throw new Error("Missing authoritative task in acknowledgement");
            tx.objectStore("outbox").delete(r.clientMutationId);
            return () => undefined;
          });
        } else if (r.status === "CONFLICT") {
          const orig = pushable.find((m) => m.clientMutationId === r.clientMutationId);
          if (orig) {
            await putOutboxMutation(userId, {
              ...orig,
              conflictServerTask: r.data?.serverTask ?? {},
              lastError: r.error ?? "Version conflict",
            });
          }
        } else if (r.status === "REJECTED") {
          const orig = pushable.find((m) => m.clientMutationId === r.clientMutationId);
          if (orig) {

            await putOutboxMutation(userId, {
              ...orig,
              rejected: true,
              lastError: r.error ?? "Rejected by server",
            });
          }
        }
      }
  return true;
}

export function synchronizeNow(userId: string, requestFreshAfterCurrent = false): Promise<SyncStatusSnapshot> {
  const existing = inFlightSyncs.get(userId);
  if (existing) {
    if (requestFreshAfterCurrent) syncRequestedAgain.add(userId);
    return existing;
  }

  const synchronizePass = async () => {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        return getSyncStatus(userId);
      }

      const applied: Record<string, unknown> = Object.create(null);
      while (await pushNextBatch(userId, applied)) {
        // Re-read dependencies after each batch has committed locally.
      }

      // Paginated incremental delta pull + tombstones
      let cursor = (await getMeta<string>(userId, "taskChangeCursor")) ?? "0";
      let sharedCursor = (await getMeta<string>(userId, "sharedChangeCursor")) ?? "0";
      let sharedBootstrapped = (await getMeta<boolean>(userId, "sharedChangeBootstrapped")) === true;
      let sharedStateChanged = false;
      const changedSharedKinds = new Set<string>();
      let latestServerTime: string | null = null;

      for (;;) {
        const params = new URLSearchParams({ after: cursor, sharedAfter: sharedCursor,
          sharedBootstrap: sharedBootstrapped ? "0" : "1" });
        const pullRes = await fetch(`/api/sync/pull?${params.toString()}`, { headers: { "X-GitGud-Account": userId } });
        if (pullRes.status === 409 && cursor !== "0" && (await pullRes.json()).code === "CURSOR_RESET") {
          await localTransaction(userId, ["tasks", "meta"], "readwrite", tx => {
            tx.objectStore("tasks").clear();
            tx.objectStore("meta").delete("taskChangeCursor");
            return () => undefined;
          });
          cursor = "0";
          continue;
        }
        if (!pullRes.ok) throw new Error(`Pull failed (HTTP ${pullRes.status})`);
        const pullJson = (await pullRes.json()) as {
          serverTime: string;
          hasMore?: boolean;
          nextCursor?: string | null;
          tasks?: Array<Record<string, unknown>>;
          deletedTaskIds?: string[];
          dayLogs?: Array<Record<string, unknown>>;
          user?: Record<string, unknown>;
          famMemberships?: Array<Record<string, unknown>>;
          sharedCursor?: string;
          sharedChanged?: boolean;
          sharedKinds?: string[];
          sharedSnapshotIncluded?: boolean;
        };
        if (pullJson.sharedCursor !== undefined && !/^(0|[1-9]\d{0,18})$/.test(pullJson.sharedCursor)) {
          throw new Error("Invalid shared cursor");
        }
        latestServerTime = pullJson.serverTime;
        sharedStateChanged ||= pullJson.sharedChanged === true || pullJson.sharedSnapshotIncluded === true;
        if (pullJson.sharedChanged === true) {
          if (Array.isArray(pullJson.sharedKinds) && pullJson.sharedKinds.every(kind => typeof kind === "string")) {
            for (const kind of pullJson.sharedKinds) changedSharedKinds.add(kind);
          } else changedSharedKinds.add("*");
        }
        if (pullJson.hasMore && (!pullJson.nextCursor || pullJson.nextCursor === cursor)) {
          throw new Error("Invalid page cursor");
        }
        await localTransaction(userId, ["tasks", "dayLogs", "meta"], "readwrite", tx => {
          const tasks = tx.objectStore("tasks");
          const meta = tx.objectStore("meta");
          for (const task of pullJson.tasks ?? []) {
            tasks.put(task);
            meta.delete("deleted:" + task.id);
          }
          for (const id of pullJson.deletedTaskIds ?? []) {
            tasks.delete(id);
            meta.put({ key: "deleted:" + id, value: true });
          }
          for (const log of pullJson.dayLogs ?? []) tx.objectStore("dayLogs").put(log);
          if (pullJson.user) meta.put({ key: "userProfile", value: pullJson.user });
          if (pullJson.famMemberships) meta.put({ key: "famMemberships", value: pullJson.famMemberships });
          if (pullJson.nextCursor) meta.put({ key: "taskChangeCursor", value: pullJson.nextCursor });
          if (pullJson.sharedCursor !== undefined) meta.put({ key: "sharedChangeCursor", value: pullJson.sharedCursor });
          if (pullJson.sharedSnapshotIncluded) meta.put({ key: "sharedChangeBootstrapped", value: true });
          return () => undefined;
        });
        cursor = pullJson.nextCursor ?? cursor;
        sharedCursor = pullJson.sharedCursor ?? sharedCursor;
        sharedBootstrapped ||= pullJson.sharedSnapshotIncluded === true;
        if (!pullJson.hasMore) break;
      }

      if (latestServerTime) {
        await setMeta(userId, "lastSyncAt", latestServerTime);
        await setMeta(userId, "offlineSince", null);
      }

      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("gitgud:sync-updated"));
        if (sharedStateChanged) window.dispatchEvent(new CustomEvent("gitgud:shared-state-invalidated", {
          detail: { kinds: [...changedSharedKinds] },
        }));
      }
      return { ...(await getSyncStatus(userId)), applied };
  };
  const synchronize = async () => {
    let result: SyncStatusSnapshot;
    do {
      syncRequestedAgain.delete(userId);
      result = await synchronizePass();
    } while (syncRequestedAgain.delete(userId) && !(typeof navigator !== "undefined" && navigator.onLine === false));
    return result;
  };
  const locked = typeof navigator !== "undefined" && navigator.locks
    ? navigator.locks.request("gitgud-sync-" + userId, synchronize)
    : synchronize();
  const run = Promise.resolve(locked).then(result => result).finally(() => {
    syncRequestedAgain.delete(userId);
    inFlightSyncs.delete(userId);
  });

  inFlightSyncs.set(userId, run);
  return run;
}
