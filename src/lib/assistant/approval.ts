import { withTaskTransaction, createTasksForUser, deleteTaskForUser, updateTaskForUser, uncompleteTaskForUser,
  TaskDomainError, type UpdateTaskInput } from "../services/taskService";
import type { Prisma } from "../../../prisma/generated/client";
import { timetableTasks } from "./timetable";

type Change =
  | { kind: "delete"; taskId: string }
  | { kind: "undo_progress"; taskId: string; count: number }
  | { kind: "update"; taskId: string; input: UpdateTaskInput };
type SavedChange = Change & { version: number; title: string };
type Proposal = { changes: SavedChange[]; undoLogId?: string };

async function validateChanges(tx: Prisma.TransactionClient, userId: string, changes: Change[]) {
  if (!changes.length || changes.length > 30 || new Set(changes.map(c => c.taskId)).size !== changes.length) {
    throw new TaskDomainError("Select between one and thirty distinct tasks");
  }
  const saved: SavedChange[] = [];
  for (const change of changes) {
    const task = await tx.task.findFirst({ where: { userId, id: change.taskId } });
    if (!task) throw new TaskDomainError("Task unavailable", 404);
    if (change.kind === "update" && change.input.plannedStartTime) {
      const start = new Date(change.input.plannedStartTime);
      const end = new Date(change.input.plannedEndTime ?? "");
      if (task.isCompleted || task.type === "WEEKLY" || !Number.isFinite(end.getTime()) ||
          start.getTime() < Date.now() || !(end > start) || (task.deadline && end > task.deadline) ||
          end.getTime() - start.getTime() < (task.allocatedDuration ?? 30) * 60_000) {
        throw new TaskDomainError("Slot violates task duration, availability or deadline");
      }
      const overlap = await tx.task.findFirst({ where: { userId, isCompleted: false,
        id: { notIn: changes.map(c => c.taskId) }, plannedStartTime: { lt: end }, plannedEndTime: { gt: start } } });
      if (overlap) throw new TaskDomainError("Slot overlaps an existing commitment");
    }
    saved.push({ ...change, version: task.version, title: task.title });
  }
  return saved;
}

export function proposeChanges(userId: string, changes: Change[], undoLogId?: string) {
  return withTaskTransaction(userId, async tx => {
    const saved = await validateChanges(tx, userId, changes);
    const proposal = { changes: saved, undoLogId };
    const row = await tx.assistantActionLog.create({ data: { userId, toolName: "pending_approval",
      argsJson: JSON.parse(JSON.stringify(proposal)) } });
    return { requiresConfirmation: true, approvalId: row.id, changes: saved };
  });
}

export function approveChanges(userId: string, approvalId: string) {
  return withTaskTransaction(userId, async tx => {
    const row = await tx.assistantActionLog.findFirst({ where: { id: approvalId, userId,
      toolName: { in: ["pending_approval", "pending_timetable", "approved_timetable", "approved"] } } });
    if (row?.undone && (row.toolName === "approved_timetable" || (row.toolName === "approved" && Array.isArray(row.argsJson)))) {
      return { appliedCount: timetableTasks(row.argsJson).length };
    }
    if (row?.undone && row.toolName === "approved") {
      const proposal = row.argsJson as unknown as Proposal;
      if (Array.isArray(proposal?.changes)) return { appliedCount: proposal.changes.length };
    }
    if (!row || row.undone || row.createdAt.getTime() <= Date.now() - 300_000)
      throw new TaskDomainError("Approval unavailable or expired. Request a fresh preview.", 409);
    if (row.toolName === "pending_timetable") {
      const tasks = timetableTasks(row.argsJson);
      await createTasksForUser(userId, tasks, tx);
      await tx.assistantActionLog.update({ where: { id: row.id }, data: { undone: true, toolName: "approved_timetable" } });
      return { appliedCount: tasks.length };
    }
    const proposal = row.argsJson as unknown as Proposal;
    const current = await validateChanges(tx, userId, proposal.changes);
    if (current.some((c, i) => c.version !== proposal.changes[i].version)) {
      throw new TaskDomainError("Tasks changed. Request a fresh preview.", 409);
    }
    if (proposal.undoLogId) {
      const consumed = await tx.assistantActionLog.updateMany({ where: { userId, id: proposal.undoLogId, undone: false },
        data: { undone: true } });
      if (!consumed.count) throw new TaskDomainError("Action already undone", 409);
    }
    for (const c of current) {
      if (c.kind === "delete") await deleteTaskForUser(userId, c.taskId, tx);
      else if (c.kind === "undo_progress") await uncompleteTaskForUser(userId, c.taskId, c.count, tx);
      else await updateTaskForUser(userId, { ...c.input, taskId: c.taskId, expectedVersion: c.version }, tx);
    }
    await tx.assistantActionLog.update({ where: { id: row.id }, data: { undone: true, toolName: "approved" } });
    return { appliedCount: current.length };
  }, undefined, 20_000);
}

export function proposeTimetable(userId: string, items: unknown) {
  const tasks = timetableTasks(items);
  return withTaskTransaction(userId, async tx => {
    const row = await tx.assistantActionLog.create({ data: {
      userId, toolName: "pending_timetable", argsJson: JSON.parse(JSON.stringify(items)),
    } });
    return { approvalId: row.id, requiresConfirmation: true,
      changes: tasks.map(({ title, type, tier, venue, plannedStartTime, plannedEndTime }) => ({
        kind: "timetable", title, input: { type, tier, venue, start: plannedStartTime, end: plannedEndTime },
      })) };
  });
}
