import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";
import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";

const url = new URL(process.env.GITGUD_TEST_DATABASE_URL ?? "");
assert.ok(["127.0.0.1", "localhost"].includes(url.hostname) &&
  ["/gitgud_test", "/gitgud_test_sync", "/gitgud_test_sync_final", "/gitgud_test_sync_kinds_acceptance"].includes(url.pathname),
  "Integration tests require the explicitly named disposable local gitgud_test database");
const jiti = createJiti(import.meta.url, { alias: { "@": fileURLToPath(new URL("../src", import.meta.url)) } });
const { PrismaClient } = await jiti.import("../prisma/generated/client.ts");
const pool = new Pool({ connectionString: url.href });
const db = new PrismaClient({ adapter: new PrismaPg(pool) });
globalThis.prisma = db;
const { createTaskForUser, completeTaskForUser, uncompleteTaskForUser, deleteTaskForUser, updateTaskForUser,
  seedTodayLog, setHabitOccurrenceSkippedForUser } = await jiti.import("../src/lib/services/taskService.ts");
const { possibleXPForTask } = await jiti.import("../src/lib/gamification.ts");
const { processTaskMutation } = await jiti.import("../src/lib/services/taskMutation.ts");
const { withFamContributionReceipt } = await jiti.import("../src/lib/famContributionReceipt.ts");
const user = await db.user.create({ data: { email: randomUUID() + "@example.invalid" } });
let testFailure;
try {
  const famContributionOperationId = randomUUID();
  const famContribution = await withFamContributionReceipt({ userId: user.id, operationId: famContributionOperationId,
    toolName: "fam_goal_contribution", targetId: "goal-fixture", amount: 5 }, async tx => {
    await tx.user.update({ where: { id: user.id }, data: { xp: { increment: 1 } } });
    return { status: 200, body: { success: true, currentValue: 5, completed: false } };
  });
  assert.equal(famContribution.status, 200);
  assert.equal((await famContribution.json()).currentValue, 5);
  const famContributionReplay = await withFamContributionReceipt({ userId: user.id, operationId: famContributionOperationId,
    toolName: "fam_goal_contribution", targetId: "goal-fixture", amount: 5 }, async () => {
    assert.fail("A replay with the same operation ID must not run the contribution twice");
    return { status: 500, body: {} };
  });
  assert.equal(famContributionReplay.status, 200);
  assert.equal((await famContributionReplay.json()).replayed, true);
  const famContributionConflict = await withFamContributionReceipt({ userId: user.id, operationId: famContributionOperationId,
    toolName: "fam_goal_contribution", targetId: "goal-fixture", amount: 6 }, async () => {
    assert.fail("A reused operation ID with changed arguments must not execute");
    return { status: 500, body: {} };
  });
  assert.equal(famContributionConflict.status, 409);
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: user.id } })).xp, 1);
  await db.user.update({ where: { id: user.id }, data: { xp: 0 } });
  console.log("Verified Fam contribution receipt replay and argument-conflict protection");

  const availabilityProfile = { version: 1, timeZone: "Asia/Kolkata",
    weeklyWindows: [{ days: [1, 3, 5], start: "09:00", end: "12:00" }],
    dateOverrides: [{ date: "2026-12-25", windows: [] }] };
  await db.assistantSettings.upsert({ where: { userId: user.id },
    create: { userId: user.id, availabilityProfile }, update: { availabilityProfile } });
  assert.deepEqual((await db.assistantSettings.findUniqueOrThrow({ where: { userId: user.id } })).availabilityProfile,
    availabilityProfile);
  console.log("Verified account-scoped weekly availability persists with date overrides");
  const { beginAssistantWorkflow, beginAssistantWorkflowStep, claimAssistantDeviceStep, finishAssistantWorkflowStep,
    transitionAssistantWorkflow, requestAssistantWorkflowCancellation, classifyAssistantWorkflowOutcome,
    retryFailedAssistantWorkflowStep } = await jiti.import("../src/lib/assistant/workflow.ts");
  const { proposeChanges, approveChanges: approveWorkflowChanges, invalidatePendingApproval: invalidateWorkflowApproval } = await jiti.import("../src/lib/assistant/approval.ts");
  const { workflowPlanFingerprint } = await jiti.import("../src/lib/assistant/workflowPlan.ts");
  const workflowRequestId = randomUUID();
  const workflow = await beginAssistantWorkflow({ userId: user.id, requestId: workflowRequestId,
    message: "Change the title", history: [], scene: { screen: "tasks" } });
  assert.equal(workflow.created, true);
  assert.equal((await beginAssistantWorkflow({ userId: user.id, requestId: workflowRequestId,
    message: "Change the title", history: [], scene: { screen: "tasks" } })).created, false);
  assert.equal((await beginAssistantWorkflow({ userId: user.id, requestId: workflowRequestId,
    message: "Delete everything", history: [], scene: { screen: "tasks" } })).conflict, true);
  assert.equal(await transitionAssistantWorkflow(user.id, workflow.workflow.id, "EXECUTING", "integration_started"), true);
  const workflowTask = await createTaskForUser(user.id, { title: "Workflow approval target", tier: "B" });
  const approvalOperationId = randomUUID();
  const approvalArgs = { taskId: workflowTask.id, title: "Workflow approval applied" };
  const approvalPlan = { version: 1, constraints: { maxSteps: 8, validateAllBeforeExecution: true },
    steps: [{ id: "update-target", capabilityId: "tasks.update", input: approvalArgs, dependsOn: [] }] };
  const workflowStep = await beginAssistantWorkflowStep({ userId: user.id, workflowId: workflow.workflow.id,
    operationId: approvalOperationId, capabilityId: "tasks.update", arguments: approvalArgs,
    planVersion: approvalPlan.version, planFingerprint: workflowPlanFingerprint(approvalPlan) });
  const workflowProposal = await proposeChanges(user.id, [{ kind: "update", taskId: workflowTask.id,
    input: { taskId: workflowTask.id, title: "Workflow approval applied" } }], undefined, undefined,
  { operationId: approvalOperationId, requestId: workflowRequestId, workflowId: workflow.workflow.id,
    toolName: "update_task", arguments: { taskId: workflowTask.id, title: "Workflow approval applied" } });
  await finishAssistantWorkflowStep({ userId: user.id, workflowId: workflow.workflow.id, stepId: workflowStep.id,
    state: "WAITING_APPROVAL", receiptId: workflowProposal.approvalId });
  assert.equal(await transitionAssistantWorkflow(user.id, workflow.workflow.id, "AWAITING_APPROVAL", "integration_preview"), true);
  assert.equal((await approveWorkflowChanges(user.id, workflowProposal.approvalId)).appliedCount, 1);
  assert.equal((await db.assistantWorkflow.findUniqueOrThrow({ where: { id: workflow.workflow.id } })).status, "COMMITTED");
  assert.equal((await db.assistantWorkflowStep.findFirstOrThrow({ where: { id: workflowStep.id } })).state, "COMPLETED");

  const unboundRequestId = randomUUID();
  const unboundWorkflow = await beginAssistantWorkflow({ userId: user.id, requestId: unboundRequestId,
    message: "Change a task", history: [], scene: { screen: "tasks" } });
  await transitionAssistantWorkflow(user.id, unboundWorkflow.workflow.id, "EXECUTING", "integration_started");
  const unboundTask = await createTaskForUser(user.id, { title: "Must remain unchanged", tier: "C" });
  const unboundOperationId = randomUUID();
  const unboundArgs = { taskId: unboundTask.id, title: "Must not be applied" };
  const unboundStep = await beginAssistantWorkflowStep({ userId: user.id, workflowId: unboundWorkflow.workflow.id,
    operationId: unboundOperationId, capabilityId: "tasks.update", arguments: unboundArgs });
  const unboundProposal = await proposeChanges(user.id, [{ kind: "update", taskId: unboundTask.id,
    input: { taskId: unboundTask.id, title: "Must not be applied" } }], undefined, undefined,
  { operationId: unboundOperationId, requestId: unboundRequestId, workflowId: unboundWorkflow.workflow.id,
    toolName: "update_task", arguments: unboundArgs });
  await finishAssistantWorkflowStep({ userId: user.id, workflowId: unboundWorkflow.workflow.id, stepId: unboundStep.id,
    state: "WAITING_APPROVAL", receiptId: unboundProposal.approvalId });
  await transitionAssistantWorkflow(user.id, unboundWorkflow.workflow.id, "AWAITING_APPROVAL", "integration_preview");
  await assert.rejects(approveWorkflowChanges(user.id, unboundProposal.approvalId), /no valid plan binding/i);
  assert.equal((await invalidateWorkflowApproval(user.id, unboundProposal.approvalId)).invalidated, true);
  await assert.rejects(approveWorkflowChanges(user.id, unboundProposal.approvalId), /unavailable or expired/i);
  assert.equal((await db.assistantWorkflow.findUniqueOrThrow({ where: { id: unboundWorkflow.workflow.id } })).status, "CANCELLED");
  assert.equal((await db.task.findUniqueOrThrow({ where: { id: unboundTask.id } })).title, "Must remain unchanged");

  const committedRequestId = randomUUID();
  const committedWorkflow = await beginAssistantWorkflow({ userId: user.id, requestId: committedRequestId,
    message: "Create one", history: [], scene: { screen: "assistant" } });
  await transitionAssistantWorkflow(user.id, committedWorkflow.workflow.id, "EXECUTING", "integration_started");
  const directOperationId = randomUUID();
  const directStep = await beginAssistantWorkflowStep({ userId: user.id, workflowId: committedWorkflow.workflow.id,
    operationId: directOperationId, capabilityId: "tasks.create", arguments: { title: "Workflow direct action" } });
  const directAction = await (await jiti.import("../src/lib/assistant/tools.ts")).executeAssistantTool(user.id,
    "create_task", { title: "Workflow direct action" }, { screen: "assistant", contextDomains: ["tasks"] }, undefined,
    directOperationId, committedRequestId, committedWorkflow.workflow.id);
  assert.equal(directAction.ok, true, JSON.stringify(directAction.result));
  const directOutcome = classifyAssistantWorkflowOutcome({ toolResults: [{ tool: "create_task", ok: true, result: directAction.result }] });
  assert.equal(directOutcome.state, "COMMITTED");
  await finishAssistantWorkflowStep({ userId: user.id, workflowId: committedWorkflow.workflow.id, stepId: directStep.id,
    state: "COMPLETED", receiptId: directAction.logId });
  await transitionAssistantWorkflow(user.id, committedWorkflow.workflow.id, directOutcome.state, "integration_committed", directOutcome.summary);
  assert.equal((await db.assistantActionLog.findFirstOrThrow({ where: { workflowId: committedWorkflow.workflow.id } })).toolName, "create_task");
  assert.equal((await requestAssistantWorkflowCancellation(user.id, committedRequestId)).status, "COMMITTED",
    "a late cancel must not overwrite a committed workflow");

  const cancelRequestId = randomUUID();
  const cancelWorkflow = await beginAssistantWorkflow({ userId: user.id, requestId: cancelRequestId,
    message: "Create a task then cancel", history: [], scene: { screen: "assistant" } });
  await transitionAssistantWorkflow(user.id, cancelWorkflow.workflow.id, "EXECUTING", "integration_started");
  const cancelOperationId = randomUUID();
  const cancelStep = await beginAssistantWorkflowStep({ userId: user.id, workflowId: cancelWorkflow.workflow.id,
    operationId: cancelOperationId, capabilityId: "tasks.create", arguments: { title: "Must not be created after cancellation" } });
  assert.equal((await requestAssistantWorkflowCancellation(user.id, cancelRequestId)).status, "CANCEL_REQUESTED");
  await assert.rejects(beginAssistantWorkflowStep({ userId: user.id, workflowId: cancelWorkflow.workflow.id,
    operationId: randomUUID(), capabilityId: "tasks.create", arguments: { title: "Must not start another step" } }));
  const cancellationAction = await (await jiti.import("../src/lib/assistant/tools.ts")).executeAssistantTool(user.id,
    "create_task", { title: "Must not be created after cancellation" }, { screen: "assistant" }, undefined,
    cancelOperationId, cancelRequestId, cancelWorkflow.workflow.id);
  assert.equal(cancellationAction.ok, false);
  assert.equal(await db.task.count({ where: { userId: user.id, title: "Must not be created after cancellation" } }), 0);
  assert.equal(await db.assistantActionLog.count({ where: { workflowId: cancelWorkflow.workflow.id } }), 0);
  await finishAssistantWorkflowStep({ userId: user.id, workflowId: cancelWorkflow.workflow.id, stepId: cancelStep.id,
    state: "FAILED", errorCode: "cancelled_before_commit" });
  assert.equal(await transitionAssistantWorkflow(user.id, cancelWorkflow.workflow.id, "CANCELLED", "integration_cancelled"), true);

  const cancelApprovalRequestId = randomUUID();
  const cancelApprovalWorkflow = await beginAssistantWorkflow({ userId: user.id, requestId: cancelApprovalRequestId,
    message: "Rename a task then cancel", history: [], scene: { screen: "assistant" } });
  await transitionAssistantWorkflow(user.id, cancelApprovalWorkflow.workflow.id, "EXECUTING", "integration_started");
  const cancelApprovalTarget = await createTaskForUser(user.id, { title: "Keep original title", tier: "C" });
  const cancelApprovalProposal = await proposeChanges(user.id, [{ kind: "update", taskId: cancelApprovalTarget.id,
    input: { taskId: cancelApprovalTarget.id, title: "Must not apply after cancellation" } }], undefined, undefined,
  { requestId: cancelApprovalRequestId, workflowId: cancelApprovalWorkflow.workflow.id, toolName: "update_task",
    arguments: { taskId: cancelApprovalTarget.id, title: "Must not apply after cancellation" } });
  const cancelApprovalStep = await beginAssistantWorkflowStep({ userId: user.id, workflowId: cancelApprovalWorkflow.workflow.id,
    operationId: "cancel-approval-step", capabilityId: "tasks.update", arguments: { taskId: cancelApprovalTarget.id },
    planVersion: 1, planFingerprint: "a".repeat(64), planStepId: "update" });
  await db.assistantWorkflowStep.update({ where: { id: cancelApprovalStep.id }, data: { state: "WAITING_APPROVAL", receiptId: cancelApprovalProposal.approvalId } });
  await transitionAssistantWorkflow(user.id, cancelApprovalWorkflow.workflow.id, "AWAITING_APPROVAL", "integration_preview");
  assert.equal((await requestAssistantWorkflowCancellation(user.id, cancelApprovalRequestId)).status, "CANCELLED");
  await assert.rejects(approveWorkflowChanges(user.id, cancelApprovalProposal.approvalId), /Approval unavailable or expired/);
  assert.equal((await db.assistantWorkflowStep.findUniqueOrThrow({ where: { id: cancelApprovalStep.id } })).state, "CANCELLED");
  assert.equal((await db.task.findUniqueOrThrow({ where: { id: cancelApprovalTarget.id } })).title, "Keep original title");

  const raceRequestId = randomUUID();
  const raceWorkflow = await beginAssistantWorkflow({ userId: user.id, requestId: raceRequestId,
    message: "Create a task while cancellation races", history: [], scene: { screen: "assistant" } });
  await transitionAssistantWorkflow(user.id, raceWorkflow.workflow.id, "EXECUTING", "integration_started");
  const raceOperationId = randomUUID();
  const [raceAction] = await Promise.all([
    (async () => (await jiti.import("../src/lib/assistant/tools.ts")).executeAssistantTool(user.id,
      "create_task", { title: "Cancellation race task" }, { screen: "assistant" }, undefined,
      raceOperationId, raceRequestId, raceWorkflow.workflow.id))(),
    requestAssistantWorkflowCancellation(user.id, raceRequestId),
  ]);
  const racedTasks = await db.task.count({ where: { userId: user.id, title: "Cancellation race task" } });
  const racedReceipts = await db.assistantActionLog.count({ where: { workflowId: raceWorkflow.workflow.id, operationId: raceOperationId } });
  if (raceAction.ok) {
    assert.equal(racedTasks, 1);
    assert.equal(racedReceipts, 1);
    assert.equal(await transitionAssistantWorkflow(user.id, raceWorkflow.workflow.id, "COMMITTED", "integration_race_committed"), true);
  } else {
    assert.equal(racedTasks, 0);
    assert.equal(racedReceipts, 0);
    assert.equal(await transitionAssistantWorkflow(user.id, raceWorkflow.workflow.id, "CANCELLED", "integration_race_cancelled"), true);
  }
  console.log("Verified cancellation intent blocks new steps, direct commits and pending approval; commit/cancel race has one receipt-backed outcome");
  const retryOperationId = randomUUID();
  const retryStep = await beginAssistantWorkflowStep({ userId: user.id, workflowId: committedWorkflow.workflow.id,
    operationId: retryOperationId, capabilityId: "tasks.create", arguments: { title: "Retry after confirmed failure" } });
  await finishAssistantWorkflowStep({ userId: user.id, workflowId: committedWorkflow.workflow.id,
    stepId: retryStep.id, state: "FAILED", errorCode: "integration_failure" });
  assert.equal(await retryFailedAssistantWorkflowStep({ userId: user.id, workflowId: committedWorkflow.workflow.id,
    stepId: retryStep.id, operationId: retryOperationId }), true);
  assert.equal((await db.assistantWorkflowStep.findUniqueOrThrow({ where: { id: retryStep.id } })).state, "RUNNING");
  assert.equal(await retryFailedAssistantWorkflowStep({ userId: user.id, workflowId: committedWorkflow.workflow.id,
    stepId: retryStep.id, operationId: retryOperationId }), false);
  const receiptOperationId = randomUUID();
  const receiptStep = await beginAssistantWorkflowStep({ userId: user.id, workflowId: committedWorkflow.workflow.id,
    operationId: receiptOperationId, capabilityId: "tasks.create", arguments: { title: "Never replay a receipted action" } });
  await finishAssistantWorkflowStep({ userId: user.id, workflowId: committedWorkflow.workflow.id,
    stepId: receiptStep.id, state: "FAILED", errorCode: "integration_failure" });
  await db.assistantActionLog.create({ data: { userId: user.id, requestId: committedRequestId,
    workflowId: committedWorkflow.workflow.id, operationId: receiptOperationId, toolName: "create_task",
    argsJson: { title: "Never replay a receipted action" }, resultJson: { ok: true } } });
  assert.equal(await retryFailedAssistantWorkflowStep({ userId: user.id, workflowId: committedWorkflow.workflow.id,
    stepId: receiptStep.id, operationId: receiptOperationId }), false);
  const deviceOperationId = randomUUID();
  const deviceStep = await beginAssistantWorkflowStep({ userId: user.id, workflowId: committedWorkflow.workflow.id,
    operationId: deviceOperationId, capabilityId: "focus.start", arguments: { minutes: 25 } });
  await finishAssistantWorkflowStep({ userId: user.id, workflowId: committedWorkflow.workflow.id, stepId: deviceStep.id, state: "WAITING_DEVICE" });
  const claimTokens = [randomUUID(), randomUUID()];
  const claims = await Promise.all(claimTokens.map(token => claimAssistantDeviceStep(committedWorkflow.workflow.id, deviceOperationId, token)));
  assert.equal(claims.filter(Boolean).length, 1, "only one device may claim a waiting step");
  assert.equal(await claimAssistantDeviceStep(committedWorkflow.workflow.id, deviceOperationId, claimTokens[claims.indexOf(true)]), true, "the winning device can retry its claim");
  console.log("Verified workflow idempotency, scoped conflict, approval linkage, direct-write receipts and step transitions");

  const recurringReminder = await db.reminder.create({ data: {
    userId: user.id, clientRequestId: randomUUID(), title: "Review notes",
    scheduledAt: new Date(Date.now() + 24 * 60 * 60_000), timeZone: "Asia/Kolkata", repeatDays: "1,3,5",
  } });
  const notificationIds = [1200000001, 1200000002, 1200000003];
  const recurringDelivery = await db.reminderDelivery.create({ data: {
    reminderId: recurringReminder.id, deviceId: randomUUID(), notificationId: notificationIds[0], notificationIds,
  } });
  assert.deepEqual(recurringDelivery.notificationIds, notificationIds);
  assert.equal((await db.reminder.findFirstOrThrow({ where: { id: recurringReminder.id, userId: user.id } })).repeatDays, "1,3,5");
  console.log("Verified multi-weekday reminder and all per-device notification IDs persist");

  const { ASSISTANT_CAPABILITIES } = await jiti.import("../src/lib/assistant/tools.ts");
  const { validateAssistantRoutine } = await jiti.import("../src/lib/assistant/routinePolicy.ts");
  const routineDefinition = validateAssistantRoutine({ name: "Study Mode", steps: [
    { capabilityId: "tasks.create", input: { title: "Review lecture notes", type: "DAILY", tier: "A" } },
  ] }, ASSISTANT_CAPABILITIES);
  assert.equal(routineDefinition.valid, true);
  const routine = await db.assistantRoutine.create({ data: {
    userId: user.id, name: routineDefinition.definition.name,
    normalizedName: routineDefinition.definition.normalizedName, version: 1,
    stepsJson: routineDefinition.definition.steps,
  } });
  await db.assistantRoutineVersion.create({ data: { routineId: routine.id, version: 1,
    name: routine.name, stepsJson: routineDefinition.definition.steps } });
  const routineRun = await db.assistantRoutineRun.create({ data: { userId: user.id, routineId: routine.id,
    routineName: routine.name, routineVersion: 1, requestId: randomUUID(), status: "COMPLETED",
    resultsJson: [{ ordinal: 1, capabilityId: "tasks.create", ok: true }] } });
  assert.equal((await db.assistantRoutineVersion.findUniqueOrThrow({ where: { routineId_version: { routineId: routine.id, version: 1 } } })).name, "Study Mode");
  assert.equal((await db.assistantRoutineRun.findFirstOrThrow({ where: { id: routineRun.id, userId: user.id } })).routineVersion, 1);
  const oldActivity = new Date(Date.now() - 120_000);
  await db.assistantRoutineRun.update({ where: { id: routineRun.id }, data: { status: "WAITING_DEVICE", updatedAt: oldActivity } });
  const resumed = await db.assistantRoutineRun.update({ where: { id: routineRun.id }, data: { status: "RUNNING" } });
  assert.ok(resumed.updatedAt.getTime() > oldActivity.getTime() + 90_000, "resuming refreshes the stale-run clock");
  const staleClaim = await db.assistantRoutineRun.updateMany({ where: { id: routineRun.id, userId: user.id, status: "RUNNING", updatedAt: oldActivity }, data: { updatedAt: new Date() } });
  assert.equal(staleClaim.count, 0, "a status check using an old activity timestamp cannot claim a refreshed run");
  const observed = resumed.updatedAt;
  const competingClaims = await Promise.all([1, 2].map(offset => db.assistantRoutineRun.updateMany({
    where: { id: routineRun.id, userId: user.id, status: "RUNNING", updatedAt: observed },
    data: { updatedAt: new Date(observed.getTime() + offset) },
  })));
  assert.equal(competingClaims.reduce((sum, claim) => sum + claim.count, 0), 1, "only one status check can claim the observed run version");
  await assert.rejects(db.$transaction(async tx => {
    await tx.assistantWorkflowStep.update({ where: { id: deviceStep.id }, data: { state: "OUTCOME_UNKNOWN" } });
    await tx.assistantRoutineRun.update({ where: { id: routineRun.id }, data: { status: "FAILED" } });
    throw new Error("simulated reconciliation interruption");
  }), /simulated reconciliation interruption/);
  assert.equal((await db.assistantWorkflowStep.findUniqueOrThrow({ where: { id: deviceStep.id } })).state, "WAITING_DEVICE");
  assert.equal((await db.assistantRoutineRun.findUniqueOrThrow({ where: { id: routineRun.id } })).status, "RUNNING");
  await db.assistantRoutine.update({ where: { id: routine.id }, data: { deletedAt: new Date(), enabled: false } });
  assert.equal((await db.assistantRoutineRun.findUniqueOrThrow({ where: { id: routineRun.id } })).routineId, routine.id);
  const replacementRoutine = await db.assistantRoutine.create({ data: {
    userId: user.id, name: "Study Mode", normalizedName: "study mode", version: 1,
    stepsJson: routineDefinition.definition.steps,
  } });
  assert.equal(replacementRoutine.name, "Study Mode");
  console.log("Verified account-scoped routine definitions, immutable version snapshots, run history and soft deletion");

  const { velloreTimetableContext } = await jiti.import("../src/lib/assistant/velloreTimetable.ts");
  const rows = [
    ["BCSE301L", "Software Engineering", "F2+TF2", "SJT423"],
    ["BCSE301P", "Software Engineering Lab", "L27+L28", "SJT316"],
    ["BCSE305L", "Embedded Systems", "A2+TA2", "SJT627"],
    ["BCSE309L", "Cryptography and Network Security", "G2+TG2", "SJT602"],
    ["BCSE309P", "Cryptography and Network Security Lab", "L3+L4", "SJT419"],
    ["BCSE310L", "IoT Architectures and Protocols", "C2+TC2", "SJT408"],
    ["BCSE311L", "Sensors and Actuator Devices", "D2", "SJT421"],
    ["BCSE311P", "Sensors and Actuator Devices Lab", "L29+L30", "SJT516"],
    ["BCSE313L", "Fundamentals of Fog and Edge Computing", "B2+TB2", "SJT505"],
    ["BSTS302P", "Advanced Competitive Coding - II", "E2+TE2", "SJT508"],
  ];
  const copied = rows.map(([code, title, slots, venue]) =>
    `${code} - ${title}\n\n( Theory Only )\n\nVL00000000001\n\n${slots} -\n\n${venue}\n\nRegistered and Approved`).join("\n\n");
  const parsed = velloreTimetableContext(copied);
  assert.equal(parsed.length, 10);
  assert.deepEqual(parsed[1].periods, [
    { slot: "L27", day: "Friday", start: "09:51", end: "10:40" },
    { slot: "L28", day: "Friday", start: "10:41", end: "11:30" },
  ]);
  assert.equal(parsed.flatMap(course => course.periods).length, 26);
  const { executeAssistantTool } = await jiti.import("../src/lib/assistant/tools.ts");
  const { approveChanges, invalidatePendingApproval } = await jiti.import("../src/lib/assistant/approval.ts");
  const timetableUser = await db.user.create({ data: { email: randomUUID() + "@example.invalid" } });
  try {
    const { runAssistantTurn } = await jiti.import("../src/lib/assistant/provider.ts");
    const routineCountBeforeDraft = await db.assistantRoutine.count({ where: { userId: timetableUser.id } });
    const savedFetch = globalThis.fetch;
    let draftCalls = 0;
    try {
      globalThis.fetch = async (_url, options) => {
        const payload = JSON.parse(options.body);
        assert.ok(payload.tools.some(tool => tool.function.name === "draft_routine"));
        if (draftCalls++ === 0) return Response.json({ choices: [{ message: { tool_calls: [{
          id: "routine-draft", function: { name: "draft_routine", arguments: JSON.stringify({
            name: "Morning reset", steps: [{ capabilityId: "tasks.create", input: { title: "Plan today", type: "DAILY", tier: "B" } }],
          }) },
        }] } }] });
        return Response.json({ choices: [{ message: { content: "Review this draft and select Save routine if you want to keep it." } }] });
      };
      const drafted = await runAssistantTurn(timetableUser.id, "Make a morning reset routine with a task to plan my day.",
        { screen: "assistant" }, [], { apiKey: "fake-test-key", model: "test-model" });
      assert.match(drafted.reply, /select Save routine/i);
      const proposal = drafted.toolResults.find(result => result.tool === "draft_routine")?.result?.routineDraft;
      assert.equal(proposal.name, "Morning reset");
      assert.equal(proposal.preview.length, 1);
      assert.equal(await db.assistantRoutine.count({ where: { userId: timetableUser.id } }), routineCountBeforeDraft,
        "drafting must not persist a routine");
    } finally {
      globalThis.fetch = savedFetch;
    }
    const liveFetch = globalThis.fetch;
    let calls = 0;
    try {
      globalThis.fetch = async (_url, options) => {
        calls++;
        const payload = JSON.parse(options.body);
        assert.ok(payload.tools.some(tool => tool.function.name === "preview_vellore_timetable"));
        return Response.json({ choices: [{ message: { tool_calls: [{
          id: "class-import", function: { name: "preview_vellore_timetable", arguments: '{"destination":"WEEKLY","tier":"S"}' },
        }] } }] });
      };
      const userRequest = "All classes are s tier of importance get my time table set in habits on every day with venues: " + copied;
      const turn = await runAssistantTurn(timetableUser.id, userRequest, { screen: "assistant" }, [],
        { apiKey: "fake-test-key", model: "nvidia/nemotron-3.5-lightning:free" });
      assert.equal(calls, 1);
      const timetable = turn.toolResults.find(result => result.tool === "preview_vellore_timetable").result;
      assert.equal(timetable.changes.length, 23);
      assert.ok(timetable.changes.every(change => change.input.type === "WEEKLY" && change.input.tier === "S" && change.input.venue));
      assert.equal(await db.task.count({ where: { userId: timetableUser.id } }), 0);
      const approvals = await Promise.all([
        approveChanges(timetableUser.id, timetable.approvalId),
        approveChanges(timetableUser.id, timetable.approvalId),
      ]);
      assert.deepEqual(approvals, [{ appliedCount: 23 }, { appliedCount: 23 }]);
      const habits = await db.task.findMany({ where: { userId: timetableUser.id } });
      assert.equal(habits.length, 23);
      assert.deepEqual([...new Set(habits.map(task => task.repeatDays))].sort(), ["1", "2", "3", "4", "5"]);
      assert.equal(habits.find(task => task.title === "Software Engineering Lab").repeatDays, "5");
      await db.task.deleteMany({ where: { userId: timetableUser.id } });
      globalThis.fetch = async () => new Response(null, { status: 503 });
      const failure = await runAssistantTurn(timetableUser.id, userRequest, { screen: "assistant" }, [],
        { apiKey: "fake-test-key", model: "nvidia/nemotron-3.5-lightning:free" });
      assert.match(failure.reply, /HTTP 503/);
    } finally {
      globalThis.fetch = liveFetch;
    }
    const icsFetch = globalThis.fetch;
    let icsCalls = 0;
    let icsRequestPayload = "";
    try {
      globalThis.fetch = async (_url, options) => {
        const payload = JSON.parse(options.body);
        if (icsCalls++ === 0) {
          icsRequestPayload = JSON.stringify(payload);
          return Response.json({ choices: [{ message: { tool_calls: [{
            id: "ics-import", function: { name: "preview_timetable", arguments: JSON.stringify({ items: [
              { title: "Algorithms", destination: "DAILY", tier: "A", venue: "Room 2",
                start: "2030-01-07T09:00+05:30", end: "2030-01-07T09:50+05:30" },
            ] }) },
          }] } }] });
        }
        return Response.json({ choices: [{ message: { content: "Review the proposed calendar import and approve it when ready." } }] });
      };
      const imported = await runAssistantTurn(timetableUser.id,
        "Add this class to my quests as A-tier:\nBEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nSUMMARY:Algorithms\nLOCATION:Room 2\nDTSTART;TZID=Asia/Kolkata:20300107T090000\nDTEND;TZID=Asia/Kolkata:20300107T095000\nEND:VEVENT\nEND:VCALENDAR",
        { screen: "assistant", timeZone: "Asia/Kolkata" }, [], { apiKey: "fake-test-key", model: "test-model" });
      assert.equal(icsCalls, 1, `calendar provider turn failed: ${JSON.stringify({ issue: imported.issue, reply: imported.reply, toolResults: imported.toolResults })}`);
      const icsTools = JSON.parse(icsRequestPayload).tools;
      assert.ok(icsTools.some(tool => tool.function.name === "preview_timetable"), "calendar-only requests must receive the timetable preview tool");
      assert.ok(icsRequestPayload.includes("calendarImport"), "normalized calendar events must reach the model");
      assert.ok(icsRequestPayload.includes("sourceTimeZone") && icsRequestPayload.includes("Asia/Kolkata"));
      assert.ok(!icsRequestPayload.includes("DTSTART;TZID=Asia/Kolkata"), "raw calendar data must stay out of the model prompt");
      const icsPreview = imported.toolResults.find(result => result.tool === "preview_timetable")?.result;
      assert.equal(icsPreview.changes[0].title, "Algorithms");
      assert.equal(icsPreview.changes[0].input.venue, "Room 2");
      assert.equal(icsPreview.changes[0].input.tier, "A");
      assert.equal(await db.task.count({ where: { userId: timetableUser.id } }), 0,
        "calendar import must remain an approval proposal until explicit approval");
      await approveChanges(timetableUser.id, icsPreview.approvalId);
      assert.equal(await db.task.count({ where: { userId: timetableUser.id } }), 1);
      await db.task.deleteMany({ where: { userId: timetableUser.id } });
    } finally {
      globalThis.fetch = icsFetch;
    }
    const items = [
      { title: "History seminar", destination: "DAILY", tier: "B", venue: "Room 10", start: "2030-01-07T10:00+05:30", end: "2030-01-07T10:50+05:30" },
      { title: "Design lab", destination: "WEEKLY", tier: "A", start: "2030-01-07T11:00+05:30", end: "2030-01-07T12:40+05:30" },
      { title: "Study group", destination: "BACKLOG", tier: "C", start: "2030-01-08T08:00+05:30", end: "2030-01-08T08:30+05:30" },
    ];
    const preview = await executeAssistantTool(timetableUser.id, "preview_timetable", { items }, { screen: "overview", contextDomains: ["tasks", "schedule", "productivity"] });
    assert.equal(preview.ok, true, JSON.stringify(preview.result));
    assert.equal(preview.result.changes.length, 3);
    assert.equal(await db.task.count({ where: { userId: timetableUser.id } }), 0);
    await assert.rejects(approveChanges(user.id, preview.result.approvalId));
    assert.deepEqual(await approveChanges(timetableUser.id, preview.result.approvalId), { appliedCount: 3 });
    assert.deepEqual(await approveChanges(timetableUser.id, preview.result.approvalId), { appliedCount: 3 });
    await assert.rejects(executeAssistantTool(timetableUser.id, "preview_timetable", {
      items: [{ ...items[0], end: "2030-01-07T09:50+05:30" }],
    }, { screen: "overview", contextDomains: ["tasks", "schedule", "productivity"] }));
    const imported = await db.task.findMany({ where: { userId: timetableUser.id }, orderBy: { plannedStartTime: "asc" } });
    assert.deepEqual(imported.map(task => [task.type, task.tier, task.venue, task.repeatDays]), [
      ["DAILY", "B", "Room 10", null], ["WEEKLY", "A", null, "1"], ["BACKLOG", "C", null, null],
    ]);
    assert.equal(imported[0].plannedStartTime.toISOString(), "2030-01-07T04:30:00.000Z");
    await assert.rejects(executeAssistantTool(timetableUser.id, "preview_timetable", { items: [
      { title: "Duplicate lab", destination: "WEEKLY", tier: "A", venue: "SJT316",
        start: "2030-01-07T11:30+05:30", end: "2030-01-07T12:20+05:30" },
    ] }, { screen: "overview", contextDomains: ["tasks", "schedule", "productivity"] }), /overlaps|already contains/i);

    const stalePreview = await executeAssistantTool(timetableUser.id, "preview_timetable", { items: [
      { title: "Tuesday lecture", destination: "WEEKLY", tier: "A", venue: "SJT316",
        start: "2030-01-08T10:00+05:30", end: "2030-01-08T10:50+05:30" },
    ] }, { screen: "overview", contextDomains: ["tasks", "schedule", "productivity"] });
    await db.task.create({ data: { userId: timetableUser.id, title: "New Tuesday class", type: "WEEKLY", tier: "S",
      category: "ACADEMICS", plannedDate: new Date("2030-01-08T00:00:00Z"), repeatDays: "2",
      plannedStartTime: new Date("2030-01-08T04:30:00Z"), plannedEndTime: new Date("2030-01-08T05:20:00Z") } });
    await assert.rejects(approveChanges(timetableUser.id, stalePreview.result.approvalId), /overlaps/i);

    const undoArgs = { target: "timetable_import" };
    const undoImport = () => executeAssistantTool(timetableUser.id, "undo_last_action", undoArgs, { screen: "assistant", contextDomains: ["tasks"] });
    const undo = await undoImport();
    assert.equal(undo.result.changes.length, 3);
    await assert.rejects(approveChanges(user.id, undo.result.approvalId));
    assert.equal(await db.task.count({ where: { userId: timetableUser.id } }), 4);
    assert.deepEqual(await Promise.all([approveChanges(timetableUser.id, undo.result.approvalId),
      approveChanges(timetableUser.id, undo.result.approvalId)]), [{ appliedCount: 3 }, { appliedCount: 3 }]);
    assert.deepEqual(await approveChanges(timetableUser.id, preview.result.approvalId), { appliedCount: 3 });
    assert.deepEqual((await db.task.findMany({ where: { userId: timetableUser.id } })).map(task => task.title), ["New Tuesday class"]);
    assert.match((await undoImport()).result.reason, /already undone/i);

    const reimport = await executeAssistantTool(timetableUser.id, "preview_timetable", { items }, { screen: "overview", contextDomains: ["tasks", "schedule", "productivity"] });
    await approveChanges(timetableUser.id, reimport.result.approvalId);
    const guardedUndo = await undoImport();
    const seminar = await db.task.findFirstOrThrow({ where: { userId: timetableUser.id, title: items[0].title } });
    await updateTaskForUser(timetableUser.id, { taskId: seminar.id, title: "Edited seminar", expectedVersion: seminar.version });
    await assert.rejects(approveChanges(timetableUser.id, guardedUndo.result.approvalId), /imported task was changed/i);
    assert.equal(await db.task.count({ where: { userId: timetableUser.id } }), 4);
    await assert.rejects(undoImport(), /imported task was changed/i);

    const largeBatch = Array.from({ length: 60 }, (_, index) => ({ ...items[0], title: `Period ${index + 1}`,
      start: new Date(Date.UTC(2031, 0, index + 1, 10)).toISOString().slice(0, 16) + "Z",
      end: new Date(Date.UTC(2031, 0, index + 1, 11)).toISOString().slice(0, 16) + "Z" }));
    const largeImport = await executeAssistantTool(timetableUser.id, "preview_timetable", { items: largeBatch }, { screen: "overview", contextDomains: ["tasks", "schedule", "productivity"] });
    await approveChanges(timetableUser.id, largeImport.result.approvalId);
    const largeUndo = await undoImport();
    assert.equal(largeUndo.result.changes.length, 60);
    assert.deepEqual(await approveChanges(timetableUser.id, largeUndo.result.approvalId), { appliedCount: 60 });
    assert.equal(await db.task.count({ where: { userId: timetableUser.id } }), 4);

    const currentDay = new Date().toISOString().slice(0, 10);
    const recurringImport = await executeAssistantTool(timetableUser.id, "preview_timetable", { items: [
      { ...items[1], title: "Recurring progress guard", start: `${currentDay}T18:00Z`, end: `${currentDay}T18:50Z` },
    ] }, { screen: "overview", contextDomains: ["tasks", "schedule", "productivity"] });
    await approveChanges(timetableUser.id, recurringImport.result.approvalId);
    const occurrenceUndo = await undoImport();
    const template = await db.task.findFirstOrThrow({ where: { userId: timetableUser.id, title: "Recurring progress guard" } });
    await completeTaskForUser(timetableUser.id, template.id);
    assert.equal(await db.task.count({ where: { userId: timetableUser.id, templateId: template.id } }), 1);
    await assert.rejects(approveChanges(timetableUser.id, occurrenceUndo.result.approvalId), /imported task was changed, removed, or logged/i);
    console.log("Verified timetable rollback approval, isolation, concurrent retries, and edit conflicts");
  } finally {
    await db.user.delete({ where: { id: timetableUser.id } });
  }
  const { issueMobileCode, exchangeMobileCode } = await jiti.import("../src/lib/mobile-auth.ts");
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const code = await issueMobileCode(user.id, challenge);
  assert.equal(await exchangeMobileCode(code, randomBytes(32).toString("base64url")), null);
  const exchanges = await Promise.all([exchangeMobileCode(code, verifier), exchangeMobileCode(code, verifier)]);
  const response = exchanges.find(Boolean);
  assert.equal(exchanges.filter(Boolean).length, 1);
  assert.deepEqual(await response.json(), { success: true, userId: user.id });
  assert.match(response.headers.get("set-cookie"), /next-auth\.session-token=/);
  const expiredMobileCode = await issueMobileCode(user.id, challenge);
  await db.verificationToken.updateMany({ where: { identifier: `android:${challenge}:${user.id}` },
    data: { expires: new Date(0) } });
  assert.equal(await exchangeMobileCode(expiredMobileCode, verifier), null);
  console.log("Verified Google session handoff challenge, expiry and concurrent replay");

  const create = (title, options) => createTaskForUser(user.id, { title, tier: "A", ...options });
  const skipHabit = await create("Skip occurrence probe", { type: "WEEKLY", repeatDays: String(new Date().getDay()) });
  await seedTodayLog(user.id);
  const possibleBeforeSkip = await db.dayLog.findUniqueOrThrow({ where: { userId_date: { userId: user.id, date: new Date(new Date().setHours(0, 0, 0, 0)) } } });
  const userBeforeSkip = await db.user.findUniqueOrThrow({ where: { id: user.id } });
  const skipInstanceId = "local_" + randomUUID();
  const skipResult = await setHabitOccurrenceSkippedForUser(user.id, skipHabit.id, true, skipInstanceId);
  assert.equal(skipResult.task.isSkipped, true);
  assert.equal(skipResult.task.isCompleted, false);
  assert.equal((await setHabitOccurrenceSkippedForUser(user.id, skipHabit.id, true, skipInstanceId)).alreadyApplied, true);
  assert.equal((await db.dayLog.findUniqueOrThrow({ where: { userId_date: { userId: user.id, date: new Date(new Date().setHours(0, 0, 0, 0)) } } })).possibleXP,
    possibleBeforeSkip.possibleXP - possibleXPForTask("A", false));
  const userAfterSkip = await db.user.findUniqueOrThrow({ where: { id: user.id } });
  assert.equal(userAfterSkip.xp, userBeforeSkip.xp);
  assert.equal(userAfterSkip.coins, userBeforeSkip.coins);
  await assert.rejects(completeTaskForUser(user.id, skipHabit.id), /skipped/i);
  await setHabitOccurrenceSkippedForUser(user.id, skipHabit.id, false, skipInstanceId);
  assert.equal((await db.task.findUniqueOrThrow({ where: { id: skipInstanceId } })).isSkipped, false);
  assert.equal((await db.dayLog.findUniqueOrThrow({ where: { userId_date: { userId: user.id, date: new Date(new Date().setHours(0, 0, 0, 0)) } } })).possibleXP,
    possibleBeforeSkip.possibleXP);
  const futureOccurrenceDate = new Date(new Date().setHours(0, 0, 0, 0));
  futureOccurrenceDate.setDate(futureOccurrenceDate.getDate() + 7);
  const futureOccurrenceId = "local_" + randomUUID();
  const futureSkip = await setHabitOccurrenceSkippedForUser(user.id, skipHabit.id, true, futureOccurrenceId,
    undefined, futureOccurrenceDate);
  assert.equal(futureSkip.task.isSkipped, true);
  assert.equal(futureSkip.task.scheduledDate.toDateString(), futureOccurrenceDate.toDateString());
  await setHabitOccurrenceSkippedForUser(user.id, skipHabit.id, false, futureOccurrenceId, undefined, futureOccurrenceDate);
  assert.equal((await db.task.findUniqueOrThrow({ where: { id: futureOccurrenceId } })).isSkipped, false);
  await deleteTaskForUser(user.id, skipHabit.id);
  const task = await create("Concurrent completion");
  const outcomes = await Promise.allSettled(Array.from({ length: 8 }, () => completeTaskForUser(user.id, task.id)));
  assert.equal(outcomes.filter(r => r.status === "fulfilled").length, 1);
  const tasks = await Promise.all([create("Partial", { frequency: 2 }), create("Other")]);
  await Promise.all(tasks.map(t => completeTaskForUser(user.id, t.id)));
  const profile = await db.user.findUniqueOrThrow({ where: { id: user.id } });
  assert.equal(profile.xp, 150);
  assert.equal(profile.coins, 15);
  assert.equal(profile.streakDays, 1);
  const log = await db.dayLog.findFirstOrThrow({ where: { userId: user.id } });
  assert.equal(log.tasksDone, 2);
  assert.equal(log.totalXP, 150);
  const undos = await Promise.allSettled([1, 2].map(() => uncompleteTaskForUser(user.id, task.id)));
  assert.equal(undos.filter(r => r.status === "fulfilled").length, 1);
  const weekly = await create("Weekly", { type: "WEEKLY", frequency: 2, venue: " SJT316 " });
  await Promise.all([1, 2].map(() => completeTaskForUser(user.id, weekly.id)));
  const instances = await db.task.findMany({ where: { userId: user.id, templateId: weekly.id } });
  assert.equal(instances.length, 1);
  assert.equal(instances[0].completedFrequency, 2);
  assert.equal(instances[0].venue, "SJT316");
  assert.equal(instances[0].finalPoints, 70);
  const mutation = {
    clientMutationId: randomUUID(), operation: "COMPLETE_TASK", entityType: "TASK",
    entityId: tasks[0].id, payload: { count: 1, expectedVersion: 2 },
  };
  const results = await Promise.all(Array.from({ length: 12 }, () => processTaskMutation(user.id, mutation)));
  assert.equal(results[0].status, "APPLIED");
  for (const result of results) assert.deepEqual(JSON.parse(JSON.stringify(result)), JSON.parse(JSON.stringify(results[0])));
  const completed = await db.task.findUniqueOrThrow({ where: { id: tasks[0].id } });
  assert.equal(completed.completedFrequency, 2);
  assert.equal(completed.finalPoints, 60);
  const reused = await processTaskMutation(user.id, { ...mutation, payload: { count: 2 } });
  assert.equal(reused.status, "REJECTED");
  for (const [payload, entityId, expected] of [
    [mutation.payload, completed.id, "CONFLICT"],
    [{}, randomUUID(), "REJECTED"],
  ]) {
    const attempt = { ...mutation, clientMutationId: randomUUID(), entityId, payload };
    const first = await processTaskMutation(user.id, attempt);
    assert.equal(first.status, expected);
    const second = await processTaskMutation(user.id, attempt);
    assert.deepEqual(second, JSON.parse(JSON.stringify(first)));
  }
  const other = await db.user.create({ data: { email: randomUUID() + "@example.invalid" } });
  try {
    assert.equal((await processTaskMutation(other.id, mutation)).status, "REJECTED");
  } finally {
    await db.user.delete({ where: { id: other.id } });
  }
  const divided = await create("Rounded coins", { tier: "B", frequency: 2 });
  const before = await db.user.findUniqueOrThrow({ where: { id: user.id } });
  await completeTaskForUser(user.id, divided.id);
  await completeTaskForUser(user.id, divided.id);
  await deleteTaskForUser(user.id, divided.id);
  const after = await db.user.findUniqueOrThrow({ where: { id: user.id } });
  assert.equal(after.xp, before.xp);
  assert.equal(after.coins, before.coins);
  const firstDay = new Date(2031, 1, 1);
  const secondDay = new Date(2031, 1, 2);
  const scheduled = await create("Move possible XP", { scheduledDate: firstDay });
  await updateTaskForUser(user.id, { taskId: scheduled.id, scheduledDate: secondDay, tier: "S", allocatedDuration: 30 });
  const possible = async date => (await db.dayLog.findUniqueOrThrow({
    where: { userId_date: { userId: user.id, date } },
  })).possibleXP;
  assert.equal(await possible(firstDay), 0);
  assert.equal(await possible(secondDay), 125);
  await deleteTaskForUser(user.id, scheduled.id);
  assert.equal(await possible(secondDay), 0);
  const failedId = randomUUID();
  // In the disposable database, reject just this receipt after the domain writes.
  const constraint = "test_receipt_" + failedId.replaceAll("-", "");
  await pool.query(`ALTER TABLE "SyncMutation" ADD CONSTRAINT "${constraint}" CHECK ("clientMutationId" <> '${failedId}')`);
  const candidate = { ...mutation, clientMutationId: failedId, entityId: randomUUID(),
    operation: "CREATE_TASK", payload: { title: "Rollback probe" } };
  try {
    await assert.rejects(processTaskMutation(user.id, candidate));
    assert.equal(await db.task.count({ where: { id: candidate.entityId } }), 0);
  } finally {
    await pool.query(`ALTER TABLE "SyncMutation" DROP CONSTRAINT "${constraint}"`);
  }
  assert.equal((await processTaskMutation(user.id, candidate)).status, "APPLIED");
  const scene = { screen: "overview", contextDomains: ["tasks", "schedule", "productivity"] };
  const bulkToday = new Date();
  const bulkDate = new Date(Date.UTC(bulkToday.getUTCFullYear(), bulkToday.getUTCMonth(), bulkToday.getUTCDate()));
  const bulkTomorrow = new Date(bulkDate.getTime() + 86_400_000);
  const bulkUser = await db.user.create({ data: { email: randomUUID() + "@example.invalid" } });
  const bulkMoveTask = await createTaskForUser(bulkUser.id, { title: "Bulk move candidate", scheduledDate: bulkDate });
  const bulkExcludedTask = await createTaskForUser(bulkUser.id, { title: "DBMS exam", scheduledDate: bulkDate });
  const bulkDueTodayTask = await createTaskForUser(bulkUser.id, { title: "Submit tonight", scheduledDate: bulkDate, deadline: bulkDate });
  const bulkPastDueTask = await createTaskForUser(bulkUser.id, { title: "Already overdue", scheduledDate: bulkDate, deadline: new Date(bulkDate.getTime() - 86_400_000) });
  const bulkPreview = await executeAssistantTool(bulkUser.id, "preview_bulk_move", {
    excludeTitleTerms: ["DBMS"], excludeDueToday: true,
  }, { ...scene, timeZone: "UTC", contextDomains: ["tasks"] });
  assert.equal(bulkPreview.ok, true);
  assert.deepEqual(bulkPreview.result.bulkMoveSummary.included.map(task => task.id), [bulkMoveTask.id]);
  assert.deepEqual(bulkPreview.result.bulkMoveSummary.excluded.map(task => [task.id, task.reason]), [
    [bulkExcludedTask.id, "excluded-title"], [bulkDueTodayTask.id, "due-today"], [bulkPastDueTask.id, "past-deadline"],
  ]);
  assert.equal((await db.task.findUniqueOrThrow({ where: { id: bulkMoveTask.id } })).scheduledDate.getTime(), bulkDate.getTime());
  const staleBulkPreview = await executeAssistantTool(bulkUser.id, "preview_bulk_move", {
    excludeTitleTerms: ["DBMS"], excludeDueToday: true,
  }, { ...scene, timeZone: "UTC", contextDomains: ["tasks"] });
  assert.equal((await invalidatePendingApproval(bulkUser.id, staleBulkPreview.result.approvalId)).invalidated, true);
  await assert.rejects(approveChanges(bulkUser.id, staleBulkPreview.result.approvalId), /unavailable or expired/i);
  assert.equal((await approveChanges(bulkUser.id, bulkPreview.result.approvalId)).appliedCount, 1);
  assert.equal((await db.task.findUniqueOrThrow({ where: { id: bulkMoveTask.id } })).scheduledDate.getTime(), bulkTomorrow.getTime());
  const bulkUndo = await executeAssistantTool(bulkUser.id, "undo_last_action", {}, { ...scene, contextDomains: ["tasks"] });
  assert.equal(bulkUndo.ok, true);
  assert.equal(bulkUndo.result.requiresConfirmation, true);
  assert.equal((await approveChanges(bulkUser.id, bulkUndo.result.approvalId)).appliedCount, 1);
  assert.equal((await db.task.findUniqueOrThrow({ where: { id: bulkMoveTask.id } })).scheduledDate.getTime(), bulkDate.getTime());
  await db.user.delete({ where: { id: bulkUser.id } });
  console.log("Verified scoped bulk move, due/exclusion review, approval and guarded batch undo");
  const quest = await executeAssistantTool(user.id, "create_task", { title: "Assistant daily quest", frequency: 2 }, scene);
  assert.ok(quest.ok && quest.result.scheduledDate);
  assert.equal(quest.result.frequency, 2);
  assert.equal((await executeAssistantTool(user.id, "create_task", { title: "Invalid", scheduledDate: "whenever" }, scene)).ok, false);
  assert.equal((await executeAssistantTool(user.id, "create_task", { title: "Invalid habit", type: "WEEKLY" }, scene)).ok, false);
  const productivity = await executeAssistantTool(user.id, "get_productivity", { days: 7 }, scene);
  assert.ok(productivity.ok && productivity.result.activity.length);
  const analyticsUser = await db.user.create({ data: { email: randomUUID() + "@example.invalid" } });
  let analyticsFailure;
  try {
    const analyticsFam = await db.fam.create({ data: { name: "Analytics fixture", ownerId: analyticsUser.id,
      memberships: { create: { userId: analyticsUser.id } } } });
    await db.task.create({ data: { userId: analyticsUser.id, title: "Completed analytics fixture", plannedDate: new Date(),
      isCompleted: true, completedAt: new Date(), category: "ACADEMICS" } });
    const analyticsScene = { screen: "fam", selectedFamId: analyticsFam.id, contextDomains: ["fam"] };
    const analytics = await executeAssistantTool(analyticsUser.id, "get_fam_analytics", {}, analyticsScene);
    assert.equal(analytics.ok, true, JSON.stringify(analytics.result));
    assert.equal(analytics.result.famName, "Analytics fixture");
    assert.equal(analytics.result.weeklyMomentum.length, 7);
    assert.equal(analytics.result.monthlyMomentum.length, 30);
    assert.equal(analytics.result.habitDistribution.find(row => row.category === "ACADEMICS")?.count, 1);
    assert.ok(!JSON.stringify(analytics.result).includes(analyticsUser.id));
    const nameScopedAnalytics = await executeAssistantTool(analyticsUser.id, "get_fam_analytics", { famName: "analytics fixture" },
      { screen: "assistant", contextDomains: ["fam"] });
    assert.equal(nameScopedAnalytics.ok, true);
    const observer = await db.user.create({ data: { email: randomUUID() + "@example.invalid" } });
    try {
      const otherFamAnalytics = await executeAssistantTool(observer.id, "get_fam_analytics", { famName: "Analytics fixture" },
        { screen: "assistant", contextDomains: ["fam"] });
      assert.equal(otherFamAnalytics.ok, true);
      assert.match(otherFamAnalytics.result.error, /No Fam with that exact name/);
      const otherProductivity = await executeAssistantTool(observer.id, "get_productivity", { days: 7 }, scene);
      assert.equal(otherProductivity.result.xp, 0);
      const otherScene = await executeAssistantTool(observer.id, "get_scene", {}, { ...scene, contextDomains: ["tasks"], selectedTaskId: quest.result.id });
      assert.equal(otherScene.result.selectedTask, null);
    } finally {
      await db.user.delete({ where: { id: observer.id } });
    }
  } catch (error) {
    analyticsFailure = error;
    throw error;
  } finally {
    const cleanupErrors = [];
    for (const [label, cleanup] of [
      ["analytics Fam", () => db.fam.deleteMany({ where: { ownerId: analyticsUser.id } })],
      ["analytics tasks", () => db.task.deleteMany({ where: { userId: analyticsUser.id } })],
      ["analytics owner", () => db.user.delete({ where: { id: analyticsUser.id } })],
    ]) {
      try { await cleanup(); } catch (error) { cleanupErrors.push(new Error(`Failed to clean ${label}`, { cause: error })); }
    }
    if (cleanupErrors.length) {
      if (analyticsFailure) console.error(new AggregateError(cleanupErrors, "Analytics fixture cleanup failed after test failure"));
      else throw new AggregateError(cleanupErrors, "Analytics fixture cleanup failed");
    }
  }
  const ask = args => executeAssistantTool(user.id, "delete_task", args, scene);
  const denied = await ask({ taskId: candidate.entityId, confirmed: true });
  assert.equal(denied.ok, false);
  const preview = await ask({ taskId: candidate.entityId });
  assert.ok(preview.result.requiresConfirmation);
  assert.ok(await db.task.findUnique({ where: { id: candidate.entityId } }));
  await assert.rejects(approveChanges(other.id, preview.result.approvalId));
  await approveChanges(user.id, preview.result.approvalId);
  assert.deepEqual(await approveChanges(user.id, preview.result.approvalId), { appliedCount: 1 });
  assert.equal(await db.task.count({ where: { id: candidate.entityId } }), 0);
  const { runAssistantTurn } = await jiti.import("../src/lib/assistant/provider.ts");
  const originalFetch = globalThis.fetch;
  const oldProvider = process.env.AI_PROVIDER;
  const oldKey = process.env.AI_API_KEY;
  process.env.AI_PROVIDER = "openai";
  process.env.AI_API_KEY = "mock-provider-key";
  let turns = 0;
  globalThis.fetch = async () => {
    turns++;
    return Response.json({ choices: [{ message: { tool_calls: [{
      id: "call-" + turns, type: "function", function: { name: "delete_task",
        arguments: JSON.stringify({ taskId: weekly.id, ...(turns === 1 ? {} : { confirmed: true }) }) },
    }] } }] });
  };
  try {
    const response = await runAssistantTurn(user.id, "Delete this task", scene);
    assert.equal(turns, 1);
    assert.equal(response.toolResults.find(result => result.tool === "delete_task")?.result.requiresConfirmation, true);
    assert.ok(await db.task.findUnique({ where: { id: weekly.id } }));
  } finally {
    globalThis.fetch = originalFetch;
    if (oldProvider == null) delete process.env.AI_PROVIDER; else process.env.AI_PROVIDER = oldProvider;
    if (oldKey == null) delete process.env.AI_API_KEY; else process.env.AI_API_KEY = oldKey;
  }
  process.env.AI_PROVIDER = "gemini";
  process.env.AI_API_KEY = "mock-provider-key";
  let geminiTurns = 0;
  globalThis.fetch = async (_url, options) => {
    if (++geminiTurns === 1) return Response.json({ candidates: [{ content: { parts: [
      { functionCall: { name: "get_fam_info", args: {} } },
    ] } }] });
    const body = JSON.parse(options.body);
    assert.equal(body.contents.at(-1).parts[0].functionResponse.name, "get_fam_info");
    return Response.json({ candidates: [{ content: { parts: [{ text: "No memberships" }] } }] });
  };
  try {
    const response = await runAssistantTurn(user.id, "Show my Fams", scene);
    assert.equal(response.reply, "No memberships");
    assert.deepEqual(response.toolResults.find(result => result.tool === "get_fam_info")?.result.memberships, []);
    globalThis.fetch = async () => new Response(null, { status: 503 });
    assert.equal((await runAssistantTurn(user.id, "Create a task", scene)).issue, "provider-503");
    globalThis.fetch = async () => { throw new TypeError("Network interrupted"); };
    assert.equal((await runAssistantTurn(user.id, "Create a task", scene)).issue, "provider-timeout");
  } finally {
    globalThis.fetch = originalFetch;
    if (oldProvider == null) delete process.env.AI_PROVIDER; else process.env.AI_PROVIDER = oldProvider;
    if (oldKey == null) delete process.env.AI_API_KEY; else process.env.AI_API_KEY = oldKey;
  }
  const oldModel = process.env.AI_MODEL;
  const oldSecret = process.env.NEXTAUTH_SECRET;
  try {
    process.env.AI_PROVIDER = "openrouter";
    process.env.AI_API_KEY = "mock-provider-key";
    process.env.AI_MODEL = "paid-model-override";
    globalThis.fetch = async (url, options) => {
      assert.equal(url, "https://openrouter.ai/api/v1/chat/completions");
      assert.equal(JSON.parse(options.body).model, "openrouter/free");
      return new Response(null, { status: 429 });
    };
    assert.match((await runAssistantTurn(user.id, "Show my tasks", scene)).reply, /free limit/);
    process.env.NEXTAUTH_SECRET = "disposable-connection-tests-only";
    const { sealOpenRouterKey, openRouterCredentials } = await jiti.import("../src/lib/assistant/openRouterConnection.ts");
    const ownKey = "sk-or-v1-" + randomUUID().replaceAll("-", "");
    const encryptedKey = sealOpenRouterKey(user.id, ownKey);
    assert.ok(!encryptedKey.includes(ownKey));
    assert.notEqual(sealOpenRouterKey(user.id, ownKey), encryptedKey);
    const connection = await db.assistantConnection.create({ data: {
      userId: user.id, model: "nvidia/nemotron-3.5-lightning:free", encryptedKey,
    } });
    assert.throws(() => openRouterCredentials("different-account", connection));
    assert.throws(() => openRouterCredentials(user.id, { ...connection, model: "paid-model-override" }));
    const credentials = openRouterCredentials(user.id, connection);
    let personalCalls = 0;
    globalThis.fetch = async (url, options) => {
      personalCalls++;
      assert.equal(url, "https://openrouter.ai/api/v1/chat/completions");
      assert.equal(JSON.parse(options.body).model, "nvidia/nemotron-3.5-lightning:free");
      assert.equal(options.headers.Authorization, "Bearer " + ownKey);
      return new Response(null, { status: 401 });
    };
    const rejectedConnection = await runAssistantTurn(user.id, "Show my tasks", scene, [], credentials);
    assert.match(rejectedConnection.reply, /Replace it/);
    assert.equal(personalCalls, 1);
    assert.ok(!JSON.stringify(rejectedConnection).includes(ownKey));
    const longPrompt = "show tasks " + "x".repeat(4985) + " end";
    const history = [
      { role: "user", content: "Show my tasks first" },
      { role: "assistant", content: "Here are your tasks" },
      { role: "user", content: longPrompt },
      { role: "assistant", content: "Most recent task list" },
    ];
    let capturedLongPromptRequest;
    globalThis.fetch = async (_url, options) => {
      capturedLongPromptRequest = JSON.parse(options.body);
      return Response.json({ choices: [{ message: { content: "Take a short break." } }] });
    };
    assert.equal((await runAssistantTurn(user.id, longPrompt, scene, history, credentials)).reply, "Take a short break.");
    assert.equal(capturedLongPromptRequest.model, credentials.model);
    assert.ok(capturedLongPromptRequest.tools.length > 0);
    assert.deepEqual(capturedLongPromptRequest.messages.slice(1, -1), history.slice(-9));
    assert.ok(capturedLongPromptRequest.messages.at(-1).content.endsWith(longPrompt));
    const paid = openRouterCredentials(user.id, { ...connection, model: "openai/gpt-4o-mini" });
    globalThis.fetch = async (_url, options) => {
      assert.equal(JSON.parse(options.body).model, "openai/gpt-4o-mini");
      return new Response(null, { status: 402 });
    };
    assert.match((await runAssistantTurn(user.id, "Give me a focus tip", scene, [], paid)).reply, /credits/);
    globalThis.fetch = async () => Response.json({ error: { code: 429, message: "Upstream limit" } });
    assert.equal((await runAssistantTurn(user.id, "Give me a focus tip", scene, [], credentials)).issue, "rate-limit");
    let attempts = 0;
    globalThis.fetch = async () => ++attempts === 1 ? Response.json({ choices: [{ finish_reason: "length", message: {
      tool_calls: [{ id: "truncated", function: { name: "delete_task", arguments: '{"taskId":' } }],
    } }] }) : Response.json({ choices: [{ message: { content: [{ type: "text", text: "Please confirm which task." }] } }] });
    const recovered = await runAssistantTurn(user.id, "Delete something", scene, [], credentials);
    assert.equal(recovered.reply, "Please confirm which task.");
    assert.equal(attempts, 2);
    assert.ok(!recovered.toolResults.some(result => result.tool === "delete_task"));
  } finally {
    globalThis.fetch = originalFetch;
    if (oldProvider == null) delete process.env.AI_PROVIDER; else process.env.AI_PROVIDER = oldProvider;
    if (oldKey == null) delete process.env.AI_API_KEY; else process.env.AI_API_KEY = oldKey;
    if (oldModel == null) delete process.env.AI_MODEL; else process.env.AI_MODEL = oldModel;
    if (oldSecret == null) delete process.env.NEXTAUTH_SECRET; else process.env.NEXTAUTH_SECRET = oldSecret;
  }
  const expired = await ask({ taskId: weekly.id });
  await db.assistantActionLog.update({ where: { id: expired.result.approvalId }, data: { createdAt: new Date(0) } });
  await assert.rejects(approveChanges(user.id, expired.result.approvalId));
  const scheduleTasks = await Promise.all([create("Plan A"), create("Plan B")]);
  const plannedStart = Date.now() + 3600000;
  const start = new Date(plannedStart).toISOString();
  const end = new Date(plannedStart + 1800000).toISOString();
  const sceneWithWindow = { ...scene, availability: { start, end: new Date(plannedStart + 10800000).toISOString() } };
  const previewSchedule = items => executeAssistantTool(user.id, "apply_schedule_plan", { items }, sceneWithWindow);
  const overlapping = await previewSchedule(scheduleTasks.map(t => ({ taskId: t.id, start, end })));
  assert.equal(overlapping.ok, false);
  const schedule = await previewSchedule(scheduleTasks.map((t, index) => ({ taskId: t.id,
    start: new Date(plannedStart + index * 3600000).toISOString(),
    end: new Date(plannedStart + index * 3600000 + 1800000).toISOString() })));
  const constraintName = "test_schedule_" + randomUUID().replaceAll("-", "");
  await pool.query(`ALTER TABLE "Task" ADD CONSTRAINT "${constraintName}" CHECK (id <> '${scheduleTasks[1].id}' OR "plannedStartTime" IS NULL)`);
  try {
    await assert.rejects(approveChanges(user.id, schedule.result.approvalId));
    const unchanged = await db.task.findUniqueOrThrow({ where: { id: scheduleTasks[0].id } });
    assert.equal(unchanged.plannedStartTime, null);
  } finally {
    await pool.query(`ALTER TABLE "Task" DROP CONSTRAINT "${constraintName}"`);
  }
  assert.equal((await approveChanges(user.id, schedule.result.approvalId)).appliedCount, 2);
  const conflictingCopy = await processTaskMutation(user.id, {
    clientMutationId: randomUUID(), operation: "CREATE_TASK", entityType: "TASK", entityId: "local_" + randomUUID(),
    payload: { title: "Conflicting paste", type: "DAILY", scheduledDate: start,
      plannedStartTime: start, plannedEndTime: end, pasteTimeZone: "UTC" },
  });
  assert.equal(conflictingCopy.status, "REJECTED");
  assert.match(conflictingCopy.error, /Time clash with “Plan A”/);
  assert.equal(await db.task.count({ where: { userId: user.id, title: "Conflicting paste" } }), 0);
  console.log("Verified assistant deletion approval, expiry, wrong user and single consumption");
  console.log("Verified receipt contention, replay, payload mismatch, ownership and rollback");
  console.log("Concurrent task, weekly instance, partial reward and undo checks passed");
} catch (error) {
  testFailure = error;
  throw error;
} finally {
  const cleanupErrors = [];
  for (const [label, cleanup] of [
    ["integration test user", () => db.user.delete({ where: { id: user.id } })],
    ["Prisma client", () => db.$disconnect()],
    ["PostgreSQL pool", () => pool.end()],
  ]) {
    try { await cleanup(); } catch (error) { cleanupErrors.push(new Error(`Failed to close ${label}`, { cause: error })); }
  }
  if (cleanupErrors.length) {
    if (testFailure) console.error(new AggregateError(cleanupErrors, "Test cleanup failed after assertion/error"));
    else throw new AggregateError(cleanupErrors, "Test cleanup failed");
  }
}
