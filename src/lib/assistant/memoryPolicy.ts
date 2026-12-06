export const ASSISTANT_MEMORY_MAX_ITEMS = 30;
export const ASSISTANT_MEMORY_MAX_LENGTH = 500;

// Preferences should never be used as a place to keep credentials or financial identifiers.
const SENSITIVE_VALUE_PATTERNS = [
  /\b(?:password|passcode|api\s?key|secret|access\s?token|refresh\s?token)\s*(?:is|:|=)?\s*\S+/i,
  /\bsk-[A-Za-z0-9_-]{12,}\b/,
  /\bsk-or-[A-Za-z0-9_-]{12,}\b/i,
  /\b\d{13,19}\b/,
];

export function validateAssistantMemory(value: unknown): { valid: true; content: string } | { valid: false; error: string } {
  if (typeof value !== "string") return { valid: false, error: "Enter a preference to remember." };
  const content = value.trim().replace(/\s+/g, " ");
  if (!content) return { valid: false, error: "Enter a preference to remember." };
  if (content.length > ASSISTANT_MEMORY_MAX_LENGTH) return { valid: false, error: `Preferences must be ${ASSISTANT_MEMORY_MAX_LENGTH} characters or fewer.` };
  if (SENSITIVE_VALUE_PATTERNS.some(pattern => pattern.test(content))) {
    return { valid: false, error: "Skar memory is for preferences, not passwords, API keys, tokens, or payment numbers." };
  }
  return { valid: true, content };
}

export function explicitPreferenceFromUtterance(value: string): string | null {
  const match = value.trim().match(/^(?:skar[, ]+)?remember(?: that)? (?:i prefer|i like|i want)\s+(.{1,500})[.!?]?$/i);
  if (!match) return null;
  const validated = validateAssistantMemory(match[1]);
  return validated.valid ? `I ${/\bi like\b/i.test(value) ? "like" : /\bi want\b/i.test(value) ? "want" : "prefer"} ${validated.content}` : null;
}

export function memoryForOnlineContext<T extends { content: string; scope: string }>(items: T[], domains: string[], enabled: boolean): T[] {
  if (!enabled) return [];
  const hasRelevantContext = domains.some(domain => ["tasks", "schedule", "productivity"].includes(domain));
  return items.filter(item => item.scope === "communication" || (hasRelevantContext && (item.scope === "general" ||
    (item.scope === "schedule" && domains.includes("schedule")) ||
    (item.scope === "focus" && domains.includes("tasks")))))
    .slice(0, 10);
}
