"use client";

import { calendarDateInput, dayKey, dayStart } from "@/lib/dates";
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
  syncState?: "queued";
  isFullyCompleted: boolean;
  newCompletedFrequency: number;
}

async function call<T>(
  operation: Parameters<typeof enqueueOfflineMutation>[1],
  body: Record<string, unknown>, entityId: string, pendingResult: T
): Promise<(T & { syncState: "queued" }) | null> {
  body = { ...body,
    ...(Object.hasOwn(body, "scheduledDate") && { scheduledDate: calendarDateInput(body.scheduledDate) }),
    ...(Object.hasOwn(body, "plannedDate") && { plannedDate: calendarDateInput(body.plannedDate) }),
  };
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
  await enqueueOfflineMutation(userId, operation, "TASK", entityId, payload);
  if (navigator.onLine) void synchronizeNow(userId).catch(() => {});
  if (operation === "COMPLETE_TASK" && task) {
    const frequency = Number(task.frequency ?? 1);
    const progress = Math.min(frequency, Number(task.completedFrequency ?? 0) + Number(payload.count ?? 1));
    return { ...pendingResult, syncState: "queued", isFullyCompleted: progress >= frequency, newCompletedFrequency: progress };
  }
  return { ...(pendingResult as Record<string, unknown>), syncState: "queued" } as T & { syncState: "queued" };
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

export function setHabitOccurrenceSkipped(payload: { taskId: string; instanceId: string; skipped: boolean; occurrenceDate?: Date }) {
  return call(payload.skipped ? "SKIP_HABIT_OCCURRENCE" : "RESTORE_HABIT_OCCURRENCE", {
    taskId: payload.taskId, instanceId: payload.instanceId, skipped: payload.skipped,
    scheduledDate: dayKey(dayStart(payload.occurrenceDate)),
  }, payload.taskId, { success: true });
}
