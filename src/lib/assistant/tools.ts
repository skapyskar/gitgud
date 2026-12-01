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

export const ASSISTANT_TOOLS = [
  { name: "get_scene", description: "Get current user stats, tasks, habits, and active screen context." },
  { name: "create_task", description: "Create a new task in Dump (BACKLOG), Today's Ops (DAILY), or Habits (WEEKLY)." },
  { name: "update_task", description: "Update task title, tier (S/A/B/C), duration, schedule, or type." },
  { name: "delete_task", description: "Delete a task by ID (requires user confirmation)." },
  { name: "complete_task", description: "Mark a task completed and award XP/coins." },
  { name: "uncomplete_task", description: "Undo task completion." },
  { name: "plan_schedule", description: "Generate a non-overlapping schedule plan for remaining tasks today." },
  { name: "get_fam_info", description: "Get user's Fam memberships, roles, and pending invites." },
  { name: "undo_last_action", description: "Undo the most recent reversible assistant action." },
] as const;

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
        today: today.toISOString(),
        user: { ...user, rank: rank.title, levelProgress: progress },
        pendingTasks: tasks.filter((t) => !t.isCompleted),
        completedTasks: tasks.filter((t) => t.isCompleted).slice(0, 10),
        pendingSyncCount: scene.pendingSyncCount ?? 0,
      };
      break;
    }

    case "create_task": {
      const created = await createTaskForUser(userId, args as unknown as CreateTaskInput);
      undoJson = { operation: "DELETE_TASK", taskId: created.id };
      result = created;
      break;
    }

    case "update_task": {
      const before = await prisma.task.findFirst({ where: { id: args.taskId as string, userId } });
      const updated = await updateTaskForUser(userId, args as unknown as UpdateTaskInput);
      if (before) {
        undoJson = {
          operation: "UPDATE_TASK",
          taskId: before.id,
          title: before.title,
          tier: before.tier,
          type: before.type,
          scheduledDate: before.scheduledDate,
          allocatedDuration: before.allocatedDuration,
        };
      }
      result = updated;
      break;
    }

    case "delete_task": {
      result = await deleteTaskForUser(userId, args.taskId as string);
      break;
    }

    case "complete_task": {
      result = await completeTaskForUser(userId, args.taskId as string, {
        durationMet: args.durationMet as boolean | undefined,
        count: args.count as number | undefined,
      });
      undoJson = { operation: "UNCOMPLETE_TASK", taskId: args.taskId };
      break;
    }

    case "uncomplete_task": {
      result = await uncompleteTaskForUser(userId, args.taskId as string, (args.count as number | undefined) ?? 1);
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
      const proposed = tasks.map((t) => {
        const mins = t.allocatedDuration ?? 30;
        const start = new Date(cursor);
        const end = new Date(cursor.getTime() + mins * 60_000);
        cursor = new Date(end.getTime() + 10 * 60_000); // 10m buffer
        return {
          taskId: t.id,
          title: t.title,
          tier: t.tier,
          start: start.toISOString(),
          end: end.toISOString(),
          durationMinutes: mins,
        };
      });
      result = { proposedSchedule: proposed };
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
