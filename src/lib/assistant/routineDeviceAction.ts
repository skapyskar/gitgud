export type RoutineDeviceCapabilityId = "focus.start" | "audio.music.control" | "focus.break-reminder";
export type RoutineDeviceAction = {
  actionId: string;
  operationId: string;
  ordinal: number;
  capabilityId: RoutineDeviceCapabilityId;
  input: Record<string, unknown>;
};
export type RoutineDeviceReceipt = {
  actionId: string;
  ordinal: number;
  success: boolean;
  message: string;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseRoutineDeviceAction(value: unknown): RoutineDeviceAction | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const action = value as Record<string, unknown>;
  if (typeof action.actionId !== "string" || !UUID.test(action.actionId) ||
      typeof action.operationId !== "string" || !(/^[a-f0-9]{64}$/i.test(action.operationId) || /^routine_[a-zA-Z0-9_-]{8,100}$/.test(action.operationId)) ||
      !Number.isSafeInteger(action.ordinal) || Number(action.ordinal) < 1 ||
      (action.capabilityId !== "focus.start" && action.capabilityId !== "audio.music.control" && action.capabilityId !== "focus.break-reminder") ||
      !action.input || typeof action.input !== "object" || Array.isArray(action.input)) return null;
  const input = action.input as Record<string, unknown>;
  if (action.capabilityId === "focus.start") {
    if (![15, 25, 45].includes(Number(input.minutes)) ||
        (input.taskSelection !== "none" && input.taskSelection !== "highest_priority") ||
        (input.taskSelection === "highest_priority" && (typeof input.taskId !== "string" || !input.taskId || typeof input.taskTitle !== "string" || !input.taskTitle)) ||
        (input.taskId !== undefined && (typeof input.taskId !== "string" || !input.taskId || typeof input.taskTitle !== "string" || !input.taskTitle))) return null;
  } else if (action.capabilityId === "audio.music.control") {
    if (input.action !== "play" && input.action !== "pause") return null;
  } else if (Object.keys(input).length !== 0) return null;
  return { actionId: action.actionId, operationId: action.operationId, ordinal: Number(action.ordinal),
    capabilityId: action.capabilityId, input };
}

export function validRoutineDeviceReceipt(value: unknown): value is RoutineDeviceReceipt {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const receipt = value as Record<string, unknown>;
  return typeof receipt.actionId === "string" && UUID.test(receipt.actionId) &&
    Number.isSafeInteger(receipt.ordinal) && Number(receipt.ordinal) >= 1 && typeof receipt.success === "boolean" &&
    typeof receipt.message === "string" && receipt.message.trim().length > 0 && receipt.message.length <= 300;
}
