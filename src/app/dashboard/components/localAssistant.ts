"use client";

import { COMMAND_HELP, resolveLocalTaskMetadataUpdates, resolveWeekdayDate, taskReference, type LocalCommand, type TaskCommand } from "@/lib/assistant/localCommands";
import { dayKey, dayStart, daysBetween } from "@/lib/dates";
import { formatProgressSummary } from "@/lib/gamification";
import { formatPendingSyncSummary } from "@/lib/assistant/syncStatus";
import { formatOfflineTaskDetails, formatTaskScheduleDetails, rankOfflineTaskTitleCandidates, recommendNextOfflineTask, searchOfflineTasks } from "@/lib/assistant/localTaskSearch";
import { describeLocalMutation } from "@/lib/assistant/mutationOutcome";
import { getOfflineSnapshot, getSyncStatus, synchronizeNow } from "@/lib/offline/syncEngine";
import { getOutbox } from "@/lib/offline/db";
import { completeTask, createAndUpdateTasks, createTask, createTasks, deleteTask, getActiveOfflineUserId, setHabitOccurrenceSkipped, uncompleteTask, updateTask, updateTasks } from "./taskApi";

export type DeleteProposal = { taskId: string; title: string; version: number; expiresAt: number };
export type TaskChoice = { taskId: string; title: string; label: string; version: number };
export type FollowUpOffer = { label: string; command: LocalCommand };
type Reply = { text: string; deleteProposal?: DeleteProposal; taskId?: string; choices?: TaskChoice[]; command?: TaskCommand;
  offer?: FollowUpOffer; reason?: string };
type TaskRecord = Record<string, unknown> & { id: string; title: string; version: number; venue?: unknown; plannedStartTime?: unknown; plannedEndTime?: unknown };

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

export async function runLocalTaskCommand(userId: string, command: LocalCommand, selectedId?: string, choice?: TaskChoice): Promise<Reply> {
  if (command.kind === "greet") return { text: "Hey! Want to see what’s on your plate today?",
    offer: { label: "Show tasks for today", command: { kind: "list", list: "today" } } };
  if (command.kind === "thanks") return { text: "Anytime. I’m here if you want to tackle the next thing." };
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
  if (command.kind === "syncStatus") {
    const [status, outbox] = await Promise.all([getSyncStatus(userId), getOutbox(userId)]);
    const text = formatPendingSyncSummary(outbox, tasks);
    return { text: outbox.length === 0 && status.state !== "synced" ?
      `There are no queued task changes. Sync status: ${status.state.replaceAll("_", " ")}.` : text };
  }
  if (command.kind === "retrySync") {
    if (typeof navigator !== "undefined" && !navigator.onLine) return { text: "This device is offline. Your changes remain saved here; reconnect, then ask me to sync again." };
    const before = await getSyncStatus(userId);
    if (before.conflicts.length) return { text: `${before.conflicts.length} queued change${before.conflicts.length === 1 ? " needs" : "s need"} review in the sync panel. I left conflicted or rejected changes untouched.` };
    if (before.pendingCount === 0) return { text: "There are no queued changes to sync; this device is up to date." };
    try {
      await synchronizeNow(userId);
      if (getActiveOfflineUserId() !== userId) return { text: "The active account changed before sync finished. Open the sync panel to check the current account." };
      const after = await getSyncStatus(userId);
      if (after.state === "synced") return { text: "Your queued changes have synced." };
      if (after.conflicts.length) return { text: `${after.conflicts.length} queued change${after.conflicts.length === 1 ? " needs" : "s need"} review in the sync panel. I did not retry those conflicts.` };
      return { text: `${after.pendingCount} change${after.pendingCount === 1 ? " is" : "s are"} still waiting to sync. Check the sync panel for its current status.` };
    } catch {
      return { text: "I couldn’t finish syncing. Your local changes are still saved; check the sync panel before trying again." };
    }
  }
  if (command.kind === "progress") {
    const sync = await getSyncStatus(userId);
    return { text: formatProgressSummary({
      xp: Number(snapshot.userProfile.xp ?? 0), coins: Number(snapshot.userProfile.coins ?? 0),
      streakDays: Number(snapshot.userProfile.streakDays ?? 0), synced: sync.state === "synced",
    }) };
  }
  if (command.kind === "next") {
    const recommendation = recommendNextOfflineTask(activeTasks, now);
    if (!recommendation) return { text: "Nothing is scheduled for today or overdue. Want to check upcoming tasks or your backlog?",
      offer: { label: "Show my backlog", command: { kind: "list", list: "backlog" } } };
    const { task, reason: reasonCode } = recommendation;
    const reason = reasonCode === "overdue" ? "It’s overdue" : reasonCode === "scheduled-today" ? "It’s scheduled for today" :
      reasonCode === "upcoming" ? "It’s your next scheduled task" : "Your next task is in the backlog";
    return { text: `I’d start with “${task.title}”. ${reason}.`, taskId: task.id,
      reason: `I considered its schedule, deadline and priority. “${task.title}” came out on top.` };
  }
  if (command.kind === "list") {
    const date = command.list === "tomorrow" ? tomorrow : new Date(now);
    if (command.list === "weekday") {
      date.setTime(resolveWeekdayDate(date, command.weekday, command.nextWeek).getTime());
    }
    const listedDay = dayKey(date);
    const listedTemplates = new Set(tasks.filter(task => dateKey(task.scheduledDate) === listedDay).map(task => task.templateId));
    const pending = tasks.filter(task => task.isCompleted !== true && (task.type !== "WEEKLY" || !listedTemplates.has(task.id)));
    const matches = command.list === "habits" ? tasks.filter(task => task.type === "WEEKLY" && task.isCompleted !== true) : pending.filter(task => {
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
    const dayLabel = command.list === "weekday" ?
      `${["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][command.weekday]}${command.nextWeek ? " next week" : ""}` :
      command.list === "tomorrow" ? "tomorrow" : command.list === "today" ? "today" : null;
    if (!matches.length) return { text: dayLabel ? `You’re clear for ${dayLabel}. Want to check another day or your backlog?` : "You’re clear here. Want to check another day or your backlog?" };
    const names = matches.slice(0, 8).map(task => {
      const progress = Number(task.frequency ?? 1) > 1 ? ` (${Number(task.completedFrequency ?? 0)}/${task.frequency})` : "";
      const details = formatTaskScheduleDetails(task);
      return `• ${task.title}${progress}${details ? ` · ${details}` : ""}`;
    });
    if (matches.length > names.length) names.push(`Plus ${matches.length - names.length} more in Tasks.`);
    const intro = dayLabel ? `You have ${matches.length} open ${matches.length === 1 ? "task" : "tasks"} for ${dayLabel}.` :
      matches.length === 1 ? "There’s one open task." : `You have ${matches.length} open tasks.`;
    return { text: [intro, ...names].join("\n"), ...(matches.length === 1 && { taskId: matches[0].id }) };
  }
  if (command.kind === "search") {
    const result = searchOfflineTasks(tasks, command.query, command.list, {
      status: command.status, tier: command.tier, category: command.category, sortBy: command.sortBy, referenceDate: now,
    });
    if (!result.total) return { text: command.query ?
      `I couldn't find an open task matching “${command.query}” in ${command.list === "all" ? "your tasks" : `your ${command.list}`}.` :
      `No tasks match those filters in ${command.list === "all" ? "your tasks" : `your ${command.list}`}.` };
    const rows = result.matches.map(task => {
      const details = [task.type === "BACKLOG" ? "Backlog" : task.type === "WEEKLY" ? "Habit" : null,
        typeof task.tier === "string" ? `Tier ${task.tier}` : null,
        typeof task.venue === "string" && task.venue.trim() ? task.venue.trim() : null].filter(Boolean);
      return `• ${task.title}${details.length ? ` · ${details.join(" · ")}` : ""}`;
    });
    if (result.total > rows.length) rows.push(`Plus ${result.total - rows.length} more. Narrow your search to see fewer matches.`);
    const statusLabel = command.status === "completed" ? "completed" : command.status === "all" ? "total" : "open";
    return { text: [`Found ${result.total} ${statusLabel} ${result.total === 1 ? "task" : "tasks"}${command.sortBy ? `, sorted by ${command.sortBy}` : ""}.`, ...rows].join("\n") };
  }
  if (command.kind === "create") {
    const fields = command.list === "backlog" ? { type: "BACKLOG" } :
      command.list === "daily habit" || command.list === "weekly habit" ?
        { type: "WEEKLY", repeatDays: command.repeatDays ?? "0,1,2,3,4,5,6" } :
      { type: "DAILY", scheduledDate: (command.list === "tomorrow" ? tomorrow : dayStart(now)).toISOString() };
    const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    const destination = command.list === "backlog" ? "to Backlog" :
      command.list === "daily habit" ? "as a daily habit" : command.list === "weekly habit" ?
        `as a habit on ${String(command.repeatDays ?? "").split(",").map(Number).map(day => weekdays[day]).filter(Boolean).join(", ")}` :
        `for ${command.list}`;
    const result = await createTask({ title: command.title, ...fields });
    return { text: describeLocalMutation(result, `Saved “${command.title}” ${destination}.`, reviewSync), taskId: result?.task.id };
  }
  if (command.kind === "compound") {
    if (command.actions.every(action => action.kind === "create")) {
      const payloads = command.actions.map(action => {
      const fields = action.list === "backlog" ? { type: "BACKLOG" } :
        action.list === "daily habit" || action.list === "weekly habit" ?
          { type: "WEEKLY", repeatDays: action.repeatDays ?? "0,1,2,3,4,5,6" } :
          { type: "DAILY", scheduledDate: (action.list === "tomorrow" ? tomorrow : dayStart(now)).toISOString() };
      return { title: action.title, ...fields };
      });
      const result = await createTasks(payloads);
      if (!result) return { text: "I couldn’t queue the complete set of tasks on this account, so no task was added." };
      const lines = command.actions.map(action => action.kind === "create" ?
        `• “${action.title}” (${action.list === "backlog" ? "Backlog" : action.list === "daily habit" || action.list === "weekly habit" ? "habit" : action.list})` : "");
      return { text: `Queued ${command.actions.length} items on this device. They’ll sync individually when the connection is available; check sync status for server confirmation.\n${lines.join("\n")}` };
    }
    if (command.actions.every(action => action.kind === "rename" || action.kind === "prioritize")) {
      const resolution = resolveLocalTaskMetadataUpdates(command.actions, tasks);
      if ("error" in resolution) {
        if (resolution.error === "missing_or_ambiguous") return { text: `I couldn’t uniquely match “${resolution.target}”. No changes were queued. Use the exact title for each task.` };
        if (resolution.error === "conflicting") return { text: `I heard conflicting changes for “${resolution.target}”. Nothing was changed.` };
        return { text: "I couldn’t safely interpret every change, so nothing was queued." };
      }
      const result = await updateTasks(resolution.updates);
      if (!result) return { text: "I couldn’t queue all of those changes against the latest task versions, so nothing was changed." };
      const lines = resolution.updates.map(update => {
        const task = tasks.find(row => row.id === update.taskId)!;
        return `• “${task.title}”${update.title ? ` → “${update.title}”` : ""}${update.tier ? ` · tier ${update.tier}` : ""}`;
      });
      return { text: `${describeLocalMutation(result, `Queued updates for ${resolution.updates.length} tasks.`, reviewSync)}\n${lines.join("\n")}` };
    }
    if (command.actions.some(action => action.kind === "create") &&
      command.actions.some(action => action.kind === "rename" || action.kind === "prioritize")) {
      const resolution = resolveLocalTaskMetadataUpdates(command.actions.filter((action): action is Extract<LocalCommand, { kind: "rename" | "prioritize" }> =>
        action.kind === "rename" || action.kind === "prioritize"), tasks);
      if ("error" in resolution) {
        if (resolution.error === "missing_or_ambiguous") return { text: `I couldn’t uniquely match “${resolution.target}”. No changes were queued. Use the exact title for each task.` };
        if (resolution.error === "conflicting") return { text: `I heard conflicting changes for “${resolution.target}”. Nothing was changed.` };
        return { text: "I couldn’t safely interpret every change, so nothing was queued." };
      }
      const payloads = command.actions.filter((action): action is Extract<LocalCommand, { kind: "create" }> => action.kind === "create")
        .map(action => action.list === "backlog" ? { title: action.title, type: "BACKLOG" } :
          action.list === "daily habit" || action.list === "weekly habit" ?
            { title: action.title, type: "WEEKLY", repeatDays: action.repeatDays ?? "0,1,2,3,4,5,6" } :
            { title: action.title, type: "DAILY", scheduledDate: (action.list === "tomorrow" ? tomorrow : dayStart(now)).toISOString() });
      const result = await createAndUpdateTasks(payloads, resolution.updates);
      if (!result) return { text: "I couldn’t queue that entire request against the latest task versions, so no changes were queued." };
      return { text: describeLocalMutation(result,
        `Queued ${payloads.length} new item${payloads.length === 1 ? "" : "s"} and ${resolution.updates.length} task update${resolution.updates.length === 1 ? "" : "s"}.`, reviewSync) };
    }
    return { text: "I couldn’t safely interpret every part of that request, so I made no changes." };
  }
  if (!("target" in command)) return { text: COMMAND_HELP };
  const target = normalized(command.target);
  const useSelection = taskReference(target) === "current";
  const progressCommand = command.kind === "complete" || command.kind === "undo";
  const eligible = progressCommand ? activeTasks : tasks;
  const matches = choice ? tasks.filter(task => task.id === choice.taskId && task.version === choice.version) :
    useSelection ? tasks.filter(task => task.id === selectedId) : eligible.filter(task => normalized(task.title) === target);
  if (choice && matches.length === 0) return { text: "That task changed while we were talking. Ask me again and I’ll check the latest version." };
  if (!useSelection && !choice && matches.length !== 1) {
    const candidates = matches.length ? matches : target.length >= 3 ?
      eligible.filter(task => normalized(task.title).includes(target)) : rankOfflineTaskTitleCandidates(eligible, target);
    if (candidates.length > 5) return { text: "I found several possible matches. Tell me a few more words from the task’s title." };
    if (candidates.length) return {
      text: candidates.length === 1 ? `Did you mean “${candidates[0].title}”?` : "Which task did you mean? Pick one below or say its number.",
      command,
      choices: candidates.map((task, index) => ({
        taskId: task.id, title: task.title, version: task.version,
        label: `${index + 1}. ${task.title} · ${dateKey(task.scheduledDate) ?? String(task.type ?? "Task")} · Tier ${String(task.tier ?? "C")}`,
      })),
    };
  }
  if (!matches.length) {
    return { text: useSelection ? "Open the intended task and tap Ask assistant first." :
      "I couldn't find that exact task title. Say “show tasks” for names, or open a task and tap Ask assistant." };
  }
  let task = matches[0];
  if (progressCommand && task.type === "WEEKLY") {
    task = tasks.find(row => row.templateId === task.id && dateKey(row.scheduledDate) === today) ?? task;
  }
  if (command.kind === "details") return { text: formatOfflineTaskDetails(task), taskId: task.id };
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
    return { text: describeLocalMutation(result, `Moved “${task.title}” to ${command.day}.`, reviewSync), taskId: task.id };
  }
  if (command.kind === "repeat") {
    if (task.type !== "WEEKLY") return { text: `“${task.title}” is not a recurring habit, so I left it unchanged.` };
    const result = await updateTask({ taskId: task.id, expectedVersion: task.version, repeatDays: command.repeatDays });
    const names = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    const days = command.repeatDays.split(",").map(Number).map(day => names[day]).filter(Boolean).join(", ");
    return { text: describeLocalMutation(result, `Updated “${task.title}” to repeat on ${days}.`, reviewSync), taskId: task.id };
  }
  if (command.kind === "skipOccurrence" || command.kind === "restoreOccurrence") {
    if (task.type !== "WEEKLY") return { text: `“${task.title}” is not a recurring habit, so I left it unchanged.` };
    const occurrenceDate = command.occurrenceDate ? new Date(command.occurrenceDate) : dayStart(now);
    const occurrenceDay = dayStart(occurrenceDate);
    const occurrenceOffset = daysBetween(dayStart(now), occurrenceDay);
    if (!Number.isFinite(occurrenceDate.getTime()) || occurrenceOffset < 0 || occurrenceOffset > 90) {
      return { text: `Choose a scheduled occurrence within the next 90 days.` };
    }
    if (!String(task.repeatDays ?? "").split(",").includes(String(occurrenceDay.getDay()))) {
      return { text: `“${task.title}” is not scheduled for that date.` };
    }
    const occurrenceKey = dayKey(occurrenceDay);
    const occurrence = tasks.find(row => row.templateId === task.id && dateKey(row.scheduledDate) === occurrenceKey);
    const skipping = command.kind === "skipOccurrence";
    const occurrenceLabel = occurrenceDay.toLocaleDateString();
    if (skipping && occurrence?.isCompleted === true) return { text: `“${task.title}” is already completed on ${occurrenceLabel}.` };
    if (skipping && Number(occurrence?.completedFrequency ?? 0) > 0) return { text: `“${task.title}” has progress on ${occurrenceLabel}, so I left it unchanged.` };
    if (!skipping && occurrence?.isSkipped !== true) return { text: `“${task.title}” has no skipped occurrence to restore on ${occurrenceLabel}.` };
    const instanceId = skipping ? `local_${crypto.randomUUID()}` : String(occurrence!.id);
    const result = await setHabitOccurrenceSkipped({ taskId: task.id, instanceId, skipped: skipping, occurrenceDate: occurrenceDay });
    return { text: describeLocalMutation(result, skipping ?
      `Skipped “${task.title}” for ${occurrenceDay.toLocaleDateString()}. The weekly habit itself is unchanged.` :
      `Restored “${task.title}” for ${occurrenceDay.toLocaleDateString()}.`, reviewSync), taskId: skipping ? instanceId : occurrence!.id };
  }
  if (command.kind === "rename" || command.kind === "prioritize") {
    if (command.kind === "rename" && (!command.title || command.title.length > 200)) {
      return { text: "Choose a title of 1 to 200 characters." };
    }
    const fields = command.kind === "rename" ? { title: command.title } : { tier: command.tier };
    const result = await updateTask({ taskId: task.id, expectedVersion: task.version, ...fields });
    const text = command.kind === "rename" ? `Renamed “${task.title}” to “${command.title}”.` :
      `Set “${task.title}” to tier ${command.tier}.`;
    return { text: describeLocalMutation(result, text, reviewSync), taskId: task.id };
  }
  if (command.kind === "undo") {
    if (Number(task.completedFrequency ?? 0) < 1) return { text: "This task has no logged progress to undo." };
    const result = await uncompleteTask(task.id, 1, task.version);
    return { text: describeLocalMutation(result, `Undid one completion for “${task.title}”.`, reviewSync), taskId: task.id };
  }
  if (task.isCompleted === true) return { text: "This task is already complete." };
  if (task.type === "WEEKLY" && !String(task.repeatDays ?? "").split(",").includes(String(now.getDay()))) {
    return { text: "This habit isn’t scheduled for today." };
  }
  const durationMet = Number(task.allocatedDuration ?? 0) > 0 &&
    window.confirm(`Did you spend at least ${task.allocatedDuration} minutes on “${task.title}”?`);
  const result = await completeTask({ taskId: task.id, durationMet, expectedVersion: task.version });
  return { text: describeLocalMutation(result, `Logged one completion for “${task.title}”.`, reviewSync), taskId: task.id };
}

export async function approveLocalDelete(userId: string, proposal: DeleteProposal): Promise<string> {
  const snapshot = await getOfflineSnapshot(userId);
  if (getActiveOfflineUserId() !== userId || snapshot.userProfile?.id !== userId || Date.now() >= proposal.expiresAt) {
    return "This approval expired. Ask again.";
  }
  const task = snapshot.tasks.find(row => row.id === proposal.taskId);
  if (!task || task.version !== proposal.version || task.title !== proposal.title) return "That task changed. Ask again.";
  const result = await deleteTask(proposal.taskId, proposal.version);
  return describeLocalMutation(result, `Deleted “${proposal.title}”.`, reviewSync);
}
