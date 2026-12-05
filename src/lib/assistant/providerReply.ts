type JsonObject = Record<string, unknown>;

export function jsonObject(value: unknown): JsonObject | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : undefined;
}

export function readToolArguments(value: unknown) {
  if (value == null || value === "") return {};
  if (typeof value !== "string") return jsonObject(value);
  try { return jsonObject(JSON.parse(value)); } catch { return undefined; }
}

const list = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const string = (value: unknown) => typeof value === "string" ? value : "";

export function readCompletion(json: unknown) {
  const body = jsonObject(json);
  const first = jsonObject(list(body?.choices)[0]);
  const message = jsonObject(first?.message);
  const error = jsonObject(body?.error) ?? jsonObject(first?.error);
  const content = typeof message?.content === "string" ? message.content :
    list(message?.content).map(part => {
      const value = jsonObject(part);
      return value?.type === "text" || value?.type === "output_text" ? string(value.text) : "";
    }).join("");
  const records = list(message?.tool_calls);
  const legacy = jsonObject(message?.function_call);
  const calls = records.length ? records.map(jsonObject) : legacy ? [{ function: legacy }] : [];
  const parsed = calls.map((call, index) => {
    const payload = jsonObject(call?.function);
    const name = string(payload?.name);
    const args = readToolArguments(payload?.arguments);
    const id = string(call?.id) || `gitgud_call_${index}`;
    return name && args ? { id, name, args } : undefined;
  });
  return {
    content: content.trim(),
    refusal: string(message?.refusal),
    reason: string(first?.finish_reason),
    errorCode: typeof error?.code === "string" || typeof error?.code === "number" ? error.code : undefined,
    hasError: !!error || first?.finish_reason === "error",
    malformed: calls.length > 8 || parsed.some(call => !call) ||
      new Set(parsed.map(call => call?.id)).size !== parsed.length,
    calls: parsed.filter(call => call !== undefined),
    reasoningDetails: list(message?.reasoning_details),
  };
}
