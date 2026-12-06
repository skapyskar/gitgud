import { createHash } from "node:crypto";

export const CONFIRMED_ASSISTANT_ACTION_TOOLS = ["create_task", "complete_task", "approved", "approved_timetable"] as const;

export function assistantOperationId(requestId: string | undefined, provider: string, step: number, callIndex: number) {
  if (!requestId) return undefined;
  return createHash("sha256").update(`${requestId}:${provider}:${step}:${callIndex}`).digest("hex");
}

function canonical(value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map(key =>
    [key, canonical((value as Record<string, unknown>)[key])]));
}

export function assistantOperationFingerprint(toolName: string, args: Record<string, unknown>) {
  return createHash("sha256").update(JSON.stringify([toolName, canonical(args)])).digest("hex");
}
