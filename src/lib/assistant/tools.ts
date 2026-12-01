import { prisma } from "@/lib/db";
import { dayStart } from "@/lib/dates";
import { levelProgress, rankForLevel } from "@/lib/gamification";
import {
  completeTaskForUser,
  createTaskForUser,
  deleteTaskForUser,
  uncompleteTaskForUser,
  updateTaskForUser,
  type CreateTaskInput,
  type UpdateTaskInput,
} from "@/lib/services/taskService";

export interface SceneContext {
  screen: "overview" | "habits" | "dump" | "fam" | "focus" | string;
  selectedTaskId?: string | null;
  selectedFamId?: string | null;
  activeDate?: string | null;
  pendingSyncCount?: number;
}

export interface ToolSchema {
  name: string;
  description: string;
  parameters: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
  };
}

export const ASSISTANT_TOOLS: ToolSchema[] = [
  {
    name: "get_scene",
    description: "Get current user stats, tasks, habits, and active screen context.",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "create_task",
    description: "Create a new task in Dump (BACKLOG), Today's Ops (DAILY), or Habits (WEEKLY).",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", description: "Task title" },
        type: { type: "string", enum: ["DAILY", "BACKLOG", "WEEKLY"] },
        tier: { type: "string", enum: ["S", "A", "B", "C"] },
        category: { type: "string", enum: ["DEV", "ACADEMICS", "HEALTH", "LIFE"] },
        allocatedDuration: { type: "number", description: "Duration in minutes" },
      },
      required: ["title"],
    },
  },
  {
    name: "update_task",
    description: "Update task title, tier, duration, schedule, or type.",
    parameters: {
      type: "object",
      properties: {
        taskId: { type: "string" },
        title: { type: "string" },
        type: { type: "string", enum: ["DAILY", "BACKLOG", "WEEKLY"] },
        tier: { type: "string", enum: ["S", "A", "B", "C"] },
        scheduledDate: { type: "string", description: "ISO date string" },
        allocatedDuration: { type: "number" },
      },
      required: ["taskId"],
    },
  },
  {
    name: "delete_task",
    description: "Delete a task by ID. Requires confirmed=true after user confirmation.",
    parameters: {
      type: "object",
      properties: {
        taskId: { type: "string" },
        confirmed: { type: "boolean" },
      },
      required: ["taskId"],
    },
  },
  {
    name: "complete_task",
    description: "Mark a task completed and award XP/coins.",
    parameters: {
      type: "object",
      properties: {
        taskId: { type: "string" },
        durationMet: { type: "boolean" },
        count: { type: "number" },
      },
      required: ["taskId"],
    },
  },
  {
    name: "uncomplete_task",
    description: "Undo task completion.",
    parameters: {
      type: "object",
      properties: {
        taskId: { type: "string" },
        count: { type: "number" },
      },
      required: ["taskId"],
    },
  },
  {
    name: "plan_schedule",
    description: "Preview a deterministic, non-overlapping schedule plan for remaining incomplete tasks.",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "apply_schedule_plan",
    description: "Apply a previously previewed schedule plan.",
    parameters: {
      type: "object",
      properties: {
        items: {
          type: "array",
          items: {
            type: "object",
            properties: {
              taskId: { type: "string" },
              start: { type: "string" },
              end: { type: "string" },
            },
            required: ["taskId", "start", "end"],
          },
        },
      },
      required: ["items"],
    },
  },
  {
    name: "get_fam_info",
    description: "Get user's Fam memberships, roles, and XP.",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "undo_last_action",
    description: "Undo the most recent reversible assistant action.",
    parameters: { type: "object", properties: {} },
  },
];

export interface ScheduleSlot {
  taskId: string;
  title?: string;
  tier?: string;
  start: string;
  end: string;
  durationMinutes?: number;
}

export function validateScheduleSlots(slots: ScheduleSlot[]): { valid: boolean; reason?: string } {
  const parsed = slots
    .map((s) => ({
      taskId: s.taskId,
      startMs: new Date(s.start).getTime(),
      endMs: new Date(s.end).getTime(),
    }))
    .sort((a, b) => a.startMs - b.startMs);

  for (let i = 0; i < parsed.length; i++) {
    if (Number.isNaN(parsed[i].startMs) || Number.isNaN(parsed[i].endMs)) {
      return { valid: false, reason: `Invalid date in slot for task ${parsed[i].taskId}` };
    }
    if (parsed[i].endMs <= parsed[i].startMs) {
      return { valid: false, reason: `Slot end must be after start for task ${parsed[i].taskId}` };
    }
    if (i > 0 && parsed[i].startMs < parsed[i - 1].endMs) {
      return {
        valid: false,
        reason: `Overlapping schedule detected between ${parsed[i - 1].taskId} and ${parsed[i].taskId}`,
      };
    }
  }
  return { valid: true };
}

export async function executeAssistantTool(
  userId: string,
  toolName: string,
  args: Record<string, unknown>,
  scene: SceneContext
): Promise<{ ok: boolean; result: unknown; logId?: string }> {
  let result: unknown = null;
  let undoJson: Record<string, unknown> | null = null;

  switch (toolName) {
    case "get_scene": {
      const today = dayStart();
      const [user, tasks] = await Promise.all([
        prisma.user.findUnique({
          where: { id: userId },
          select: { id: true, name: true, username: true, xp: true, level: true, coins: true, streakDays: true },
        }),
        prisma.task.findMany({
          where: { userId },
          orderBy: { plannedDate: "asc" },
          take: 50,
        }),
      ]);
      const progress = levelProgress(user?.xp ?? 0);
      const rank = rankForLevel(progress.level);
      result = {
        screen: scene.screen,
        selectedTaskId: scene.selectedTaskId ?? null,
        selectedFamId: scene.selectedFamId ?? null,
        activeDate: scene.activeDate ?? today.toISOString(),
        today: today.toISOString(),
        user: { ...user, rank: rank.title, levelProgress: progress },
        pendingTasks: tasks.filter((t) => !t.isCompleted),
        completedTasks: tasks.filter((t) => t.isCompleted).slice(0, 10),
        pendingSyncCount: scene.pendingSyncCount ?? 0,
      };
      break;
    }

    case "create_task": {
      if (typeof args.title !== "string" || !args.title.trim()) {
        return { ok: false, result: { error: "Invalid argument: title is required" } };
      }
      const created = await createTaskForUser(userId, args as unknown as CreateTaskInput);
      undoJson = { operation: "DELETE_TASK", taskId: created.id };
      result = created;
      break;
    }

    case "update_task": {
      if (typeof args.taskId !== "string" || !args.taskId) {
        return { ok: false, result: { error: "Invalid argument: taskId is required" } };
      }
      const before = await prisma.task.findFirst({ where: { id: args.taskId, userId } });
      if (!before) return { ok: false, result: { error: "Task not found" } };
      const updated = await updateTaskForUser(userId, args as unknown as UpdateTaskInput);
      undoJson = {
        operation: "UPDATE_TASK",
        taskId: before.id,
        title: before.title,
        tier: before.tier,
        type: before.type,
        scheduledDate: before.scheduledDate,
        allocatedDuration: before.allocatedDuration,
      };
      result = updated;
      break;
    }

    case "delete_task": {
      if (typeof args.taskId !== "string" || !args.taskId) {
        return { ok: false, result: { error: "Invalid argument: taskId is required" } };
      }
      const target = await prisma.task.findFirst({ where: { id: args.taskId, userId } });
      if (!target) return { ok: false, result: { error: "Task not found" } };
      if (args.confirmed !== true) {
        return {
          ok: true,
          result: {
            requiresConfirmation: true,
            action: "delete_task",
            taskId: target.id,
            title: target.title,
            message: `Please confirm deleting "${target.title}".`,
          },
        };
      }
      result = await deleteTaskForUser(userId, args.taskId);
      break;
    }

    case "complete_task": {
      if (typeof args.taskId !== "string" || !args.taskId) {
        return { ok: false, result: { error: "Invalid argument: taskId is required" } };
      }
      result = await completeTaskForUser(userId, args.taskId, {
        durationMet: typeof args.durationMet === "boolean" ? args.durationMet : undefined,
        count: typeof args.count === "number" ? args.count : undefined,
      });
      undoJson = { operation: "UNCOMPLETE_TASK", taskId: args.taskId };
      break;
    }

    case "uncomplete_task": {
      if (typeof args.taskId !== "string" || !args.taskId) {
        return { ok: false, result: { error: "Invalid argument: taskId is required" } };
      }
      result = await uncompleteTaskForUser(userId, args.taskId, typeof args.count === "number" ? args.count : 1);
      break;
    }

    case "plan_schedule": {
      const tasks = await prisma.task.findMany({
        where: { userId, isCompleted: false, type: { in: ["DAILY", "BACKLOG"] } },
        orderBy: [{ tier: "asc" }, { deadline: "asc" }],
        take: 15,
      });
      let cursor = new Date();
      cursor.setMinutes(Math.ceil(cursor.getMinutes() / 15) * 15, 0, 0);
      const proposed: ScheduleSlot[] = tasks.map((t) => {
        const mins = t.allocatedDuration ?? 30;
        const start = new Date(cursor);
        const end = new Date(cursor.getTime() + mins * 60_000);
        cursor = new Date(end.getTime() + 10 * 60_000);
        return {
          taskId: t.id,
          title: t.title,
          tier: t.tier,
          start: start.toISOString(),
          end: end.toISOString(),
          durationMinutes: mins,
        };
      });
      const check = validateScheduleSlots(proposed);
      result = { previewOnly: true, valid: check.valid, proposedSchedule: proposed };
      break;
    }

    case "apply_schedule_plan": {
      const items = Array.isArray(args.items) ? (args.items as ScheduleSlot[]) : [];
      if (items.length === 0) {
        return { ok: false, result: { error: "No schedule items provided" } };
      }
      const check = validateScheduleSlots(items);
      if (!check.valid) {
        return { ok: false, result: { error: check.reason } };
      }
      const updatedIds: string[] = [];
      for (const item of items) {
        const existing = await prisma.task.findFirst({ where: { id: item.taskId, userId } });
        if (!existing || existing.isCompleted || existing.type === "WEEKLY") continue;
        await updateTaskForUser(userId, {
          taskId: existing.id,
          type: "DAILY",
          scheduledDate: item.start,
          plannedStartTime: item.start,
          plannedEndTime: item.end,
        });
        updatedIds.push(existing.id);
      }
      result = { appliedCount: updatedIds.length, updatedIds };
      break;
    }

    case "get_fam_info": {
      const memberships = await prisma.famMembership.findMany({
        where: { userId },
        include: { fam: { select: { id: true, name: true, xp: true, level: true } } },
      });
      result = { memberships };
      break;
    }

    case "undo_last_action": {
      const last = await prisma.assistantActionLog.findFirst({
        where: { userId, undone: false, undoJson: { not: undefined } },
        orderBy: { createdAt: "desc" },
      });
      if (!last || !last.undoJson) {
        result = { undone: false, reason: "No reversible action found" };
        break;
      }
      const undo = last.undoJson as Record<string, unknown>;
      if (undo.operation === "DELETE_TASK") {
        await deleteTaskForUser(userId, undo.taskId as string);
      } else if (undo.operation === "UNCOMPLETE_TASK") {
        await uncompleteTaskForUser(userId, undo.taskId as string, 1);
      } else if (undo.operation === "UPDATE_TASK") {
        await updateTaskForUser(userId, undo as unknown as UpdateTaskInput);
      }
      await prisma.assistantActionLog.update({ where: { id: last.id }, data: { undone: true } });
      result = { undone: true, revertedLogId: last.id };
      break;
    }

    default:
      return { ok: false, result: { error: `Unknown tool: ${toolName}` } };
  }

  const log = await prisma.assistantActionLog.create({
    data: {
      userId,
      toolName,
      argsJson: JSON.parse(JSON.stringify(args)),
      resultJson: JSON.parse(JSON.stringify(result ?? {})),
      undoJson: undoJson ? JSON.parse(JSON.stringify(undoJson)) : undefined,
    },
  });

  return { ok: true, result, logId: log.id };
}
