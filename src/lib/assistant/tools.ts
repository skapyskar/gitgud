import { planWithinWindow, type TimeWindow } from "./schedule";
import { proposeChanges, proposeTimetable } from "./approval";
import { Prisma } from "../../../prisma/generated/client";
import { prisma } from "@/lib/db";
import { dayLogKey, dayStart } from "@/lib/dates";
import { levelProgress, rankForLevel } from "@/lib/gamification";
import {
  completeTaskForUser,
  createTaskForUser,
  type CreateTaskInput,
  type UpdateTaskInput,
} from "@/lib/services/taskService";

export interface SceneContext {
  screen: "overview" | "habits" | "dump" | "fam" | "focus" | string;
  selectedTaskId?: string | null;
  selectedFamId?: string | null;
  activeDate?: string | null;
  pendingSyncCount?: number;
  availability?: TimeWindow;
  timeZone?: string;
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
    name: "preview_timetable",
    description: "Preview adding a timetable. Use one entry per period and preserve its venue. DAILY goes to a dated task, WEEKLY repeats on that weekday, BACKLOG goes to Dump.",
    parameters: { type: "object", required: ["items"], properties: { items: { type: "array", items: {
      type: "object", required: ["title", "destination", "tier", "start", "end"], properties: {
        title: { type: "string" }, venue: { type: "string" },
        destination: { type: "string", enum: ["DAILY", "WEEKLY", "BACKLOG"] },
        tier: { type: "string", enum: ["S", "A", "B", "C"] },
        start: { type: "string", description: "ISO timestamp with UTC offset, using the timetable's local date and time." },
        end: { type: "string", description: "ISO timestamp with UTC offset on the same local date." },
      },
    } } } },
  },
  {
    name: "get_scene",
    description: "Get current user stats, tasks, habits, and active screen context.",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "get_productivity",
    description: "Read XP, completed tasks, and streak history for the last 1 to 30 days.",
    parameters: { type: "object", properties: { days: { type: "number" } }, required: ["days"] },
  },
  {
    name: "create_task",
    description: "Create a new task in Dump (BACKLOG), Today's Ops (DAILY), or Habits (WEEKLY).",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", description: "Task title" },
        venue: { type: "string", description: "Optional location or venue" },
        type: { type: "string", enum: ["DAILY", "BACKLOG", "WEEKLY"] },
        tier: { type: "string", enum: ["S", "A", "B", "C"] },
        category: { type: "string", enum: ["DEV", "ACADEMICS", "HEALTH", "LIFE"] },
        allocatedDuration: { type: "number", description: "Duration in minutes" },
        frequency: { type: "number", description: "Required repetitions, between 1 and 50" },
        scheduledDate: { type: "string", description: "ISO date or date-time for a daily task. Defaults to today." },
        deadline: { type: "string", description: "ISO date or date-time" },
        repeatDays: { type: "string", description: "Required for weekly habits. Comma-separated weekdays numbered 0 (Sunday) through 6." },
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
        venue: { type: "string", description: "Location or venue" },
        type: { type: "string", enum: ["DAILY", "BACKLOG", "WEEKLY"] },
        tier: { type: "string", enum: ["S", "A", "B", "C"] },
        scheduledDate: { type: "string", description: "ISO date string" },
        deadline: { type: "string", description: "ISO date or date-time" },
        frequency: { type: "number", description: "Required repetitions, between 1 and 50" },
        repeatDays: { type: "string", description: "Comma-separated weekdays numbered 0 (Sunday) through 6." },
        allocatedDuration: { type: "number" },
      },
      required: ["taskId"],
    },
  },
  {
    name: "delete_task",
    description: "Request user approval to delete a task.",
    parameters: {
      type: "object",
      properties: {
        taskId: { type: "string" },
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

  const schema = ASSISTANT_TOOLS.find(t => t.name === toolName)?.parameters;
  if (!schema || !args || typeof args !== "object" || Array.isArray(args) ||
      Object.keys(args).some(key => !Object.hasOwn(schema.properties, key)) ||
      schema.required?.some(key => args[key] == null)) {
    return { ok: false, result: { error: "Unknown tool or invalid arguments" } };
  }
  for (const [key, value] of Object.entries(args)) {
    const rule = schema.properties[key] as { type: string; enum?: string[] };
    if ((rule.type === "array" ? !Array.isArray(value) : typeof value !== rule.type) ||
        (rule.enum && !rule.enum.includes(String(value))) ||
        (rule.type === "number" && (!Number.isSafeInteger(value) || Number(value) < 1)) ||
        (typeof value === "string" && (!value.trim() || value.length > 500))) {
      return { ok: false, result: { error: "Invalid value for " + key } };
    }
  }
  if (["scheduledDate", "deadline"].some(key => key in args && !Number.isFinite(Date.parse(String(args[key])))) ||
      (args.repeatDays !== undefined && !/^[0-6](,[0-6]){0,6}$/.test(String(args.repeatDays))) ||
      Number(args.frequency) > 50) return { ok: false, result: { error: "Invalid task schedule or repetition count" } };
  switch (toolName) {
    case "preview_timetable":
      return { ok: true, result: await proposeTimetable(userId, args.items) };
    case "get_scene": {
      const today = dayStart();
      const around = new Date(scene.activeDate ?? today);
      const windowStart = Number.isFinite(+around) ? new Date(+around - 86_400_000) : today;
      const windowEnd = new Date(+windowStart + 15 * 86_400_000);
      const [user, pendingTasks, completedTasks, selectedTask, scheduledCommitments] = await Promise.all([
        prisma.user.findUnique({
          where: { id: userId },
          select: { id: true, name: true, username: true, xp: true, level: true, coins: true, streakDays: true },
        }),
        prisma.task.findMany({
          where: { userId, isCompleted: false },
          orderBy: [{ plannedDate: "asc" }, { id: "asc" }],
          select: { id: true, title: true, tier: true, type: true, deadline: true,
            scheduledDate: true, deadlineTime: true, allocatedDuration: true, frequency: true, completedFrequency: true },
          take: 40,
        }),
        prisma.task.findMany({
          where: { userId, isCompleted: true }, orderBy: [{ completedAt: "desc" }, { id: "asc" }],
          select: { id: true, title: true, completedAt: true }, take: 10,
        }),
        scene.selectedTaskId ? prisma.task.findFirst({
          where: { userId, id: scene.selectedTaskId },
          select: { id: true, title: true, type: true, tier: true, isCompleted: true,
            scheduledDate: true, deadline: true, frequency: true, completedFrequency: true },
        }) : null,
        prisma.task.findMany({
          where: { userId, OR: [
            { type: "WEEKLY", plannedStartTime: { not: null }, plannedEndTime: { not: null } },
            { type: "DAILY", plannedStartTime: { lt: windowEnd }, plannedEndTime: { gt: windowStart } },
          ] },
          select: { title: true, type: true, repeatDays: true, plannedStartTime: true, plannedEndTime: true },
          orderBy: { plannedStartTime: "asc" }, take: 120,
        }),
      ]);
      const progress = levelProgress(user?.xp ?? 0);
      const rank = rankForLevel(progress.level);
      result = {
        screen: scene.screen,
        selectedTask,
        activeDate: scene.activeDate ?? today.toISOString(),
        today: today.toISOString(),
        timeZone: scene.timeZone, availability: scene.availability,
        user: { ...user, rank: rank.title, levelProgress: progress },
        pendingTasks,
        scheduledCommitments,
        completedTasks,
        pendingSyncCount: scene.pendingSyncCount ?? 0,
      };
      break;
    }

    case "get_productivity": {
      const days = Number(args.days);
      if (days > 30) return { ok: false, result: { error: "Choose between 1 and 30 days" } };
      const today = dayStart();
      const firstDay = new Date(today);
      firstDay.setDate(firstDay.getDate() - days + 1);
      const logs = await prisma.dayLog.findMany({
        where: { userId, date: { gte: firstDay, lte: today } },
        select: { date: true, totalXP: true, tasksDone: true, streakAtEnd: true },
        orderBy: { date: "asc" },
        take: days,
      });
      result = { days, activity: logs.map(({ date, ...log }) => ({ date: dayLogKey(date), ...log })),
        xp: logs.reduce((total, log) => total + log.totalXP, 0),
        completedTasks: logs.reduce((total, log) => total + log.tasksDone, 0) };
      break;
    }

    case "create_task": {
      if (typeof args.title !== "string" || !args.title.trim()) {
        return { ok: false, result: { error: "Invalid argument: title is required" } };
      }
      const input = args as unknown as CreateTaskInput;
      const type = input.type ?? "DAILY";
      if (type === "WEEKLY" && !input.repeatDays) return { ok: false, result: { error: "Choose repeat days for this habit" } };
      const created = await createTaskForUser(userId, {
        ...input, type, ...(type === "DAILY" && !input.scheduledDate && { scheduledDate: dayStart() }),
      });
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
      result = await proposeChanges(userId, [{ kind: "update", taskId: before.id, input: args as unknown as UpdateTaskInput }]);
      break;
    }

    case "delete_task": {
      if (typeof args.taskId !== "string" || !args.taskId) {
        return { ok: false, result: { error: "Invalid argument: taskId is required" } };
      }
      const target = await prisma.task.findFirst({ where: { id: args.taskId, userId } });
      if (!target) return { ok: false, result: { error: "Task not found" } };
      result = await proposeChanges(userId, [{ kind: "delete", taskId: target.id }]);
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
      undoJson = { operation: "UNCOMPLETE_TASK", taskId: (result as {task: {id:string}}).task.id, count: args.count ?? 1 };
      break;
    }

    case "uncomplete_task": {
      if (typeof args.taskId !== "string" || !args.taskId) {
        return { ok: false, result: { error: "Invalid argument: taskId is required" } };
      }
      result = await proposeChanges(userId, [{ kind: "undo_progress", taskId: args.taskId, count: Number(args.count ?? 1) }]);
      break;
    }

    case "plan_schedule": {
      if (!scene.availability) return { ok: false, result: { error: "Select available hours first" } };
      const window = scene.availability;
      const [tasks, busy] = await Promise.all([
        prisma.task.findMany({ where: { userId, isCompleted: false, plannedStartTime: null,
          type: { in: ["DAILY", "BACKLOG"] } }, orderBy: [{ deadline: "asc" }, { tier: "asc" }, { id: "asc" }], take: 50 }),
        prisma.task.findMany({ where: { userId, plannedStartTime: { lt: new Date(window.end) },
          plannedEndTime: { gt: new Date(window.start) } }, select: { plannedStartTime: true, plannedEndTime: true } }),
      ]);
      result = { previewOnly: true, ...planWithinWindow(tasks, busy.map(b => ({
        start: b.plannedStartTime!.toISOString(), end: b.plannedEndTime!.toISOString() })), window) };
      break;
    }

    case "apply_schedule_plan": {
      const items = Array.isArray(args.items) ? (args.items as ScheduleSlot[]) : [];
      if (!items.length || items.length > 30 || items.some(i => !i || typeof i.taskId !== "string" || typeof i.start !== "string" || typeof i.end !== "string")) {
        return { ok: false, result: { error: "No schedule items provided" } };
      }
      if (!scene.availability || items.some(i => Date.parse(i.start) < Date.parse(scene.availability!.start) ||
          Date.parse(i.end) > Date.parse(scene.availability!.end))) {
        return { ok: false, result: { error: "Plan exceeds selected availability" } };
      }
      const check = validateScheduleSlots(items);
      if (!check.valid) {
        return { ok: false, result: { error: check.reason } };
      }
      result = await proposeChanges(userId, items.map(item => ({ kind: "update", taskId: item.taskId,
        input: { taskId: item.taskId, type: "DAILY", scheduledDate: item.start,
          plannedStartTime: item.start, plannedEndTime: item.end } })));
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
        where: { userId, undone: false, undoJson: { not: Prisma.DbNull } },
        orderBy: { createdAt: "desc" },
      });
      if (!last || !last.undoJson) {
        result = { undone: false, reason: "No reversible action found" };
        break;
      }
      const undo = last.undoJson as Record<string, unknown>;
      if (undo.operation === "DELETE_TASK") {
        result = await proposeChanges(userId, [{ kind: "delete", taskId: String(undo.taskId) }], last.id);
      } else if (undo.operation === "UNCOMPLETE_TASK") {
        result = await proposeChanges(userId, [{ kind: "undo_progress", taskId: String(undo.taskId), count: Number(undo.count ?? 1) }], last.id);
      } else if (undo.operation === "UPDATE_TASK") {
        result = await proposeChanges(userId, [{ kind: "update", taskId: String(undo.taskId), input: undo as unknown as UpdateTaskInput }], last.id);
      } else return { ok: false, result: { error: "Unsupported undo operation" } };
      break;
    }

    default:
      return { ok: false, result: { error: `Unknown tool: ${toolName}` } };
  }

  if (!undoJson) return { ok: true, result };
  const log = await prisma.assistantActionLog.create({
    data: {
      userId,
      toolName,
      argsJson: JSON.parse(JSON.stringify(args)),
      resultJson: JSON.parse(JSON.stringify(result ?? {})),
      undoJson: JSON.parse(JSON.stringify(undoJson)),
    },
  });

  return { ok: true, result, logId: log.id };
}
