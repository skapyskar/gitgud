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
    let receipt: RoutineDeviceReceipt;
    const saved = localStorage.getItem(key);
    if (saved) {
      let parsed: unknown;
      try { parsed = JSON.parse(saved); } catch { parsed = null; }
      receipt = validRoutineDeviceReceipt(parsed) ? parsed : { actionId: action.actionId, ordinal: action.ordinal, success: false, message: "Action outcome is uncertain after interruption." };
    } else {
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
          // Only acknowledge replies that positively confirm the requested state.
          // A player can respond successfully to the command yet remain playing.
          success = action.input.action === "play"
            ? /^(?:Playing .+\.|Music is (?:already )?playing\.)$/i.test(message)
            : /^(?:Paused the music\.|Music is already paused\.)$/i.test(message);
        }
      } catch { message = "The device action outcome could not be confirmed."; }
      receipt = { actionId: action.actionId, ordinal: action.ordinal, success, message: message.slice(0, 300) };
      localStorage.setItem(key, JSON.stringify(receipt));
    }
    payload = { ...body, deviceReceipt: receipt, claimToken };
    delete payload.resumeRunId;
    delete payload.resumeConfirmed;
  }
  throw new Error("Routine has too many pending device actions. Check its history.");
}
