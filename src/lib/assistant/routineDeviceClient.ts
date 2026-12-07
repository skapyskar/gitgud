import { dispatchAudioCommand } from "./audioCommands";
import { parseRoutineDeviceAction, validRoutineDeviceReceipt, type RoutineDeviceReceipt } from "./routineDeviceAction";

/** Resume a confirmed run without replaying an action whose outcome is uncertain. */
export async function runRoutineWithDeviceActions(userId: string, routineId: string, body: Record<string, unknown>) {
  // Serialize same-account runs across tabs before inspecting the local receipt.
  // The server claim separately excludes other installations.
  if (typeof navigator !== "undefined" && navigator.locks) {
    return navigator.locks.request(`skar:routine:${userId}:${String(body.requestId)}`, () => runClaimedRoutine(userId, routineId, body));
  }
  return runClaimedRoutine(userId, routineId, body);
}

/** Execute a server-claimed one-off device action through the same app adapters and local receipt cache. */
export async function runAssistantWorkflowWithDeviceActions(userId: string, requestId: string, initialAction: unknown) {
  if (typeof navigator === "undefined" || !navigator.locks) {
    throw new Error("This browser cannot safely coordinate device actions. Continue this workflow on a supported device.");
  }
  return navigator.locks.request(`skar:workflow-device:${userId}:${requestId}`, async () => {
    let actionValue = initialAction;
    for (let count = 0; count < 8; count++) {
      const action = parseRoutineDeviceAction(actionValue);
      if (!action) throw new Error("The pending device action is invalid. Check workflow history.");
      const claimKey = `skar:device-claim:${userId}:${action.actionId}`;
      let claimToken = localStorage.getItem(claimKey);
      if (!claimToken) { claimToken = crypto.randomUUID(); localStorage.setItem(claimKey, claimToken); }
      const claimResponse = await fetch("/api/assistant/workflow/device", {
        method: "POST", headers: { "Content-Type": "application/json", "X-GitGud-Account": userId },
        body: JSON.stringify({ requestId, claimAction: { actionId: action.actionId, token: claimToken } }),
      });
      const claimResult = await claimResponse.json().catch(() => null);
      if (!claimResponse.ok || claimResult?.status !== "CLAIMED") throw new Error(claimResult?.error ?? "Could not claim the device action.");
      const receipt = await executeDeviceAction(userId, action);
      const response = await fetch("/api/assistant/workflow/device", {
        method: "POST", headers: { "Content-Type": "application/json", "X-GitGud-Account": userId },
        body: JSON.stringify({ requestId, deviceReceipt: receipt, claimToken }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || typeof data?.status !== "string") throw new Error(data?.error ?? "Workflow continuation could not be confirmed.");
      if (data.status !== "WAITING_DEVICE") return data;
      actionValue = data.pendingAction;
    }
    throw new Error("The workflow has too many device steps. Check its saved status.");
  });
}

async function runClaimedRoutine(userId: string, routineId: string, body: Record<string, unknown>) {
  let payload = body;
  for (let i = 0; i < 10; i++) {
    const response = await fetch(`/api/assistant/routines/${encodeURIComponent(routineId)}/run`, {
      method: "POST", headers: { "Content-Type": "application/json", "X-GitGud-Account": userId }, body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data || typeof data.status !== "string") throw new Error(data?.error ?? "Routine status could not be confirmed.");
    if (data.status !== "WAITING_DEVICE") return data;
    if (typeof navigator === "undefined" || !navigator.locks) {
      throw new Error("This browser cannot safely coordinate routine device actions. Continue this run on a supported device.");
    }
    const action = parseRoutineDeviceAction(data.pendingAction);
    if (!action) throw new Error("The pending device action is invalid. Check the routine history.");
    const key = `skar:routine-device:${userId}:${action.actionId}`;
    const claimKey = `${key}:claim`;
    let claimToken = localStorage.getItem(claimKey);
    if (!claimToken) { claimToken = crypto.randomUUID(); localStorage.setItem(claimKey, claimToken); }
    const claimResponse = await fetch(`/api/assistant/routines/${encodeURIComponent(routineId)}/run`, {
      method: "POST", headers: { "Content-Type": "application/json", "X-GitGud-Account": userId },
      body: JSON.stringify({ ...body, claimAction: { actionId: action.actionId, token: claimToken } }),
    });
    const claimResult = await claimResponse.json().catch(() => null);
    if (!claimResponse.ok || claimResult?.status !== "CLAIMED") throw new Error(claimResult?.error ?? "Could not claim the device action.");
    const receipt = await executeDeviceAction(userId, action);
    payload = { ...body, deviceReceipt: receipt, claimToken };
    delete payload.resumeRunId;
    delete payload.resumeConfirmed;
  }
  throw new Error("Routine has too many pending device actions. Check its history.");
}

async function executeDeviceAction(userId: string, action: NonNullable<ReturnType<typeof parseRoutineDeviceAction>>): Promise<RoutineDeviceReceipt> {
  const key = `skar:routine-device:${userId}:${action.actionId}`;
  const saved = localStorage.getItem(key);
  if (saved) {
    let parsed: unknown;
    try { parsed = JSON.parse(saved); } catch { parsed = null; }
    return validRoutineDeviceReceipt(parsed) ? parsed
      : { actionId: action.actionId, ordinal: action.ordinal, success: false, message: "Action outcome is uncertain after interruption." };
  }
  localStorage.setItem(key, "started");
  let success = false;
  let message = "The device action could not be confirmed.";
  try {
    if (action.capabilityId === "focus.start") {
      const event = new CustomEvent("gitgud:start-focus", { detail: {
        ...action.input,
        ...(action.input.taskSelection === "none" && typeof action.input.taskId !== "string" ? { taskId: null, taskTitle: null } : {}),
        handled: false,
      } });
      window.dispatchEvent(event);
      success = event.detail.handled === true;
      message = success ? "Focus session started." : "Focus could not be started; check the current session.";
    } else if (action.capabilityId === "focus.break-reminder") {
      const detail: { handled: boolean; execute?: () => Promise<{ ok: boolean; message: string }> } = { handled: false };
      window.dispatchEvent(new CustomEvent("gitgud:schedule-focus-break-cue", { detail }));
      const result = detail.handled && detail.execute ? await detail.execute() : { ok: false, message: "An active Focus session is not available on this device." };
      success = result.ok;
      message = result.message;
    } else {
      message = await dispatchAudioCommand({ kind: "music", action: action.input.action as "play" | "pause" });
      success = action.input.action === "play"
        ? /^(?:Playing .+\.|Music is (?:already )?playing\.)$/i.test(message)
        : /^(?:Paused the music\.|Music is already paused\.)$/i.test(message);
    }
  } catch { message = "The device action outcome could not be confirmed."; }
  const receipt = { actionId: action.actionId, ordinal: action.ordinal, success, message: message.slice(0, 300) };
  localStorage.setItem(key, JSON.stringify(receipt));
  return receipt;
}
