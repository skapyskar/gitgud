"use client";

import { COMMAND_HELP, type LocalCommand } from "@/lib/assistant/localCommands";
import { dayKey, dayStart } from "@/lib/dates";
import { levelProgress } from "@/lib/gamification";
import { getOfflineSnapshot } from "@/lib/offline/syncEngine";
import { completeTask, createTask, deleteTask, getActiveOfflineUserId, uncompleteTask, updateTask } from "./taskApi";

export type DeleteProposal = { taskId: string; title: string; version: number; expiresAt: number };
type Reply = { text: string; deleteProposal?: DeleteProposal };
type TaskRecord = Record<string, unknown> & { id: string; title: string; version: number };

function isTask(row: Record<string, unknown>): row is TaskRecord {
  return typeof row.id === "string" && typeof row.title === "string" && typeof row.version === "number";
}

function normalized(value: string) {
  return value.normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " ");
}

function dateKey(value: unknown) {
  const date = new Date(String(value ?? ""));
  return Number.isNaN(date.getTime()) ? null : dayKey(date);
}

function dueTime(value: unknown) {
  const time = new Date(String(value ?? "")).getTime();
  return Number.isFinite(time) ? time : Infinity;
}

const reviewSync = "The change needs attention. Open the sync indicator to review it.";

export async function runLocalTaskCommand(userId: string, command: LocalCommand, selectedId?: string): Promise<Reply> {
  if (command.kind === "help") return { text: COMMAND_HELP };
  const snapshot = await getOfflineSnapshot(userId);
  if (getActiveOfflineUserId() !== userId || snapshot.userProfile?.id !== userId) {
    return { text: "Open your synced GitGud account to use task commands." };
  }
  const now = new Date();
  const today = dayKey(now);
  const tomorrow = dayStart(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tasks = snapshot.tasks.filter(isTask);
  const templateInstances = new Set(tasks.filter(task => dateKey(task.scheduledDate) === today).map(task => task.templateId));
  const activeTasks = tasks.filter(task => task.type !== "WEEKLY" || !templateInstances.has(task.id));
  if (command.kind === "progress") {
    const xp = Number(snapshot.userProfile.xp ?? 0);
    const progress = levelProgress(xp);
    return { text: `Level ${progress.level}, ${xp} confirmed XP, ${Number(snapshot.userProfile.streakDays ?? 0)}-day streak. ${progress.remaining} XP to the next level.` };
  }
  if (command.kind === "next") {
    const due = (task: TaskRecord) => Math.min(dueTime(task.deadline), dueTime(task.deadlineTime));
    const rank = (task: TaskRecord) => ({ S: 0, A: 1, B: 2, C: 3 })[task.tier as "S" | "A" | "B" | "C"] ?? 4;
    const next = activeTasks.filter(task => task.isCompleted !== true).filter(task => {
      if (task.type === "WEEKLY") return String(task.repeatDays ?? "").split(",").includes(String(now.getDay()));
      const scheduled = dateKey(task.scheduledDate);
      return due(task) < now.getTime() || (scheduled !== null && scheduled <= today);
    }).sort((a, b) => Number(due(b) < now.getTime()) - Number(due(a) < now.getTime()) ||
      rank(a) - rank(b) || due(a) - due(b))[0];
    return { text: next ? `I'd start with “${next.title}” (tier ${String(next.tier)}).` : "No open tasks are due today. Say “show my backlog” to see unscheduled work." };
  }
  if (command.kind === "list") {
    const date = command.list === "tomorrow" ? tomorrow : now;
    const listedDay = dayKey(date);
    const listedTemplates = new Set(tasks.filter(task => dateKey(task.scheduledDate) === listedDay).map(task => task.templateId));
    const pending = tasks.filter(task => task.isCompleted !== true && (task.type !== "WEEKLY" || !listedTemplates.has(task.id)));
    const matches = pending.filter(task => {
      if (command.list === "all") return true;
      if (command.list === "backlog") return task.type === "BACKLOG";
      const scheduled = dateKey(task.scheduledDate);
      if (command.list === "overdue") {
        return task.type !== "WEEKLY" && (Math.min(dueTime(task.deadline), dueTime(task.deadlineTime)) < now.getTime() ||
          (scheduled !== null && scheduled < today));
      }
      return task.type === "WEEKLY" ? String(task.repeatDays ?? "").split(",").includes(String(date.getDay())) :
        scheduled === listedDay || dateKey(task.deadline) === listedDay || dateKey(task.deadlineTime) === listedDay;
    });
    if (!matches.length) return { text: "No matching open tasks on this device." };
    const names = matches.slice(0, 8).map(task => {
      const progress = Number(task.frequency ?? 1) > 1 ? ` (${Number(task.completedFrequency ?? 0)}/${task.frequency})` : "";
      return `• ${task.title}${progress}`;
    });
    if (matches.length > names.length) names.push(`Plus ${matches.length - names.length} more in Tasks.`);
    return { text: names.join("\n") };
  }
  if (command.kind === "create") {
    const fields = command.list === "backlog" ? { type: "BACKLOG" } :
      command.list === "daily habit" ? { type: "WEEKLY", repeatDays: "0,1,2,3,4,5,6" } :
      { type: "DAILY", scheduledDate: (command.list === "tomorrow" ? tomorrow : dayStart(now)).toISOString() };
    const destination = command.list === "backlog" ? "to Backlog" :
      command.list === "daily habit" ? "as a daily habit" : `for ${command.list}`;
    const result = await createTask({ title: command.title, ...fields });
    return { text: result?.success ? `Saved “${command.title}” ${destination}.` : reviewSync };
  }
  if (!("target" in command)) return { text: COMMAND_HELP };
  const target = normalized(command.target);
  const useSelection = /^(?:this|that)(?: (?:task|quest))?$/.test(target);
  const progressCommand = command.kind === "complete" || command.kind === "undo";
  const matches = useSelection ? tasks.filter(task => task.id === selectedId) :
    (progressCommand ? activeTasks : tasks).filter(task => normalized(task.title) === target);
  if (matches.length > 1) return { text: "Several tasks have that exact title. Open the intended task and tap Ask assistant, then use “this task”." };
  if (!matches.length) {
    return { text: useSelection ? "Open the intended task and tap Ask assistant first." :
      "I couldn't find that exact task title. Say “show tasks” for names, or open a task and tap Ask assistant." };
  }
  let task = matches[0];
  if (progressCommand && task.type === "WEEKLY") {
    task = tasks.find(row => row.templateId === task.id && dateKey(row.scheduledDate) === today) ?? task;
  }
  if (command.kind === "delete") {
    return { text: `Delete “${task.title}”? Completed progress and its rewards may be removed.`, deleteProposal: {
      taskId: task.id, title: task.title, version: task.version, expiresAt: Date.now() + 5 * 60_000,
    } };
  }
  if (command.kind === "move") {
    if (task.type === "WEEKLY" || task.templateId) return { text: "Change repeat days in the habit editor." };
    if (task.isCompleted === true) return { text: "This task is already complete." };
    if (task.plannedStartTime || task.plannedEndTime) return { text: "This task has a timed slot. Use the scheduler to move it." };
    const result = await updateTask({ taskId: task.id, expectedVersion: task.version, type: "DAILY",
      scheduledDate: (command.day === "tomorrow" ? tomorrow : dayStart(now)).toISOString() });
    return { text: result?.success ? `Moved “${task.title}” to ${command.day}.` : reviewSync };
  }
  if (command.kind === "rename" || command.kind === "prioritize") {
    if (command.kind === "rename" && (!command.title || command.title.length > 200)) {
      return { text: "Choose a title of 1 to 200 characters." };
    }
    const fields = command.kind === "rename" ? { title: command.title } : { tier: command.tier };
    const result = await updateTask({ taskId: task.id, expectedVersion: task.version, ...fields });
    const text = command.kind === "rename" ? `Renamed “${task.title}” to “${command.title}”.` :
      `Set “${task.title}” to tier ${command.tier}.`;
    return { text: result?.success ? text : reviewSync };
  }
  if (command.kind === "undo") {
    if (Number(task.completedFrequency ?? 0) < 1) return { text: "This task has no logged progress to undo." };
    const result = await uncompleteTask(task.id, 1, task.version);
    return { text: result?.success ? `Undid one completion for “${task.title}”.` : reviewSync };
  }
  if (task.isCompleted === true) return { text: "This task is already complete." };
  if (task.type === "WEEKLY" && !String(task.repeatDays ?? "").split(",").includes(String(now.getDay()))) {
    return { text: "This habit isn’t scheduled for today." };
  }
  const durationMet = Number(task.allocatedDuration ?? 0) > 0 &&
    window.confirm(`Did you spend at least ${task.allocatedDuration} minutes on “${task.title}”?`);
  const result = await completeTask({ taskId: task.id, durationMet, expectedVersion: task.version });
  return { text: result?.success ? `Logged one completion for “${task.title}”.` : reviewSync };
}

export async function approveLocalDelete(userId: string, proposal: DeleteProposal): Promise<string> {
  const snapshot = await getOfflineSnapshot(userId);
  if (getActiveOfflineUserId() !== userId || snapshot.userProfile?.id !== userId || Date.now() >= proposal.expiresAt) {
    return "This approval expired. Ask again.";
  }
  const task = snapshot.tasks.find(row => row.id === proposal.taskId);
  if (!task || task.version !== proposal.version || task.title !== proposal.title) return "That task changed. Ask again.";
  const result = await deleteTask(proposal.taskId, proposal.version);
  return result?.success ? `Deleted “${proposal.title}”.` : reviewSync;
}
