"use client";

import {
  deleteLocalTasks,
  getLocalDayLogs,
  getLocalTasks,
  getMeta,
  getOutbox,
  putDayLogs,
  putOutboxMutation,
  putTasks,
  removeOutboxMutation,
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
}

const DEFAULT_WARNING_MINUTES = 10;
const inFlightSyncs = new Map<string, Promise<SyncStatusSnapshot>>();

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

async function applyOptimisticLocalTask(
  userId: string,
  operation: OutboxMutation["operation"],
  entityId: string | undefined,
  payload: Record<string, unknown>
): Promise<void> {
  try {
    if (operation === "CREATE_TASK") {
      const id = (payload.id as string | undefined) ?? entityId;
      if (!id) return;
      await putTasks(userId, [
        {
          id,
          userId,
          title: payload.title ?? "Untitled",
          type: payload.type ?? "DAILY",
          tier: payload.tier ?? "C",
          category: payload.category ?? "LIFE",
          plannedDate: payload.plannedDate ?? payload.scheduledDate ?? new Date().toISOString(),
          scheduledDate: payload.scheduledDate ?? null,
          deadline: payload.deadline ?? null,
          allocatedDuration: payload.allocatedDuration ?? null,
          frequency: payload.frequency ?? 1,
          completedFrequency: 0,
          isCompleted: false,
          version: 1,
          _pendingLocal: true,
        },
      ]);
    } else if (operation === "DELETE_TASK" && entityId) {
      await deleteLocalTasks(userId, [entityId]);
    } else if (entityId) {
      const existing = (await getLocalTasks(userId)).find((t) => t.id === entityId);
      if (existing) {
        if (operation === "COMPLETE_TASK") {
          await putTasks(userId, [{ ...existing, isCompleted: true, _pendingLocal: true }]);
        } else if (operation === "UNCOMPLETE_TASK") {
          await putTasks(userId, [{ ...existing, isCompleted: false, _pendingLocal: true }]);
        } else if (operation === "UPDATE_TASK") {
          await putTasks(userId, [{ ...existing, ...payload, _pendingLocal: true }]);
        }
      }
    }
  } catch {
    // IndexedDB may be unavailable in SSR/restricted test contexts
  }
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
  await putOutboxMutation(userId, mut);
  await applyOptimisticLocalTask(userId, operation, entityId, payload);
  const offlineSince = await getMeta<number>(userId, "offlineSince");
  if (!offlineSince) {
    await setMeta(userId, "offlineSince", Date.now());
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("gitgud:sync-updated"));
  }
  return mut;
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
  try {
    if (data.tasks) await putTasks(userId, data.tasks);
    if (data.dayLogs) await putDayLogs(userId, data.dayLogs);
    if (data.userProfile) await setMeta(userId, "userProfile", data.userProfile);
    if (data.famSummary !== undefined) await setMeta(userId, "famSummary", data.famSummary);
  } catch {
    // ignore in restricted environments
  }
}

export async function getOfflineSnapshot(userId: string) {
  const [tasks, dayLogs, userProfile, famSummary] = await Promise.all([
    getLocalTasks(userId),
    getLocalDayLogs(userId),
    getMeta<Record<string, unknown>>(userId, "userProfile"),
    getMeta<Record<string, unknown> | null>(userId, "famSummary"),
  ]);
  return { tasks, dayLogs, userProfile, famSummary };
}

export async function getSyncStatus(userId: string): Promise<SyncStatusSnapshot> {
  const [outbox, lastSyncAt, offlineSince] = await Promise.all([
    getOutbox(userId),
    getMeta<string>(userId, "lastSyncAt"),
    getMeta<number>(userId, "offlineSince"),
  ]);

  const conflicts = outbox.filter((m) => !!m.conflictServerTask);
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

export async function resolveConflict(
  userId: string,
  clientMutationId: string,
  resolution: "keep_server" | "force_local"
): Promise<SyncStatusSnapshot> {
  const outbox = await getOutbox(userId);
  const mut = outbox.find((m) => m.clientMutationId === clientMutationId);
  if (!mut) return getSyncStatus(userId);

  if (resolution === "keep_server") {
    if (mut.conflictServerTask && typeof mut.conflictServerTask.id === "string") {
      await putTasks(userId, [mut.conflictServerTask]);
    }
    await removeOutboxMutation(userId, clientMutationId);
  } else {
    // Re-queue with a new clientMutationId and the server's latest version
    const serverVersion =
      typeof mut.conflictServerTask?.version === "number" ? mut.conflictServerTask.version : undefined;
    await removeOutboxMutation(userId, clientMutationId);
    await putOutboxMutation(userId, {
      ...mut,
      clientMutationId: generateMutationId(),
      payload: {
        ...mut.payload,
        ...(serverVersion !== undefined ? { expectedVersion: serverVersion } : {}),
      },
      conflictServerTask: undefined,
      lastError: undefined,
      nextRetryAt: undefined,
      retries: 0,
    });
  }

  return synchronizeNow(userId);
}

export function synchronizeNow(userId: string): Promise<SyncStatusSnapshot> {
  const existing = inFlightSyncs.get(userId);
  if (existing) return existing;

  const run = (async () => {
    try {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        return getSyncStatus(userId);
      }

      const outbox = await getOutbox(userId);
      const blockedEntities = new Set<string>();
      const now = Date.now();
      const pushable: OutboxMutation[] = [];

      for (const m of outbox) {
        if (m.conflictServerTask) {
          if (m.entityId) blockedEntities.add(m.entityId);
          continue;
        }
        if (m.entityId && blockedEntities.has(m.entityId)) continue;
        if (m.nextRetryAt && m.nextRetryAt > now) {
          if (m.entityId) blockedEntities.add(m.entityId);
          continue;
        }
        pushable.push(m);
      }

      if (pushable.length > 0) {
        const res = await fetch("/api/sync/push", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mutations: pushable }),
        });
        if (res.ok) {
          const json = (await res.json()) as {
            results: Array<{
              clientMutationId: string;
              status: "APPLIED" | "DUPLICATE" | "CONFLICT" | "REJECTED";
              data?: { serverTask?: Record<string, unknown> };
              error?: string;
            }>;
          };
          for (const r of json.results) {
            if (r.status === "APPLIED" || r.status === "DUPLICATE") {
              await removeOutboxMutation(userId, r.clientMutationId);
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
                const nextRetries = orig.retries + 1;
                await putOutboxMutation(userId, {
                  ...orig,
                  retries: nextRetries,
                  nextRetryAt: Date.now() + computeBackoffMs(nextRetries),
                  lastError: r.error ?? "Rejected by server",
                });
              }
            }
          }
        }
      }

      // Paginated incremental delta pull + tombstones
      const lastSyncAt = await getMeta<string>(userId, "lastSyncAt");
      let cursor: string | null = null;
      let latestServerTime: string | null = null;

      do {
        const params = new URLSearchParams();
        if (lastSyncAt) params.set("since", lastSyncAt);
        if (cursor) params.set("cursor", cursor);
        const pullRes = await fetch(`/api/sync/pull?${params.toString()}`);
        if (!pullRes.ok) break;
        const pullJson = (await pullRes.json()) as {
          serverTime: string;
          hasMore?: boolean;
          nextCursor?: string | null;
          tasks?: Array<Record<string, unknown>>;
          deletedTaskIds?: string[];
          dayLogs?: Array<Record<string, unknown>>;
          user?: Record<string, unknown>;
          famMemberships?: Array<Record<string, unknown>>;
        };
        latestServerTime = pullJson.serverTime;
        if (pullJson.tasks?.length) await putTasks(userId, pullJson.tasks);
        if (pullJson.deletedTaskIds?.length) await deleteLocalTasks(userId, pullJson.deletedTaskIds);
        if (pullJson.dayLogs?.length) await putDayLogs(userId, pullJson.dayLogs);
        if (pullJson.user) await setMeta(userId, "userProfile", pullJson.user);
        if (pullJson.famMemberships) await setMeta(userId, "famMemberships", pullJson.famMemberships);
        cursor = pullJson.hasMore ? pullJson.nextCursor ?? null : null;
      } while (cursor);

      if (latestServerTime) {
        await setMeta(userId, "lastSyncAt", latestServerTime);
        await setMeta(userId, "offlineSince", null);
      }

      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("gitgud:sync-updated"));
      }
      return getSyncStatus(userId);
    } finally {
      inFlightSyncs.delete(userId);
    }
  })();

  inFlightSyncs.set(userId, run);
  return run;
}
