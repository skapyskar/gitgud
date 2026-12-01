import { prisma } from "@/lib/db";
import { dayStart } from "@/lib/dates";
import {
  computeTaskReward,
  levelFromXP,
  possibleXPForTask,
  streakMultiplier,
  tierBaseXP,
} from "@/lib/gamification";
import type { Category, Task, TaskTier, TaskType } from "../../../prisma/generated/client";

export interface CreateTaskInput {
  id?: string;
  title: string;
  description?: string | null;
  type?: TaskType;
  tier?: TaskTier;
  category?: Category;
  plannedDate?: string | Date;
  plannedStartTime?: string | Date | null;
  plannedEndTime?: string | Date | null;
  deadline?: string | Date | null;
  scheduledDate?: string | Date | null;
  repeatDays?: string | null;
  templateId?: string | null;
  allocatedDuration?: number | null;
  frequency?: number;
}

export interface UpdateTaskInput {
  taskId: string;
  expectedVersion?: number;
  title?: string;
  description?: string | null;
  type?: TaskType;
  tier?: TaskTier;
  category?: Category;
  plannedDate?: string | Date;
  plannedStartTime?: string | Date | null;
  plannedEndTime?: string | Date | null;
  deadline?: string | Date | null;
  scheduledDate?: string | Date | null;
  repeatDays?: string | null;
  allocatedDuration?: number | null;
  frequency?: number;
}

export class VersionConflictError extends Error {
  serverTask: Task;
  constructor(serverTask: Task) {
    super(`Version conflict on task ${serverTask.id}`);
    this.name = "VersionConflictError";
    this.serverTask = serverTask;
  }
}

export async function createTaskForUser(userId: string, input: CreateTaskInput): Promise<Task> {
  const tier: TaskTier = input.tier ?? "C";
  const type: TaskType = input.type ?? "DAILY";
  const plannedDate = input.plannedDate ? new Date(input.plannedDate) : dayStart();
  const basePoints = tierBaseXP(tier);

  return prisma.task.create({
    data: {
      ...(input.id ? { id: input.id } : {}),
      userId,
      title: input.title.trim(),
      description: input.description ?? null,
      type,
      tier,
      category: input.category ?? "LIFE",
      plannedDate,
      plannedStartTime: input.plannedStartTime ? new Date(input.plannedStartTime) : null,
      plannedEndTime: input.plannedEndTime ? new Date(input.plannedEndTime) : null,
      deadline: input.deadline ? new Date(input.deadline) : null,
      scheduledDate: input.scheduledDate ? new Date(input.scheduledDate) : type === "DAILY" ? plannedDate : null,
      repeatDays: input.repeatDays ?? null,
      templateId: input.templateId ?? null,
      allocatedDuration: input.allocatedDuration ?? null,
      frequency: Math.max(1, input.frequency ?? 1),
      basePoints,
      xpWorth: basePoints,
      version: 1,
    },
  });
}

export async function updateTaskForUser(userId: string, input: UpdateTaskInput): Promise<Task> {
  const existing = await prisma.task.findFirst({
    where: { id: input.taskId, userId },
  });
  if (!existing) {
    throw new Error("Task not found");
  }
  if (input.expectedVersion !== undefined && existing.version !== input.expectedVersion) {
    throw new VersionConflictError(existing);
  }

  const nextTier = input.tier ?? existing.tier;
  const basePoints = tierBaseXP(nextTier);

  return prisma.task.update({
    where: { id: existing.id },
    data: {
      ...(input.title !== undefined ? { title: input.title.trim() } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.type !== undefined ? { type: input.type } : {}),
      ...(input.tier !== undefined ? { tier: input.tier, basePoints, xpWorth: basePoints } : {}),
      ...(input.category !== undefined ? { category: input.category } : {}),
      ...(input.plannedDate !== undefined ? { plannedDate: new Date(input.plannedDate) } : {}),
      ...(input.plannedStartTime !== undefined
        ? { plannedStartTime: input.plannedStartTime ? new Date(input.plannedStartTime) : null }
        : {}),
      ...(input.plannedEndTime !== undefined
        ? { plannedEndTime: input.plannedEndTime ? new Date(input.plannedEndTime) : null }
        : {}),
      ...(input.deadline !== undefined ? { deadline: input.deadline ? new Date(input.deadline) : null } : {}),
      ...(input.scheduledDate !== undefined
        ? { scheduledDate: input.scheduledDate ? new Date(input.scheduledDate) : null }
        : {}),
      ...(input.repeatDays !== undefined ? { repeatDays: input.repeatDays } : {}),
      ...(input.allocatedDuration !== undefined ? { allocatedDuration: input.allocatedDuration } : {}),
      ...(input.frequency !== undefined ? { frequency: Math.max(1, input.frequency) } : {}),
      version: { increment: 1 },
    },
  });
}

export async function deleteTaskForUser(userId: string, taskId: string): Promise<{ deleted: boolean }> {
  const existing = await prisma.task.findFirst({
    where: { id: taskId, userId },
  });
  if (!existing) return { deleted: false };
  await prisma.task.delete({ where: { id: taskId } });
  return { deleted: true };
}

export async function completeTaskForUser(
  userId: string,
  taskId: string,
  opts: { durationMet?: boolean; count?: number } = {}
) {
  return prisma.$transaction(async (tx) => {
    const task = await tx.task.findFirst({ where: { id: taskId, userId } });
    if (!task) throw new Error("Task not found");
    if (task.isCompleted) {
      return {
        success: true,
        alreadyCompleted: true,
        isFullyCompleted: true,
        newCompletedFrequency: task.completedFrequency,
        xpGained: 0,
        coinsGained: 0,
      };
    }

    const user = await tx.user.findUnique({ where: { id: userId } });
    if (!user) throw new Error("User not found");

    const today = dayStart();
    const dayLog = await tx.dayLog.upsert({
      where: { userId_date: { userId, date: today } },
      update: {},
      create: { userId, date: today, totalXP: 0, tasksDone: 0, possibleXP: 0 },
    });

    const count = Math.max(1, opts.count ?? 1);
    const nextFreq = Math.min(task.frequency, task.completedFrequency + count);
    const delta = nextFreq - task.completedFrequency;
    const fraction = delta / Math.max(1, task.frequency);
    const isFullyCompleted = nextFreq >= task.frequency;

    const tierCountToday = task.tier === "C" ? dayLog.cTierCount : task.tier === "S" ? dayLog.sTierCount : 0;
    const reward = computeTaskReward({
      tier: task.tier,
      tierCountToday,
      streakDays: user.streakDays,
      fraction,
      durationMet: opts.durationMet ?? false,
      isWeekly: !!task.templateId,
    });

    const updatedTask = await tx.task.update({
      where: { id: task.id },
      data: {
        completedFrequency: nextFreq,
        isCompleted: isFullyCompleted,
        completedAt: isFullyCompleted ? new Date() : null,
        durationMet: opts.durationMet ?? task.durationMet,
        finalPoints: task.finalPoints + reward.totalXP,
        version: { increment: 1 },
      },
    });

    const newXP = user.xp + reward.totalXP;
    const newLevel = levelFromXP(newXP);
    const newStreak =
      user.lastTaskDate && dayStart(user.lastTaskDate).getTime() === today.getTime()
        ? user.streakDays
        : user.streakDays + 1;

    await tx.user.update({
      where: { id: userId },
      data: {
        xp: newXP,
        level: newLevel,
        coins: { increment: reward.coins },
        streakDays: newStreak,
        multiplier: streakMultiplier(newStreak),
        lastTaskDate: new Date(),
      },
    });

    await tx.dayLog.update({
      where: { id: dayLog.id },
      data: {
        totalXP: { increment: reward.totalXP },
        tasksDone: isFullyCompleted ? { increment: 1 } : undefined,
        possibleXP: { increment: possibleXPForTask(task.tier, !!task.allocatedDuration) },
        cTierCount: isFullyCompleted && task.tier === "C" ? { increment: 1 } : undefined,
        sTierCount: isFullyCompleted && task.tier === "S" ? { increment: 1 } : undefined,
        streakAtEnd: newStreak,
      },
    });

    return {
      success: true,
      task: updatedTask,
      isFullyCompleted,
      newCompletedFrequency: nextFreq,
      xpGained: reward.totalXP,
      coinsGained: reward.coins,
      newXP,
      newLevel,
      newStreak,
    };
  });
}

export async function uncompleteTaskForUser(userId: string, taskId: string, count = 1) {
  return prisma.$transaction(async (tx) => {
    const task = await tx.task.findFirst({ where: { id: taskId, userId } });
    if (!task) throw new Error("Task not found");

    const nextFreq = Math.max(0, task.completedFrequency - Math.max(1, count));
    const updatedTask = await tx.task.update({
      where: { id: task.id },
      data: {
        completedFrequency: nextFreq,
        isCompleted: false,
        completedAt: null,
        version: { increment: 1 },
      },
    });

    return { success: true, task: updatedTask };
  });
}
