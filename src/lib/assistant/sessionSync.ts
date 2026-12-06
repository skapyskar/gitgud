export interface SyncedAssistantMessage {
  role: "user" | "assistant";
  text: string;
  requestId?: string;
  issue?: string;
  workflowId?: string;
  workflowStatus?: string;
  outcomeUnknown?: boolean;
}

export interface SyncedAssistantSession {
  id: string;
  starred: boolean;
  updatedAt: string;
  messages: SyncedAssistantMessage[];
}

export const ASSISTANT_SESSION_MAX_COUNT = 100;
export const ASSISTANT_SESSION_MAX_MESSAGES = 200;
export const ASSISTANT_SESSION_MAX_BYTES = 900_000;

export function normalizeAssistantSessions(value: unknown): { sessions: SyncedAssistantSession[]; error?: string } {
  if (!Array.isArray(value) || value.length > ASSISTANT_SESSION_MAX_COUNT) {
    return { sessions: [], error: `Send up to ${ASSISTANT_SESSION_MAX_COUNT} saved sessions at a time.` };
  }
  const sessions: SyncedAssistantSession[] = [];
  const ids = new Set<string>();
  for (const entry of value) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return { sessions: [], error: "A saved session is malformed." };
    const row = entry as Record<string, unknown>;
    if (typeof row.id !== "string" || !/^[A-Za-z0-9_-]{8,80}$/.test(row.id) || ids.has(row.id) ||
      typeof row.starred !== "boolean" || typeof row.updatedAt !== "string" || !Number.isFinite(Date.parse(row.updatedAt)) ||
      !Array.isArray(row.messages) || row.messages.length > ASSISTANT_SESSION_MAX_MESSAGES) {
      return { sessions: [], error: "A saved session is malformed or exceeds its limits." };
    }
    ids.add(row.id);
    const messages: SyncedAssistantMessage[] = [];
    for (const candidate of row.messages) {
      if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return { sessions: [], error: "A chat message is malformed." };
      const message = candidate as Record<string, unknown>;
      if ((message.role !== "user" && message.role !== "assistant") || typeof message.text !== "string" || message.text.length > 5000) {
        return { sessions: [], error: "A chat message exceeds its limits." };
      }
      if (/(?:sk-or-v1-|sk-)[A-Za-z0-9_-]{12,}\b|\b(?:password|api[- ]?key|secret|access token)\s*[:=]\s*\S+/i.test(message.text)) {
        return { sessions: [], error: "A chat appears to contain a credential. Remove it before syncing this conversation." };
      }
      messages.push({
        role: message.role,
        text: message.text,
        ...(typeof message.requestId === "string" && message.requestId.length <= 100 ? { requestId: message.requestId } : {}),
        ...(typeof message.issue === "string" && message.issue.length <= 100 ? { issue: message.issue } : {}),
        ...(typeof message.workflowId === "string" && message.workflowId.length <= 100 ? { workflowId: message.workflowId } : {}),
        ...(typeof message.workflowStatus === "string" && message.workflowStatus.length <= 50 ? { workflowStatus: message.workflowStatus } : {}),
        ...(typeof message.outcomeUnknown === "boolean" ? { outcomeUnknown: message.outcomeUnknown } : {}),
      });
    }
    sessions.push({ id: row.id, starred: row.starred, updatedAt: new Date(row.updatedAt).toISOString(), messages });
  }
  if (new TextEncoder().encode(JSON.stringify(sessions)).byteLength > ASSISTANT_SESSION_MAX_BYTES) {
    return { sessions: [], error: "The saved chats are too large to sync in one request." };
  }
  return { sessions };
}

/** Resolve edits by newest timestamp and retain all starred plus two recent working sessions. */
export function mergeAssistantSessions(...lists: SyncedAssistantSession[][]): SyncedAssistantSession[] {
  const merged = new Map<string, SyncedAssistantSession>();
  for (const list of lists) for (const session of list) {
    const previous = merged.get(session.id);
    if (!previous || Date.parse(session.updatedAt) >= Date.parse(previous.updatedAt)) merged.set(session.id, session);
  }
  const all = [...merged.values()].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  return [...all.filter(session => session.starred), ...all.filter(session => !session.starred).slice(0, 2)]
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}
