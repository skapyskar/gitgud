import type { Prisma } from "../../../prisma/generated/client";
import { prisma } from "@/lib/db";
import { assistantOperationFingerprint } from "./operationReceipt";
import { assistantWorkflowFingerprint, canTransitionAssistantWorkflow,
  type AssistantWorkflowState } from "./workflowPolicy";

export { ASSISTANT_WORKFLOW_STATES, assistantWorkflowFingerprint, canTransitionAssistantWorkflow,
  classifyAssistantWorkflowOutcome } from "./workflowPolicy";
export type { AssistantWorkflowState } from "./workflowPolicy";

export async function beginAssistantWorkflow(input: {
  userId: string; requestId: string; message: string; history: unknown; scene: unknown;
}): Promise<{ created: boolean; workflow: { id: string; status: string }; conflict: boolean }> {
  const inputFingerprint = assistantWorkflowFingerprint(input);
  const findExisting = () => prisma.assistantWorkflow.findUnique({
    where: { userId_requestId: { userId: input.userId, requestId: input.requestId } },
    select: { id: true, status: true, inputFingerprint: true },
  });
  let existing = await findExisting();
  if (existing) return { created: false, conflict: existing.inputFingerprint !== inputFingerprint, workflow: existing };
  try {
    const workflow = await prisma.$transaction(async tx => {
      const created = await tx.assistantWorkflow.create({ data: {
        userId: input.userId, requestId: input.requestId, inputFingerprint, status: "VALIDATING",
      }, select: { id: true, status: true } });
      await tx.assistantWorkflowEvent.createMany({ data: [
        { workflowId: created.id, state: "RECEIVED", code: "turn_received" },
        { workflowId: created.id, state: "VALIDATING", code: "request_validated" },
      ] });
      return created;
    });
    return { created: true, conflict: false, workflow };
  } catch (error) {
    if (!(error && typeof error === "object" && "code" in error && error.code === "P2002")) throw error;
    existing = await findExisting();
    if (!existing) throw error;
    return { created: false, conflict: existing.inputFingerprint !== inputFingerprint, workflow: existing };
  }
}

export async function transitionAssistantWorkflowTx(
  tx: Prisma.TransactionClient,
  userId: string,
  workflowId: string,
  next: AssistantWorkflowState,
  code: string,
  details?: Record<string, unknown>,
) {
  const current = await tx.assistantWorkflow.findFirst({ where: { id: workflowId, userId }, select: { status: true } });
  if (!current) return false;
  if (current.status === next) return true;
  if (!canTransitionAssistantWorkflow(current.status, next)) return false;
  const completedAt = ["COMMITTED", "COMPLETED", "FAILED", "CONFLICT", "CANCELLED", "COMPENSATED"].includes(next) ? new Date() : null;
  const changed = await tx.assistantWorkflow.updateMany({ where: { id: workflowId, userId, status: current.status },
    data: { status: next, completedAt, ...(details ? { outcomeJson: JSON.parse(JSON.stringify(details)) } : {}) } });
  if (!changed.count) return false;
  await tx.assistantWorkflowEvent.create({ data: { workflowId, state: next, code,
    ...(details ? { detailsJson: JSON.parse(JSON.stringify(details)) } : {}) } });
  return true;
}

export async function transitionAssistantWorkflow(userId: string, workflowId: string, next: AssistantWorkflowState,
  code: string, details?: Record<string, unknown>) {
  return prisma.$transaction(tx => transitionAssistantWorkflowTx(tx, userId, workflowId, next, code, details));
}

export async function requestAssistantWorkflowCancellation(userId: string, requestId: string) {
  return prisma.$transaction(async tx => {
    const workflow = await tx.assistantWorkflow.findUnique({ where: { userId_requestId: { userId, requestId } },
      select: { id: true, status: true } });
    if (!workflow) return { found: false as const, status: null };
    const changed = await tx.assistantWorkflow.updateMany({
      where: { id: workflow.id, userId, status: { in: ["EXECUTING", "AUTHORIZED", "QUEUED_LOCALLY", "SYNCING", "OUTCOME_UNKNOWN"] } },
      data: { status: "CANCEL_REQUESTED", completedAt: null },
    });
    if (changed.count) {
      await tx.assistantWorkflowEvent.create({ data: { workflowId: workflow.id, state: "CANCEL_REQUESTED", code: "user_cancel_requested" } });
      return { found: true as const, status: "CANCEL_REQUESTED" };
    }
    const current = await tx.assistantWorkflow.findFirst({ where: { id: workflow.id, userId }, select: { status: true } });
    return { found: true as const, status: current?.status ?? workflow.status };
  });
}

export async function transitionAssistantWorkflowByRequest(userId: string, requestId: string, next: AssistantWorkflowState,
  code: string, details?: Record<string, unknown>) {
  const workflow = await prisma.assistantWorkflow.findUnique({ where: { userId_requestId: { userId, requestId } }, select: { id: true } });
  if (!workflow) return false;
  return transitionAssistantWorkflow(userId, workflow.id, next, code, details);
}

export async function beginAssistantWorkflowStep(input: {
  userId: string; workflowId: string; operationId?: string; capabilityId: string; arguments: Record<string, unknown>;
  planVersion?: number; planFingerprint?: string;
}) {
  if ((input.planVersion === undefined) !== (input.planFingerprint === undefined) ||
      (input.planVersion !== undefined && input.planVersion !== 1) ||
      (input.planFingerprint !== undefined && !/^[a-f0-9]{64}$/.test(input.planFingerprint))) {
    throw new Error("Assistant workflow plan binding is invalid");
  }
  return prisma.$transaction(async tx => {
    const locked = await tx.assistantWorkflow.updateMany({ where: { id: input.workflowId, userId: input.userId,
      status: { notIn: ["CANCEL_REQUESTED", "CANCELLED"] } },
      data: { updatedAt: new Date() } });
    if (!locked.count) throw new Error("Assistant workflow is unavailable or cancellation was requested");
    const ordinal = await tx.assistantWorkflowStep.count({ where: { workflowId: input.workflowId } });
    const step = await tx.assistantWorkflowStep.create({ data: {
      workflowId: input.workflowId, ordinal, operationId: input.operationId,
      capabilityId: input.capabilityId,
      inputFingerprint: assistantOperationFingerprint(input.capabilityId, input.arguments), state: "RUNNING",
    }, select: { id: true, ordinal: true } });
    await tx.assistantWorkflowEvent.create({ data: { workflowId: input.workflowId, state: "EXECUTING",
      code: "workflow_step_started", detailsJson: { stepId: step.id, ordinal: step.ordinal, capabilityId: input.capabilityId,
        ...(input.planVersion !== undefined && { planVersion: input.planVersion, planFingerprint: input.planFingerprint }) } } });
    return step;
  });
}

export async function claimAssistantDeviceStep(workflowId: string, operationId: string, token: string) {
  const marker = `device_claim:${token}`;
  const updated = await prisma.assistantWorkflowStep.updateMany({ where: { workflowId, operationId, state: "WAITING_DEVICE", errorCode: null }, data: { errorCode: marker } });
  if (updated.count) return true;
  const saved = await prisma.assistantWorkflowStep.findFirst({ where: { workflowId, operationId, state: "WAITING_DEVICE" }, select: { errorCode: true } });
  return saved?.errorCode === marker;
}

export async function finishAssistantWorkflowStep(input: {
  userId: string; workflowId: string; stepId: string; state: "COMPLETED" | "WAITING_APPROVAL" | "WAITING_DEVICE" | "FAILED" | "OUTCOME_UNKNOWN";
  receiptId?: string; errorCode?: string;
}) {
  return prisma.$transaction(async tx => {
    const workflow = await tx.assistantWorkflow.findFirst({ where: { id: input.workflowId, userId: input.userId }, select: { id: true } });
    if (!workflow) return false;
    const changed = await tx.assistantWorkflowStep.updateMany({ where: { id: input.stepId, workflowId: input.workflowId, state: "RUNNING" },
      data: { state: input.state, receiptId: input.receiptId, errorCode: input.errorCode,
        completedAt: ["OUTCOME_UNKNOWN", "WAITING_DEVICE", "WAITING_APPROVAL"].includes(input.state) ? null : new Date() } });
    if (!changed.count) return false;
    await tx.assistantWorkflowEvent.create({ data: { workflowId: input.workflowId, state: input.state,
      code: input.state === "OUTCOME_UNKNOWN" ? "workflow_step_outcome_unknown" : input.state === "WAITING_DEVICE"
        ? "workflow_step_waiting_device" : input.state === "WAITING_APPROVAL" ? "workflow_step_waiting_approval" : "workflow_step_finished",
      detailsJson: { stepId: input.stepId, ...(input.receiptId ? { receiptId: input.receiptId } : {}),
        ...(input.errorCode ? { errorCode: input.errorCode } : {}) } } });
    return true;
  });
}

export async function retryFailedAssistantWorkflowStep(input: {
  userId: string; workflowId: string; stepId: string; operationId: string;
}) {
  return prisma.$transaction(async tx => {
    const workflow = await tx.assistantWorkflow.findFirst({ where: { id: input.workflowId, userId: input.userId }, select: { id: true } });
    if (!workflow) return false;
    const operation = await tx.assistantActionLog.findFirst({ where: { userId: input.userId, workflowId: input.workflowId,
      operationId: input.operationId }, select: { id: true } });
    if (operation) return false;
    const changed = await tx.assistantWorkflowStep.updateMany({ where: { id: input.stepId, workflowId: input.workflowId,
      operationId: input.operationId, state: "FAILED", receiptId: null },
      data: { state: "RUNNING", errorCode: null, completedAt: null } });
    if (!changed.count) return false;
    await tx.assistantWorkflowEvent.create({ data: { workflowId: input.workflowId, state: "EXECUTING",
      code: "workflow_failed_step_resumed", detailsJson: { stepId: input.stepId, operationId: input.operationId } } });
    return true;
  });
}
