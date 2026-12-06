import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api";
import { prisma } from "@/lib/db";
import { transitionAssistantWorkflow } from "@/lib/assistant/workflow";
import { MAX_TIMETABLE_PERIODS, timetableTasks } from "@/lib/assistant/timetable";

const COMMITTED_TOOLS = new Set(["create_task", "complete_task", "approved", "approved_timetable"]);
const CHANGE_KINDS = new Set(["create", "update", "delete", "undo_progress", "timetable"]);
const CHANGE_INPUT_FIELDS = new Set(["taskId", "type", "title", "description", "tier", "category", "venue", "start", "end",
  "scheduledDate", "plannedStartTime", "plannedEndTime", "deadline", "allocatedDuration", "repeatDays"]);

function safeChanges(value: unknown): Array<{ kind: string; title: string; input: Record<string, unknown>; count?: number }> {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_TIMETABLE_PERIODS).flatMap(item => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const change = item as Record<string, unknown>;
    if (typeof change.kind !== "string" || !CHANGE_KINDS.has(change.kind) || typeof change.title !== "string") return [];
    const input = change.input && typeof change.input === "object" && !Array.isArray(change.input)
      ? change.input as Record<string, unknown> : {};
    const safeInput = Object.fromEntries(Object.entries(input).filter(([key, field]) => CHANGE_INPUT_FIELDS.has(key) &&
      (typeof field === "string" || typeof field === "number" || typeof field === "boolean"))
      .map(([key, field]) => [key, typeof field === "string" ? field.slice(0, 500) : field]));
    return [{ kind: change.kind, title: change.title.slice(0, 250), input: safeInput,
      ...(typeof change.count === "number" && Number.isFinite(change.count) ? { count: change.count } : {}) }];
  });
}

export async function GET(req: NextRequest) {
  const auth = await requireUser().catch(() => null);
  if (!auth) return NextResponse.json({ error: "GitGud could not check your session." }, { status: 503 });
  if (auth.error) return auth.error;
  if (req.headers.get("X-GitGud-Account") !== auth.user.id) {
    return NextResponse.json({ error: "Session account changed. Sign in again." }, { status: 403 });
  }
  const requestId = req.nextUrl.searchParams.get("requestId") ?? "";
  if (!/^[a-zA-Z0-9_-]{8,100}$/.test(requestId)) {
    return NextResponse.json({ error: "Assistant request ID is invalid." }, { status: 400 });
  }
  try {
    const workflow = await prisma.assistantWorkflow.findUnique({
      where: { userId_requestId: { userId: auth.user.id, requestId } },
      select: { id: true, status: true, createdAt: true, updatedAt: true },
    });
    if (!workflow) return NextResponse.json({ error: "No saved workflow exists for this request." }, { status: 404 });
    const operations = await prisma.assistantActionLog.findMany({ where: { userId: auth.user.id, workflowId: workflow.id },
      orderBy: { createdAt: "asc" }, select: { id: true, toolName: true, operationId: true, createdAt: true, argsJson: true } });
    const steps = await prisma.assistantWorkflowStep.findMany({ where: { workflowId: workflow.id }, orderBy: { ordinal: "asc" },
      select: { id: true, ordinal: true, operationId: true, capabilityId: true, state: true, receiptId: true, errorCode: true, createdAt: true, completedAt: true } });
    const pending = operations.some(row => row.toolName === "pending_approval" || row.toolName === "pending_timetable");
    const committed = operations.some(row => COMMITTED_TOOLS.has(row.toolName));
    if (["EXECUTING", "OUTCOME_UNKNOWN", "CANCEL_REQUESTED"].includes(workflow.status) && Date.now() - workflow.updatedAt.getTime() > 90_000) {
      for (const step of steps.filter(item => item.state === "RUNNING")) {
        const operation = operations.find(row => row.operationId && row.operationId === step.operationId);
        const state = operation?.toolName.startsWith("pending_") ? "WAITING_APPROVAL" : operation && COMMITTED_TOOLS.has(operation.toolName) ? "COMPLETED" : "FAILED";
        await prisma.assistantWorkflowStep.updateMany({ where: { id: step.id, workflowId: workflow.id, state: "RUNNING" },
          data: { state, receiptId: operation?.id, errorCode: state === "FAILED" ? "no_action_receipt_after_timeout" : null, completedAt: new Date() } });
        await prisma.assistantWorkflowEvent.create({ data: { workflowId: workflow.id, state,
          code: "recovered_stalled_workflow_step", detailsJson: { stepId: step.id, state } } });
      }
      const recoveredState = workflow.status === "CANCEL_REQUESTED"
        ? committed ? pending ? "PARTIALLY_COMMITTED" : "COMMITTED" : "CANCELLED"
        : pending && committed ? "PARTIALLY_COMMITTED" : pending ? "AWAITING_APPROVAL" : committed ? "COMMITTED" : "FAILED";
      await transitionAssistantWorkflow(auth.user.id, workflow.id, recoveredState,
        pending && committed ? "recovered_partial_with_pending_approval" : pending ? "recovered_pending_approval" :
          committed ? "recovered_commit_receipt" : "recovered_without_action_receipt",
        { operationCount: operations.length });
    }
    const current = await prisma.assistantWorkflow.findFirst({ where: { id: workflow.id, userId: auth.user.id },
      select: { status: true, updatedAt: true, events: { select: { state: true, code: true, createdAt: true }, orderBy: { createdAt: "asc" } } } });
    const currentSteps = await prisma.assistantWorkflowStep.findMany({ where: { workflowId: workflow.id }, orderBy: { ordinal: "asc" },
      select: { ordinal: true, capabilityId: true, state: true, receiptId: true, errorCode: true, createdAt: true, completedAt: true } });
    const approvals: Array<{ approvalId: string; changes: Array<{ kind: string; title: string; input: Record<string, unknown>; count?: number }> }> = [];
    for (const row of operations) {
      try {
        if (row.toolName === "pending_timetable") {
          const tasks = timetableTasks(row.argsJson);
          approvals.push({ approvalId: row.id, changes: tasks.map(task => ({ kind: "timetable", title: task.title,
            input: { type: task.type, tier: task.tier, venue: task.venue, start: task.plannedStartTime, end: task.plannedEndTime } })) });
        } else if (row.toolName === "pending_approval" && row.argsJson && typeof row.argsJson === "object" && !Array.isArray(row.argsJson)) {
          const proposal = row.argsJson as { changes?: unknown };
          if (Array.isArray(proposal.changes)) approvals.push({ approvalId: row.id, changes: safeChanges(proposal.changes) });
        }
      } catch { /* Invalid saved proposals are omitted; they cannot be approved from this projection. */ }
    }
    return NextResponse.json({ workflowId: workflow.id, status: current?.status ?? workflow.status,
      createdAt: workflow.createdAt.toISOString(), updatedAt: (current?.updatedAt ?? workflow.updatedAt).toISOString(),
      operations: operations.map(row => ({ tool: row.toolName, operationId: row.operationId,
        state: row.toolName.startsWith("pending_") ? "approval_pending" : COMMITTED_TOOLS.has(row.toolName) ? "committed" : "recorded",
        createdAt: row.createdAt.toISOString() })),
      steps: currentSteps.map(step => ({ ...step, createdAt: step.createdAt.toISOString(), completedAt: step.completedAt?.toISOString() ?? null })),
      approvals,
      events: (current?.events ?? []).map(event => ({ state: event.state, code: event.code, createdAt: event.createdAt.toISOString() })),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Assistant workflow status is temporarily unavailable." }, { status: 503 });
  }
}
