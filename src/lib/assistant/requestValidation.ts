import { ASSISTANT_HISTORY_MAX_MESSAGES, ASSISTANT_MESSAGE_MAX_LENGTH } from "./chatLimits";

// Nine prior turns plus a 5k current message can contain up to 50k characters;
// reserve up to four UTF-8 bytes per character and a small JSON envelope.
export const ASSISTANT_REQUEST_MAX_BYTES = 220_000;

export interface ValidatedAssistantRequest {
  message: string;
  requestId: string;
  history: Array<{ role: "user" | "assistant"; content: string }>;
  scene?: unknown;
  attachment?: { name: string; text: string };
}

export type AssistantRequestValidation =
  | { valid: true; value: ValidatedAssistantRequest }
  | { valid: false; status: 400 | 413; error: string };

export function validateAssistantRequest(rawBody: string): AssistantRequestValidation {
  if (new TextEncoder().encode(rawBody).byteLength > ASSISTANT_REQUEST_MAX_BYTES) {
    return { valid: false, status: 413, error: "Assistant request is too large." };
  }

  let body: unknown;
  try { body = JSON.parse(rawBody); } catch {
    return { valid: false, status: 400, error: "Assistant request must be valid JSON." };
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { valid: false, status: 400, error: "Assistant request must be an object." };
  }
  const record = body as Record<string, unknown>;
  if (typeof record.message !== "string" || !record.message.trim()) {
    return { valid: false, status: 400, error: "Message is required." };
  }
  if (record.message.length > ASSISTANT_MESSAGE_MAX_LENGTH) {
    return { valid: false, status: 400, error: "Keep your message to 5,000 characters or fewer." };
  }
  let attachment: ValidatedAssistantRequest["attachment"];
  if (record.attachment !== undefined) {
    if (!record.attachment || typeof record.attachment !== "object" || Array.isArray(record.attachment)) {
      return { valid: false, status: 400, error: "Imported document data is invalid." };
    }
    const candidate = record.attachment as Record<string, unknown>;
    if (typeof candidate.name !== "string" || !candidate.name.trim() || candidate.name.length > 120 ||
        /[\\/\u0000-\u001f]/.test(candidate.name) || typeof candidate.text !== "string" ||
        !candidate.text.trim() || candidate.text.length > 40_000) {
      return { valid: false, status: 400, error: "Imported document is empty, invalid, or larger than the 40,000 character limit." };
    }
    attachment = { name: candidate.name.trim(), text: candidate.text.trim() };
  }
  if (typeof record.requestId !== "string" || !/^[a-zA-Z0-9_-]{8,100}$/.test(record.requestId)) {
    return { valid: false, status: 400, error: "Assistant request ID is invalid." };
  }
  const rawHistory = record.history;
  if (rawHistory !== undefined && !Array.isArray(rawHistory)) {
    return { valid: false, status: 400, error: "Chat history is invalid." };
  }
  const history = (Array.isArray(rawHistory) ? rawHistory : []).slice(-ASSISTANT_HISTORY_MAX_MESSAGES);
  if (history.some(turn => !turn || typeof turn !== "object" || Array.isArray(turn) ||
      !["user", "assistant"].includes(String((turn as Record<string, unknown>).role)) ||
      typeof (turn as Record<string, unknown>).content !== "string" ||
      ((turn as Record<string, unknown>).content as string).length > ASSISTANT_MESSAGE_MAX_LENGTH)) {
    return { valid: false, status: 400, error: "Chat history contains an invalid message." };
  }
  return { valid: true, value: { message: record.message, requestId: record.requestId,
    history: history as ValidatedAssistantRequest["history"], scene: record.scene, attachment } };
}
