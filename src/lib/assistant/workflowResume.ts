import { prisma } from "@/lib/db";
import { randomUUID } from "node:crypto";
import { ASSISTANT_CAPABILITIES, executeAssistantTool, type SceneContext } from "./tools";
import { capabilityAvailableInContext } from "./capabilityRegistry";
import { routineCapabilities } from "./routinePolicy";
import { executeValidatedWorkflowPlan, validateWorkflowPlan, workflowPlanFingerprint } from "./workflowPlan";
import { assistantOperationId } from "./operationReceipt";
import { beginAssistantWorkflowStep, finishAssistantWorkflowStep, getSavedAssistantWorkflowPlan, transitionAssistantWorkflow } from "./workflow";
import { jsonObject } from "./providerReply";

/** Resume only the validated, account-owned server plan bound to an approved receipt. */
export async function resumeApprovedAssistantWorkflow(userId: string, workflowId: string, signal?: AbortSignal) {
  const claimed = await prisma.$transaction(async tx => {
    const changed = await tx.assistantWorkflow.updateMany({ where: { id: workflowId, userId, status: "AUTHORIZED" },
      data: { status: "EXECUTING", completedAt: null } });
    if (!changed.count) return false;
    await tx.assistantWorkflowEvent.create({ data: { workflowId, state: "EXECUTING", code: "approved_plan_continuation_started" } });
    return true;
  });
  if (!claimed) return { resumed: false, reason: "already-claimed-or-not-authorized" as const };

  const saved = await getSavedAssistantWorkflowPlan(userId, workflowId);
  if (!saved || !saved.workflow.requestId) {
    await transitionAssistantWorkflow(userId, workflowId, "FAILED", "continuation_plan_unavailable");
    return { resumed: false, reason: "plan-unavailable" as const };
  }
  const scene = saved.scene as SceneContext;
  const capabilities = [...ASSISTANT_CAPABILITIES, ...routineCapabilities(ASSISTANT_CAPABILITIES).filter(capability =>
    capability.target === "device" || capability.id === "tasks.priority.resolve")];
  const validated = validateWorkflowPlan(saved.plan, capabilities,
    capability => capabilityAvailableInContext(capability, scene.contextDomains));
  if (!validated.valid || workflowPlanFingerprint(validated.plan) !== saved.fingerprint) {
    await transitionAssistantWorkflow(userId, workflowId, "CONFLICT", "continuation_plan_revalidation_failed");
    return { resumed: false, reason: "plan-revalidation-failed" as const };
  }

  // A started effect without a terminal receipt is uncertain. Never repeat it.
  const states = await prisma.assistantWorkflowStep.findMany({ where: { workflowId }, select: { state: true, capabilityId: true } });
  if (states.some(step => ["RUNNING", "OUTCOME_UNKNOWN", "WAITING_DEVICE"].includes(step.state))) {
    await transitionAssistantWorkflow(userId, workflowId, "OUTCOME_UNKNOWN", "continuation_has_uncertain_effect");
    return { resumed: false, reason: "uncertain-effect" as const };
  }

  const planFingerprint = workflowPlanFingerprint(validated.plan);
  const execution = await executeValidatedWorkflowPlan({ plan: validated.plan, signal, initialResults: saved.results,
    completedStepIds: saved.completedStepIds, execute: async (planStep, args) => {
      const tool = planStep.capability.tool.name;
      const operationId = assistantOperationId(saved.workflow.requestId, "resume", validated.plan.steps.indexOf(planStep), 0);
      let stepId: string;
      try {
        const step = await beginAssistantWorkflowStep({ userId, workflowId, operationId, capabilityId: planStep.capabilityId,
          arguments: args, planVersion: validated.plan.version, planFingerprint, planStepId: planStep.id });
        stepId = step.id;
      } catch {
        return { ok: false, result: { error: "Could not safely start the next workflow step." } };
      }
      if (planStep.capability.target === "device") {
        const result = { pendingDeviceAction: {
          actionId: randomUUID(), operationId, ordinal: validated.plan.steps.indexOf(planStep) + 1,
          capabilityId: planStep.capabilityId, input: args,
        }, message: "Waiting for the app to confirm the device action." };
        await finishAssistantWorkflowStep({ userId, workflowId, stepId, state: "WAITING_DEVICE", result, planStepId: planStep.id });
        return { ok: true, result, pause: "WAITING_DEVICE" as const };
      }
      const result = await executeAssistantTool(userId, tool, args, scene, signal, operationId, saved.workflow.requestId, workflowId);
      const payload = jsonObject(result.result);
      const state = result.ok ? payload?.requiresConfirmation === true ? "WAITING_APPROVAL" : "COMPLETED"
        : payload?.outcomeUnknown === true ? "OUTCOME_UNKNOWN" : "FAILED";
      const receiptId = result.logId ?? (typeof payload?.approvalId === "string" ? payload.approvalId : undefined);
      await finishAssistantWorkflowStep({ userId, workflowId, stepId, state, receiptId, result: result.result, planStepId: planStep.id,
        ...(!result.ok ? { errorCode: payload?.outcomeUnknown === true ? "outcome_unknown" : "tool_rejected" } : {}) });
      return { ok: result.ok, result: result.result, outcomeUnknown: payload?.outcomeUnknown === true,
        ...(payload?.requiresConfirmation === true && { pause: "WAITING_APPROVAL" as const }) };
    } });

  const nextState = execution.status === "WAITING_APPROVAL" ? "AWAITING_APPROVAL"
    : execution.status === "WAITING_DEVICE" ? "WAITING_DEVICE"
      : execution.status === "OUTCOME_UNKNOWN" ? "OUTCOME_UNKNOWN"
      : execution.status === "FAILED" ? "PARTIALLY_COMMITTED"
        : execution.status === "CANCELLED" ? "CANCELLED" : "COMMITTED";
  await transitionAssistantWorkflow(userId, workflowId, nextState, "approved_plan_continuation_finished", { outcomes: execution.outcomes });
  return { resumed: true, status: nextState, outcomes: execution.outcomes };
}
