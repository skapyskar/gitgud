"use client";

import type { RewardEvent } from "../../components/RewardLayer";
import { enqueueOfflineMutation, generateMutationId } from "@/lib/offline/syncEngine";

let activeOfflineUserId: string | null = null;
export function setActiveOfflineUserId(userId: string | null) {
  activeOfflineUserId = userId;
}
export function getActiveOfflineUserId(): string | null {
  return activeOfflineUserId;
}

/** Thin client for the /api/tasks endpoints — one place for fetch plumbing + offline outbox fallback. */

export interface CompleteResponse extends RewardEvent {
  success: boolean;
  isFullyCompleted: boolean;
  newCompletedFrequency: number;
}

async function call<T>(
  url: string,
  method: string,
  body: unknown,
  offlineFallback?: {
    operation: "CREATE_TASK" | "UPDATE_TASK" | "DELETE_TASK" | "COMPLETE_TASK" | "UNCOMPLETE_TASK";
    entityId?: string;
    optimisticResult: T;
  }
): Promise<T | null> {
  if (typeof navigator !== "undefined" && !navigator.onLine && offlineFallback && activeOfflineUserId) {
    await enqueueOfflineMutation(
      activeOfflineUserId,
      offlineFallback.operation,
      "TASK",
      offlineFallback.entityId,
      (body as Record<string, unknown>) ?? {}
    );
    return offlineFallback.optimisticResult;
  }
  try {
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch (err) {
    if (offlineFallback && activeOfflineUserId) {
      await enqueueOfflineMutation(
        activeOfflineUserId,
        offlineFallback.operation,
        "TASK",
        offlineFallback.entityId,
        (body as Record<string, unknown>) ?? {}
      );
      return offlineFallback.optimisticResult;
    }
    console.error(`${method} ${url} failed:`, err);
    return null;
  }
}

export function createTask(payload: Record<string, unknown>) {
  const tempId = (payload.id as string | undefined) ?? `local_${generateMutationId()}`;
  return call<{ success: boolean; task: { id: string } }>(
    "/api/tasks/create",
    "POST",
    { ...payload, id: tempId },
    { operation: "CREATE_TASK", entityId: tempId, optimisticResult: { success: true, task: { id: tempId } } }
  );
}

export function completeTask(payload: {
  taskId: string;
  durationMet?: boolean;
  count?: number;
}) {
  return call<CompleteResponse>("/api/tasks/complete", "POST", payload, {
    operation: "COMPLETE_TASK",
    entityId: payload.taskId,
    optimisticResult: {
      success: true,
      isFullyCompleted: true,
      newCompletedFrequency: payload.count ?? 1,
      xpGained: 0,
      coinsGained: 0,
    } as unknown as CompleteResponse,
  });
}

export function uncompleteTask(taskId: string, count = 1) {
  return call<{ success: boolean }>("/api/tasks/uncomplete", "POST", { taskId, count }, {
    operation: "UNCOMPLETE_TASK",
    entityId: taskId,
    optimisticResult: { success: true },
  });
}

export function deleteTask(taskId: string) {
  return call<{ success: boolean }>("/api/tasks/delete", "DELETE", { taskId }, {
    operation: "DELETE_TASK",
    entityId: taskId,
    optimisticResult: { success: true },
  });
}

export function updateTask(payload: Record<string, unknown> & { taskId: string }) {
  return call<{ success: boolean }>("/api/tasks/update", "PATCH", payload, {
    operation: "UPDATE_TASK",
    entityId: payload.taskId,
    optimisticResult: { success: true },
  });
}
