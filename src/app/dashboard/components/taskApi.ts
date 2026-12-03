"use client";

import { dayKey } from "@/lib/dates";
import type { RewardEvent } from "../../components/RewardLayer";
import { enqueueOfflineMutation, generateMutationId, getOfflineSnapshot, synchronizeNow } from "@/lib/offline/syncEngine";

let activeOfflineUserId: string | null = null;
export function setActiveOfflineUserId(userId: string | null) {
  activeOfflineUserId = userId;
}
export function getActiveOfflineUserId(): string | null {
  return activeOfflineUserId;
}

export interface CompleteResponse extends RewardEvent {
  success: boolean;
  isFullyCompleted: boolean;
  newCompletedFrequency: number;
}

async function call<T>(
  operation: Parameters<typeof enqueueOfflineMutation>[1],
  body: Record<string, unknown>, entityId: string, pendingResult: T
): Promise<T | null> {
  const userId = activeOfflineUserId;
  if (!userId) return null;
  const snapshot = await getOfflineSnapshot(userId);
  if (activeOfflineUserId !== userId) return null;
  let task = snapshot.tasks.find(t => t.id === entityId);
  if (body.expectedVersion !== undefined && task?.version !== body.expectedVersion) return null;
  if (operation === "COMPLETE_TASK" && task?.type === "WEEKLY") {
    const instance = snapshot.tasks.find(t => t.templateId === entityId &&
      !!t.scheduledDate && dayKey(new Date(String(t.scheduledDate))) === dayKey());
    if (instance && typeof instance.id === "string") {
      if (body.expectedVersion !== undefined) return null;
      task = instance;
      entityId = instance.id;
      body = { ...body, taskId: instance.id };
    } else {
      body = { ...body, instanceId: "local_" + generateMutationId() };
    }
  }
  const payload = task && operation !== "CREATE_TASK"
    ? { expectedVersion: task.version, ...body } : body;
  const mutation = await enqueueOfflineMutation(userId, operation, "TASK", entityId, payload);
  if (navigator.onLine) {
    try {
      const sync = await synchronizeNow(userId);
      if (sync.conflicts.some(m => m.clientMutationId === mutation.clientMutationId)) return null;
      const result = sync.applied?.[mutation.clientMutationId];
      if (result && operation === "COMPLETE_TASK") return result as T;
    } catch {
      // Enqueue has already committed. The same ID will be retried on reconnect.
    }
  }
  if (operation === "COMPLETE_TASK" && task) {
    const frequency = Number(task.frequency ?? 1);
    const progress = Math.min(frequency, Number(task.completedFrequency ?? 0) + Number(payload.count ?? 1));
    return { ...pendingResult, isFullyCompleted: progress >= frequency, newCompletedFrequency: progress };
  }
  return pendingResult;
}

export function createTask(payload: Record<string, unknown>) {
  const tempId = (payload.id as string | undefined) ?? `local_${generateMutationId()}`;
  return call<{ success: boolean; task: { id: string } }>(
    "CREATE_TASK", { ...payload, id: tempId }, tempId, { success: true, task: { id: tempId } }
  );
}

export function completeTask(payload: {
  taskId: string;
  durationMet?: boolean;
  count?: number;
  expectedVersion?: number;
}) {
  return call<CompleteResponse>("COMPLETE_TASK", payload, payload.taskId, {
    success: true, isFullyCompleted: false, newCompletedFrequency: payload.count ?? 1,
    xpGained: 0, coinsGained: 0,
  } as CompleteResponse);
}

export function uncompleteTask(taskId: string, count = 1, expectedVersion?: number) {
  return call("UNCOMPLETE_TASK", { taskId, count, ...(expectedVersion !== undefined && { expectedVersion }) }, taskId, { success: true });
}

export function deleteTask(taskId: string, expectedVersion?: number) {
  return call("DELETE_TASK", { taskId, ...(expectedVersion !== undefined && { expectedVersion }) }, taskId, { success: true });
}

export function updateTask(payload: Record<string, unknown> & { taskId: string }) {
  return call("UPDATE_TASK", payload, payload.taskId, { success: true });
}
