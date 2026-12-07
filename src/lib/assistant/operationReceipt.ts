import { createHash } from "node:crypto";

export const CONFIRMED_ASSISTANT_ACTION_TOOLS = ["create_task", "complete_task", "approved", "approved_timetable"] as const;

const RECEIPT_FIELDS = ["title", "description", "type", "tier", "category", "scheduledDate", "deadline",
  "allocatedDuration", "repeatDays", "isCompleted"] as const;

export function approvedChangeReceipt(args: unknown) {
  if (!args || typeof args !== "object" || Array.isArray(args)) return [];
  const changes = (args as Record<string, unknown>).changes;
  if (!Array.isArray(changes)) return [];
  return changes.flatMap(value => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return [];
    const change = value as Record<string, unknown>;
    const input = change.input && typeof change.input === "object" && !Array.isArray(change.input)
      ? change.input as Record<string, unknown> : {};
    const fields = RECEIPT_FIELDS.flatMap(field => Object.hasOwn(input, field) ? [{ field, value: input[field] }] : []);
    return [{ title: typeof change.title === "string" ? change.title.slice(0, 200) : null,
      kind: typeof change.kind === "string" ? change.kind : null, fields }];
  });
}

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
