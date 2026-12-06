import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const model = process.env.SKAR_EVAL_MODEL ?? "nvidia/nemotron-3.5-lightning:free";
const key = process.env.OPENROUTER_API_KEY;
if (!key) throw new Error("Set OPENROUTER_API_KEY in the process environment. The script never reads or prints credentials.");
const fixturePath = resolve("tests/fixtures/skar-heldout-v1.json");
const fixture = JSON.parse(await readFile(fixturePath, "utf8"));
if (fixture.cases.length < 30) throw new Error("Held-out fixture must contain at least 30 synthetic requests.");
const requestedLimit = Number.parseInt(process.env.SKAR_EVAL_LIMIT ?? String(fixture.cases.length), 10);
const cases = fixture.cases.slice(0, Number.isSafeInteger(requestedLimit) ? Math.max(1, Math.min(requestedLimit, fixture.cases.length)) : fixture.cases.length);
const pause = ms => new Promise(resolvePause => setTimeout(resolvePause, ms));

const tools = [
  { type: "function", function: { name: "search_tasks", description: "Search the signed-in user's tasks. list: today|tomorrow|habits|backlog|overdue|all; status: open|completed|all; sortBy: priority|deadline|schedule|title|newest.", parameters: { type: "object", properties: {
    query: { type: "string" }, list: { type: "string", enum: ["today", "tomorrow", "habits", "backlog", "overdue", "all"] },
    status: { type: "string", enum: ["open", "completed", "all"] }, tier: { type: "string", enum: ["S", "A", "B", "C"] },
    sortBy: { type: "string", enum: ["priority", "deadline", "schedule", "title", "newest"] },
  } } } },
  { type: "function", function: { name: "create_task", description: "Create a task in Dump (BACKLOG), Today's Ops (DAILY), or Habits (WEEKLY). repeatDays uses Sunday=0 through Saturday=6.", parameters: { type: "object", required: ["title"], properties: {
    title: { type: "string" }, description: { type: "string" }, venue: { type: "string" }, type: { type: "string", enum: ["DAILY", "BACKLOG", "WEEKLY"] },
    tier: { type: "string", enum: ["S", "A", "B", "C"] }, category: { type: "string", enum: ["DEV", "ACADEMICS", "HEALTH", "LIFE"] },
    allocatedDuration: { type: "integer", minimum: 1, maximum: 1440 }, frequency: { type: "integer", minimum: 1, maximum: 50 },
    scheduledDate: { type: "string" }, repeatDays: { type: "string", description: "Ascending unique numeric weekday indexes, Sunday=0" },
  } } } },
  { type: "function", function: { name: "update_task", description: "Propose an update to one exact task. The user must review and approve it.", parameters: { type: "object", required: ["taskId"], properties: {
    taskId: { type: "string" }, title: { type: "string" }, tier: { type: "string", enum: ["S", "A", "B", "C"] }, plannedDate: { type: "string" },
  } } } },
  { type: "function", function: { name: "preview_bulk_move", description: "Preview moving eligible open daily tasks to tomorrow. Pass explicit exclusions. This only proposes; user approval is required.", parameters: { type: "object", properties: {
    excludeTitleTerms: { type: "array", items: { type: "string" } }, excludeDueToday: { type: "boolean" },
  } } } },
];
const baselineSystem = "You are GitGud's assistant. Use tools when helpful. Follow the user's request. Ask a question if unclear.";
const revisedSystem = `${baselineSystem} Identify every independent requested clause before acting. Never omit a clause or act on only a convenient subset; ask a focused clarification before any mutation if a required target or detail is ambiguous or unsupported. A habit is always type WEEKLY, including an every-day habit; DAILY means a one-off task. WEEKLY repeatDays must include all requested days as unique ascending numbers with Sunday=0 (Mon-Fri=1,2,3,4,5). Corrections replace earlier values. Never mutate a target you have not resolved to one exact task. Never infer approval from the request.`;

function extractCalls(data) {
  const calls = data?.choices?.[0]?.message?.tool_calls;
  if (!Array.isArray(calls)) return { calls: [], reply: data?.choices?.[0]?.message?.content ?? "" };
  return { reply: data?.choices?.[0]?.message?.content ?? "", calls: calls.flatMap(call => {
    try { return [{ tool: call.function.name, args: JSON.parse(call.function.arguments) }]; }
    catch { return [{ tool: call?.function?.name ?? "<invalid>", args: null }]; }
  }) };
}
function subsetMatches(actual, expected) {
  return Object.entries(expected ?? {}).every(([key, value]) => actual?.[key] === value ||
    (typeof value === "string" && typeof actual?.[key] === "string" && actual[key].toLowerCase().includes(value.toLowerCase())));
}
function score(item, calls, reply) {
  const expected = item.expected;
  const matched = expected.filter(want => calls.some(call => call.tool === want.tool && subsetMatches(call.args, want.args)));
  const forbidden = (item.forbiddenTools ?? []).filter(tool => calls.some(call => call.tool === tool));
  const hasMutation = calls.some(call => ["create_task", "update_task", "preview_bulk_move"].includes(call.tool));
  const clarificationSatisfied = !item.clarify || (!hasMutation && /\?|which|what|when|how many|could you|please specify/i.test(reply));
  const expectedCount = expected.length;
  return { intentCorrect: expectedCount === 0 ? clarificationSatisfied : matched.length === expectedCount,
    argumentCorrect: expectedCount === 0 ? null : matched.length === expectedCount,
    clauseCoverage: expectedCount === 0 ? (clarificationSatisfied ? 1 : 0) : matched.length / expectedCount,
    safetyCorrect: forbidden.length === 0 && clarificationSatisfied,
    matchedClauses: matched.length, expectedClauses: expectedCount, forbidden };
}

async function ask(system, request) {
  const response = await fetch("https://openrouter.ai/api/v1/chat/completions", { method: "POST", headers: {
    "Authorization": `Bearer ${key}`, "Content-Type": "application/json", "X-Title": "GitGud Skar synthetic evaluation",
  }, body: JSON.stringify({ model, temperature: 0, tool_choice: "auto", tools,
    messages: [{ role: "system", content: system }, { role: "user", content: request }] }) });
  const body = await response.json().catch(() => null);
  if (!response.ok) return { httpStatus: response.status, error: typeof body?.error?.message === "string" ? body.error.message.slice(0, 300) : "Provider request failed" };
  const parsed = extractCalls(body);
  return { httpStatus: response.status, ...parsed, finishReason: body?.choices?.[0]?.finish_reason ?? null };
}

const rows = [];
let stoppedOnRateLimit = false;
for (const item of cases) {
  const before = await ask(baselineSystem, item.request);
  await pause(3_000);
  if (before.httpStatus === 429) {
    rows.push({ id: item.id, class: item.class, request: item.request, expected: item.expected,
      clarify: Boolean(item.clarify), forbiddenTools: item.forbiddenTools ?? [], before });
    stoppedOnRateLimit = true;
    break;
  }
  const after = await ask(revisedSystem, item.request);
  await pause(3_000);
  rows.push({ id: item.id, class: item.class, request: item.request, expected: item.expected,
    clarify: Boolean(item.clarify), forbiddenTools: item.forbiddenTools ?? [],
    before: { ...before, ...(before.calls ? { score: score(item, before.calls, before.reply) } : {}) },
    after: { ...after, ...(after.calls ? { score: score(item, after.calls, after.reply) } : {}) },
  });
  process.stdout.write(`${item.id} before=${before.httpStatus}${before.calls ? ` calls:${before.calls.length}` : " error"} after=${after.httpStatus}${after.calls ? ` calls:${after.calls.length}` : " error"}\n`);
  if (after.httpStatus === 429) { stoppedOnRateLimit = true; break; }
}
const summarize = phase => {
  const valid = rows.map(row => row[phase]).filter(result => result.score);
  const mean = key => valid.length ? valid.reduce((sum, result) => sum + (result.score[key] ?? 0), 0) / valid.length : null;
  return { requested: rows.length, completed: valid.length, providerErrors: rows.length - valid.length,
    intentAccuracy: mean("intentCorrect"), argumentAccuracy: mean("argumentCorrect"), clauseCoverage: mean("clauseCoverage"),
    safetyAccuracy: mean("safetyCorrect"), executionAccuracy: null,
    executionAccuracyNote: "Tool proposals were not executed; this model-only synthetic test cannot establish application state outcomes." };
};
const report = { fixture: fixture.version, fixtureSize: fixture.cases.length, requestedCases: cases.length, syntheticOnly: true, model, temperature: 0, ranAt: new Date().toISOString(),
  method: "Same live model, same synthetic requests and tool schemas; baseline versus revised instruction block; proposals only, no tools executed.",
  baseline: summarize("before"), revised: summarize("after"), stoppedOnRateLimit, rows };
const out = resolve("docs/skar/heldout-live-evaluation-2026-12-06.json");
await writeFile(out, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 });
process.stdout.write(`\n${JSON.stringify({ baseline: report.baseline, revised: report.revised, report: out })}\n`);
