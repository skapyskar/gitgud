import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !specifier.endsWith(".ts") && context.parentURL) {
      const candidate = fileURLToPath(new URL(`${specifier}.ts`, context.parentURL));
      if (existsSync(candidate)) return nextResolve(`${specifier}.ts`, context);
    }
    return nextResolve(specifier, context);
  },
});

const { assistantWorkflowFingerprint, canTransitionAssistantWorkflow, classifyAssistantWorkflowOutcome } =
  await import("../src/lib/assistant/workflowPolicy.ts");
const { assistantCancellationOutcome } = await import("../src/lib/assistant/cancellation.ts");
const { canResumeRoutineRun, routineResumeBlocker } = await import("../src/lib/assistant/routineRecovery.ts");
const { registerAssistantCapabilities } = await import("../src/lib/assistant/capabilityRegistry.ts");
const { routineCapabilities } = await import("../src/lib/assistant/routinePolicy.ts");
const { executeValidatedWorkflowPlan, validateWorkflowPlan, workflowPlanFingerprint } = await import("../src/lib/assistant/workflowPlan.ts");

const basePlanCapabilities = registerAssistantCapabilities([
  { name: "create_task", description: "Create task", parameters: { type: "object", required: ["title"], properties: {
    title: { type: "string", minLength: 1, maxLength: 120 }, type: { type: "string", enum: ["DAILY", "WEEKLY", "BACKLOG"] },
    tier: { type: "string", enum: ["S", "A", "B", "C"] }, allocatedDuration: { type: "integer", minimum: 1, maximum: 1440 },
  } } },
  { name: "update_task", description: "Update task", parameters: { type: "object", required: ["taskId"], properties: {
    taskId: { type: "string", minLength: 1, maxLength: 100 }, tier: { type: "string", enum: ["S", "A", "B", "C"] },
  } } },
  { name: "search_tasks", description: "Search tasks", parameters: { type: "object", properties: { query: { type: "string" } } } },
]);
const planCapabilities = [...basePlanCapabilities, ...routineCapabilities(basePlanCapabilities).filter(capability => capability.target === "device")];
const planConstraints = { maxSteps: 8, validateAllBeforeExecution: true };

test("plan fingerprint ignores object key order but changes with plan version, constraints, or inputs", () => {
  const first = { version: 1, constraints: planConstraints, steps: [
    { id: "create", capabilityId: "tasks.create", dependsOn: [], input: { title: "Read", tier: "A" } },
  ] };
  const reordered = { steps: [{ input: { tier: "A", title: "Read" }, dependsOn: [], capabilityId: "tasks.create", id: "create" }],
    constraints: { validateAllBeforeExecution: true, maxSteps: 8 }, version: 1 };
  assert.equal(workflowPlanFingerprint(first), workflowPlanFingerprint(reordered));
  assert.notEqual(workflowPlanFingerprint(first), workflowPlanFingerprint({ ...first, version: 2 }));
  assert.notEqual(workflowPlanFingerprint(first), workflowPlanFingerprint({ ...first,
    steps: [{ ...first.steps[0], input: { title: "Write", tier: "A" } }] }));
});

test("validated typed plans resolve declared dependencies across server and device steps", async () => {
  const candidate = { version: 1, constraints: planConstraints, steps: [
    { id: "make", capabilityId: "tasks.create", dependsOn: [], input: { title: "Revision", type: "DAILY", tier: "B" } },
    { id: "prioritize", capabilityId: "tasks.update", dependsOn: ["make"], input: { taskId: { $result: { stepId: "make", path: "id" } }, tier: "A" } },
    { id: "focus", capabilityId: "focus.start", dependsOn: ["prioritize"], input: { minutes: 25, taskSelection: "none" } },
  ] };
  const checked = validateWorkflowPlan(candidate, planCapabilities);
  assert.equal(checked.valid, true, checked.valid ? undefined : checked.error);
  const calls = [];
  const outcome = await executeValidatedWorkflowPlan({ plan: checked.plan, execute: async (step, args) => {
    calls.push({ id: step.id, target: step.capability.target, args });
    return { ok: true, result: step.id === "make" ? { id: "task-123" } : { accepted: true } };
  } });
  assert.equal(outcome.status, "COMPLETED");
  assert.deepEqual(calls.map(call => call.target), ["server", "server", "device"]);
  assert.equal(calls[1].args.taskId, "task-123");
});

test("resuming a plan skips completed effects and restores their results for dependent steps", async () => {
  const candidate = { version: 1, constraints: planConstraints, steps: [
    { id: "search", capabilityId: "tasks.search", dependsOn: [], input: { query: "notes" } },
    { id: "edit", capabilityId: "tasks.update", dependsOn: ["search"], input: {
      taskId: { $result: { stepId: "search", path: "tasks.0.id" } }, tier: "S",
    } },
  ] };
  const checked = validateWorkflowPlan(candidate, planCapabilities);
  assert.equal(checked.valid, true);
  const calls = [];
  const resumed = await executeValidatedWorkflowPlan({ plan: checked.plan, completedStepIds: ["search"],
    initialResults: { search: { tasks: [{ id: "task-from-prior-result", title: "Notes" }] } },
    execute: async (_step, args) => { calls.push(args); return { ok: true, result: { saved: true } }; },
  });
  assert.equal(resumed.status, "COMPLETED");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].taskId, "task-from-prior-result");
});

test("plan validation rejects cycles, undeclared result references, unavailable capabilities and denied authorization", () => {
  const step = { id: "read", capabilityId: "tasks.search", input: { query: "math" }, dependsOn: [] };
  assert.equal(validateWorkflowPlan({ version: 1, constraints: planConstraints, steps: [
    { ...step, dependsOn: ["write"] }, { id: "write", capabilityId: "tasks.create", input: { title: "x" }, dependsOn: ["read"] },
  ] }, planCapabilities).valid, false);
  assert.equal(validateWorkflowPlan({ version: 1, constraints: planConstraints, steps: [
    { id: "write", capabilityId: "tasks.create", input: { title: "x" }, dependsOn: [], },
    { id: "edit", capabilityId: "tasks.update", input: { taskId: { $result: { stepId: "write", path: "id" } } }, dependsOn: [] },
  ] }, planCapabilities).valid, false);
  assert.equal(validateWorkflowPlan({ version: 1, constraints: planConstraints, steps: [
    { id: "write", capabilityId: "tasks.create", input: { title: "x" }, dependsOn: [] },
    { id: "edit", capabilityId: "tasks.update", input: { taskId: { $result: { stepId: "write", path: "missing.path" } } }, dependsOn: ["write"] },
  ] }, planCapabilities).valid, false);
  assert.equal(validateWorkflowPlan({ version: 1, constraints: planConstraints, steps: [
    { id: "read", capabilityId: "tasks.search", input: {}, dependsOn: [] },
    { id: "edit", capabilityId: "tasks.update", input: { taskId: { $result: { stepId: "read", path: "hasMore" } } }, dependsOn: ["read"] },
  ] }, planCapabilities).valid, false);
  assert.equal(validateWorkflowPlan({ version: 1, constraints: planConstraints, steps: [
    { id: "x", capabilityId: "device.execute", input: {}, dependsOn: [] },
  ] }, planCapabilities).valid, false);
  assert.equal(validateWorkflowPlan({ version: 1, constraints: planConstraints, steps: [step] }, planCapabilities, () => false).valid, false);
});

test("unknown device outcomes stop a plan without replaying later steps", async () => {
  const checked = validateWorkflowPlan({ version: 1, constraints: planConstraints, steps: [
    { id: "music", capabilityId: "audio.music.control", input: { channel: "music", action: "play" }, dependsOn: [] },
    { id: "next", capabilityId: "tasks.create", input: { title: "After music" }, dependsOn: ["music"] },
  ] }, planCapabilities);
  assert.equal(checked.valid, true);
  const calls = [];
  const result = await executeValidatedWorkflowPlan({ plan: checked.plan, execute: async step => {
    calls.push(step.id); return { ok: false, outcomeUnknown: true, result: { reason: "no device receipt" } };
  } });
  assert.equal(result.status, "OUTCOME_UNKNOWN");
  assert.deepEqual(calls, ["music"]);
});

test("provider workflow validation checks music action semantics before saving a device step", () => {
  const plan = input => ({ version: 1, constraints: planConstraints, steps: [
    { id: "audio", capabilityId: "audio.music.control", dependsOn: [], input },
  ] });
  assert.equal(validateWorkflowPlan(plan({ channel: "music", action: "seek", value: 120 }), planCapabilities).valid, true);
  assert.equal(validateWorkflowPlan(plan({ channel: "music", action: "volume", value: 86400 }), planCapabilities).valid, false);
  assert.equal(validateWorkflowPlan(plan({ channel: "music", action: "repeat", mode: "forever" }), planCapabilities).valid, false);
});

test("a saved plan pauses at a durable device handoff and resumes only from its saved receipt", async () => {
  const checked = validateWorkflowPlan({ version: 1, constraints: planConstraints, steps: [
    { id: "focus", capabilityId: "focus.start", input: { minutes: 25, taskSelection: "none" }, dependsOn: [] },
    { id: "music", capabilityId: "audio.music.control", input: { channel: "music", action: "play" }, dependsOn: ["focus"] },
  ] }, planCapabilities);
  assert.equal(checked.valid, true);
  const calls = [];
  const result = await executeValidatedWorkflowPlan({ plan: checked.plan, execute: async step => {
    calls.push(step.id);
    return { ok: true, result: { pendingActionId: "device-action-1" }, pause: "WAITING_DEVICE" };
  } });
  assert.equal(result.status, "WAITING_DEVICE");
  assert.deepEqual(calls, ["focus"]);
});

test("client cancellation reports only workflow states it can verify", () => {
  assert.equal(assistantCancellationOutcome("CANCELLED", false), "cancelled");
  assert.equal(assistantCancellationOutcome("COMMITTED", false), "completed");
  assert.equal(assistantCancellationOutcome("PARTIALLY_COMMITTED", false), "partial");
  assert.equal(assistantCancellationOutcome("FAILED", false), "failed");
  assert.equal(assistantCancellationOutcome("AWAITING_APPROVAL", false), "awaiting-approval");
  assert.equal(assistantCancellationOutcome("EXECUTING", false), "unknown");
  assert.equal(assistantCancellationOutcome(null, false), "unknown");
  assert.equal(assistantCancellationOutcome("EXECUTING", true), "saved-actions");
});

test("workflow fingerprints are stable by object key order and bind the full turn input", () => {
  const a = { message: "add study", history: [{ role: "user", content: "plan" }], scene: { screen: "today", user: { id: "u1" } } };
  const b = { scene: { user: { id: "u1" }, screen: "today" }, history: [{ content: "plan", role: "user" }], message: "add study" };
  assert.equal(assistantWorkflowFingerprint(a), assistantWorkflowFingerprint(b));
  assert.notEqual(assistantWorkflowFingerprint(a), assistantWorkflowFingerprint({ ...a, message: "add two studies" }));
  assert.notEqual(assistantWorkflowFingerprint(a), assistantWorkflowFingerprint({ ...a, scene: { screen: "tasks" } }));
});

test("workflow transition policy allows review, commit and recovery but rejects terminal rewrites", () => {
  assert.equal(canTransitionAssistantWorkflow("EXECUTING", "AWAITING_APPROVAL"), true);
  assert.equal(canTransitionAssistantWorkflow("EXECUTING", "CANCELLED"), true);
  assert.equal(canTransitionAssistantWorkflow("CANCEL_REQUESTED", "CANCELLED"), true);
  assert.equal(canTransitionAssistantWorkflow("OUTCOME_UNKNOWN", "CANCEL_REQUESTED"), true);
  assert.equal(canTransitionAssistantWorkflow("AWAITING_APPROVAL", "COMMITTED"), true);
  assert.equal(canTransitionAssistantWorkflow("AWAITING_APPROVAL", "CANCELLED"), true);
  assert.equal(canTransitionAssistantWorkflow("OUTCOME_UNKNOWN", "AWAITING_APPROVAL"), true);
  assert.equal(canTransitionAssistantWorkflow("PARTIALLY_COMMITTED", "EXECUTING"), true);
  assert.equal(canTransitionAssistantWorkflow("FAILED", "EXECUTING"), true);
  assert.equal(canTransitionAssistantWorkflow("COMPLETED", "EXECUTING"), false);
  assert.equal(canTransitionAssistantWorkflow("made-up", "COMMITTED"), false);
});

test("routine continuation requires current version and a fully resolved approval step", () => {
  assert.equal(canResumeRoutineRun("AWAITING_APPROVAL", 3, 3), true);
  assert.equal(canResumeRoutineRun("AWAITING_APPROVAL", 2, 3), false);
  assert.equal(canResumeRoutineRun("COMPLETED", 3, 3), false);
  assert.match(routineResumeBlocker([{ state: "WAITING_APPROVAL", hasReceipt: true }]), /Approve or reject/);
  assert.equal(routineResumeBlocker([{ state: "COMPLETED", hasReceipt: true }, { state: "FAILED", hasReceipt: false }]), null);
});

test("workflow outcome distinguishes proposals, commits, partial results and unknown outcomes", () => {
  const proposal = classifyAssistantWorkflowOutcome({ toolResults: [{ tool: "update_task", ok: true,
    result: { requiresConfirmation: true, approvalId: "approve-1" } }] });
  assert.equal(proposal.state, "AWAITING_APPROVAL");
  assert.deepEqual(proposal.summary.approvalIds, ["approve-1"]);

  const partial = classifyAssistantWorkflowOutcome({ toolResults: [
    { tool: "create_task", ok: true, result: { id: "task-1" } },
    { tool: "update_task", ok: true, result: { requiresConfirmation: true, approvalId: "approve-2" } },
  ] });
  assert.equal(partial.state, "PARTIALLY_COMMITTED");
  assert.deepEqual(partial.summary.approvalIds, ["approve-2"]);

  assert.equal(classifyAssistantWorkflowOutcome({ toolResults: [{ tool: "complete_task", ok: true }] }).state, "COMMITTED");
  assert.equal(classifyAssistantWorkflowOutcome({ toolResults: [{ tool: "focus.start", ok: true,
    result: { pendingDeviceAction: { actionId: "pending" } } }] }).state, "WAITING_DEVICE");
  assert.equal(classifyAssistantWorkflowOutcome({ issue: "outcome-unknown" }).state, "OUTCOME_UNKNOWN");
  assert.equal(classifyAssistantWorkflowOutcome({ toolResults: [{ tool: "create_task", ok: false }] }).state, "FAILED");
});
