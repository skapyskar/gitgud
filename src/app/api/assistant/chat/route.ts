import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api";
import { runAssistantTurn, type ConversationTurn } from "@/lib/assistant/provider";
import type { SceneContext } from "@/lib/assistant/tools";
import { checkRateLimit } from "@/lib/rate-limit";
import { prisma } from "@/lib/db";
import { openRouterCredentials } from "@/lib/assistant/openRouterConnection";
import { ASSISTANT_REQUEST_MAX_BYTES, validateAssistantRequest } from "@/lib/assistant/requestValidation";
import { memoryForOnlineContext } from "@/lib/assistant/memoryPolicy";
import { unsupportedSensitiveRequestReply } from "@/lib/assistant/securityPolicy";
import { assistantContextDomains } from "@/lib/assistant/contextPolicy";
import { beginAssistantWorkflow, classifyAssistantWorkflowOutcome, transitionAssistantWorkflow } from "@/lib/assistant/workflow";
import { validateWeeklyAvailabilityProfile } from "@/lib/assistant/weeklyAvailability";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const auth = await requireUser().catch(() => null);
  if (!auth) return NextResponse.json({ error: "GitGud could not check your session. Try again.", issue: "session-unavailable" }, { status: 503 });
  if (auth.error) return auth.error;
  if (req.headers.get("X-GitGud-Account") !== auth.user.id) {
    return NextResponse.json({ error: "Session account changed. Sign in again to continue." }, { status: 403 });
  }

  const rl = checkRateLimit(`assistant:${auth.user.id}`, 30, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Please wait before sending more assistant requests." },
      { status: 429 }
    );
  }

  const contentLength = Number(req.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > ASSISTANT_REQUEST_MAX_BYTES) {
    return NextResponse.json({ error: "Assistant request is too large." }, { status: 413 });
  }
  const rawBody = await req.text().catch(() => "");
  const parsed = validateAssistantRequest(rawBody);
  if (!parsed.valid) return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  const sensitiveAction = unsupportedSensitiveRequestReply({ message: parsed.value.message,
    history: parsed.value.history.map(turn => turn.content), attachmentText: parsed.value.attachment?.text });
  if (sensitiveAction) return NextResponse.json({ error: sensitiveAction, issue: "sensitive-action-blocked" }, { status: 400 });
  let savedAvailabilityProfile: ReturnType<typeof validateWeeklyAvailabilityProfile> = null;
  try {
    const preferences = await prisma.assistantSettings.findUnique({ where: { userId: auth.user.id }, select: { onlineEnabled: true, memoryEnabled: true, availabilityProfile: true } });
    if (!preferences?.onlineEnabled) {
      return NextResponse.json({ error: "Online AI is off. Turn it on in Assistant settings before sending this request.", issue: "online-disabled" }, { status: 403 });
    }
    if (preferences.availabilityProfile != null) {
      const availabilityProfile = validateWeeklyAvailabilityProfile(preferences.availabilityProfile);
      if (!availabilityProfile) return NextResponse.json({ error: "Your saved weekly availability is invalid. Fix it in Assistant settings before planning.", issue: "availability-invalid" }, { status: 409 });
      savedAvailabilityProfile = availabilityProfile;
    }
  } catch {
    return NextResponse.json({ error: "Could not verify your online AI setting. No request was sent.", issue: "settings-unavailable" }, { status: 503 });
  }

  let savedPreferences: Array<{ id: string; content: string; scope: string }> = [];
  try {
    const settings = await prisma.assistantSettings.findUnique({ where: { userId: auth.user.id }, select: { memoryEnabled: true } });
    const domains = assistantContextDomains([
      ...parsed.value.history.filter(turn => turn.role === "user").map(turn => turn.content), parsed.value.message,
    ]);
    if (settings?.memoryEnabled) {
      const memories = await prisma.assistantMemory.findMany({
        where: { userId: auth.user.id, kind: "preference", OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
        select: { id: true, content: true, scope: true }, orderBy: { updatedAt: "desc" }, take: 30,
      });
      savedPreferences = memoryForOnlineContext(memories, domains, true);
    }
  } catch {
    return NextResponse.json({ error: "Could not verify saved preference settings. No assistant request was sent.", issue: "memory-unavailable" }, { status: 503 });
  }

  const inputScene = parsed.value.scene as SceneContext | undefined;
  const start = Date.parse(inputScene?.availability?.start ?? "");
  const end = Date.parse(inputScene?.availability?.end ?? "");
  let timeZone = savedAvailabilityProfile?.timeZone ?? (typeof inputScene?.timeZone === "string" ? inputScene.timeZone.slice(0, 100) : "UTC");
  try { new Intl.DateTimeFormat("en", { timeZone }).format(); } catch { timeZone = "UTC"; }
  const availabilityWindows = Array.isArray(inputScene?.availabilityWindows)
    ? inputScene.availabilityWindows.slice(0, 14).flatMap(window => {
      if (!window || typeof window.start !== "string" || typeof window.end !== "string") return [];
      const windowStart = Date.parse(window.start);
      const windowEnd = Date.parse(window.end);
      if (!Number.isFinite(windowStart) || !Number.isFinite(windowEnd) || windowEnd <= windowStart || windowEnd - windowStart > 86_400_000) return [];
      return [{ start: new Date(windowStart).toISOString(), end: new Date(windowEnd).toISOString() }];
    }).sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
    : [];
  for (let index = 1; index < availabilityWindows.length; index++) {
    if (Date.parse(availabilityWindows[index].start) < Date.parse(availabilityWindows[index - 1].end)) {
      availabilityWindows.splice(index, 1);
      index--;
    }
  }
  const scene: SceneContext = {
    screen: typeof inputScene?.screen === "string" ? inputScene.screen.slice(0, 40) : "overview",
    selectedTaskId: typeof inputScene?.selectedTaskId === "string" ? inputScene.selectedTaskId.slice(0, 100) : null,
    activeDate: typeof inputScene?.activeDate === "string" ? inputScene.activeDate.slice(0, 40) : null,
    pendingSyncCount: Number.isSafeInteger(inputScene?.pendingSyncCount) ? inputScene?.pendingSyncCount : undefined,
    timeZone,
    availability: availabilityWindows[0] ?? (start < end && end - start <= 86_400_000
      ? { start: new Date(start).toISOString(), end: new Date(end).toISOString() } : undefined),
    availabilityWindows: availabilityWindows.length ? availabilityWindows : undefined,
    availabilityProfile: savedAvailabilityProfile ?? undefined,
  };
  let personal: ReturnType<typeof openRouterCredentials> | undefined;
  try {
    const connection = await prisma.assistantConnection.findUnique({ where: { userId: auth.user.id } });
    if (connection) personal = openRouterCredentials(auth.user.id, connection);
  } catch (error) {
    // Deployments still applying the additive migration can serve the existing shared provider.
    if (!(error && typeof error === "object" && "code" in error && error.code === "P2021")) {
      return NextResponse.json({ error: "Could not load your OpenRouter connection. Reconnect it in Assistant settings." }, { status: 503 });
    }
  }
  let workflowId: string | undefined;
  try {
    const begun = await beginAssistantWorkflow({ userId: auth.user.id, requestId: parsed.value.requestId,
      message: parsed.value.attachment ? `${parsed.value.message}\n${parsed.value.attachment.text}` : parsed.value.message,
      history: parsed.value.history, scene });
    if (!begun.created) {
      return NextResponse.json({ error: begun.conflict ? "This request ID was already used for different assistant input." :
        "This assistant request already exists. Check its saved workflow status before retrying.",
        issue: begun.conflict ? "request-id-reused" : "workflow-exists", workflowId: begun.workflow.id, status: begun.workflow.status }, { status: 409 });
    }
    workflowId = begun.workflow.id;
    await transitionAssistantWorkflow(auth.user.id, workflowId, "EXECUTING", "provider_turn_started");
    const response = await runAssistantTurn(
      auth.user.id, parsed.value.message, scene, parsed.value.history as ConversationTurn[], personal, req.signal,
      parsed.value.requestId, savedPreferences, workflowId,
      parsed.value.attachment,
    );
    const outcome = classifyAssistantWorkflowOutcome(response);
    await transitionAssistantWorkflow(auth.user.id, workflowId, outcome.state, "provider_turn_finished", outcome.summary);
    const workflow = await prisma.assistantWorkflow.findFirst({ where: { id: workflowId, userId: auth.user.id }, select: { status: true } });
    const toolResults = response.toolResults.filter(result => result.tool !== "get_scene");
    return NextResponse.json({ success: true, ...response, workflowId, workflowStatus: workflow?.status ?? outcome.state, toolResults });
  } catch (error) {
    if (workflowId) await transitionAssistantWorkflow(auth.user.id, workflowId, "OUTCOME_UNKNOWN", "provider_turn_exception").catch(() => false);
    console.error("Assistant turn failed", error instanceof Error ? error.name : "Unknown error");
    return NextResponse.json({ error: "GitGud could not finish the assistant request. Try again.",
      issue: "server-error" }, { status: 503 });
  }
}
