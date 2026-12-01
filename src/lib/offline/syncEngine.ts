"use client";

import {
  getMeta,
  getOutbox,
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

export function getOfflineWarningMs(): number {
  const mins = Number(process.env.NEXT_PUBLIC_OFFLINE_WARNING_MINUTES ?? DEFAULT_WARNING_MINUTES);
  return (Number.isFinite(mins) && mins > 0 ? mins : DEFAULT_WARNING_MINUTES) * 60_000;
}

export function generateMutationId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `mut_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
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
  const offlineSince = await getMeta<number>(userId, "offlineSince");
  if (!offlineSince) {
    await setMeta(userId, "offlineSince", Date.now());
  }
  return mut;
}

export async function getSyncStatus(userId: string): Promise<SyncStatusSnapshot> {
  const [outbox, lastSyncAt, offlineSince] = await Promise.all([
    getOutbox(userId),
    getMeta<string>(userId, "lastSyncAt"),
    getMeta<number>(userId, "offlineSince"),
  ]);

  const conflicts = outbox.filter((m) => !!m.conflictServerTask);
  const online = typeof navigator === "undefined" ? true : navigator.onLine;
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

export async function synchronizeNow(userId: string): Promise<SyncStatusSnapshot> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return getSyncStatus(userId);
  }

  const outbox = await getOutbox(userId);
  const pushable = outbox.filter((m) => !m.conflictServerTask);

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
            await putOutboxMutation(userId, {
              ...orig,
              retries: orig.retries + 1,
              lastError: r.error ?? "Rejected by server",
            });
          }
        }
      }
    }
  }

  // Pull latest delta
  const lastSyncAt = await getMeta<string>(userId, "lastSyncAt");
  const pullUrl = lastSyncAt ? `/api/sync/pull?since=${encodeURIComponent(lastSyncAt)}` : "/api/sync/pull";
  const pullRes = await fetch(pullUrl);
  if (pullRes.ok) {
    const pullJson = (await pullRes.json()) as {
      serverTime: string;
      tasks: Array<Record<string, unknown>>;
    };
    if (Array.isArray(pullJson.tasks) && pullJson.tasks.length > 0) {
      await putTasks(userId, pullJson.tasks);
    }
    await setMeta(userId, "lastSyncAt", pullJson.serverTime);
    await setMeta(userId, "offlineSince", null);
  }

  return getSyncStatus(userId);
}
