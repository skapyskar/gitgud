import http from "node:http";
import { pathToFileURL } from "node:url";

const PORT = Number(process.env.SKAR_FIXTURE_PORT ?? 8787);
export const SKAR_DEVICE_REQUEST = "Find my highest-priority task, start a 25-minute Focus session linked to it, then pause music.";
export const SKAR_DEVICE_PLAN = {
  version: 1,
  objective: "Start Focus linked to the account's highest-priority open task, then pause music.",
  userConstraints: ["Use the actual highest-priority task", "Link Focus to that task", "Pause music after Focus starts"],
  constraints: { maxSteps: 8, validateAllBeforeExecution: true },
  steps: [
    { id: "resolve-priority", capabilityId: "tasks.priority.resolve", input: {}, dependsOn: [] },
    { id: "start-focus", capabilityId: "focus.start", input: {
      minutes: 25, taskSelection: "highest_priority",
      taskId: { $result: { stepId: "resolve-priority", path: "task.id" } },
      taskTitle: { $result: { stepId: "resolve-priority", path: "task.title" } },
    }, dependsOn: ["resolve-priority"] },
    { id: "pause-music", capabilityId: "audio.music.control", input: { channel: "music", action: "pause" }, dependsOn: ["start-focus"] },
  ],
};

export function createSkarDeviceProviderServer({ holdPlan = false } = {}) {
  const trace = { fixture: "skar-focus-music-v1", requestMatched: false, requests: 0, proposedPlan: null };
  let release;
  const released = new Promise(resolve => { release = resolve; });
  const server = http.createServer(async (req, res) => {
    if (req.method === "GET" && req.url === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify({ ok: true })); return;
    }
    if (req.method === "GET" && req.url === "/trace") {
      res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(trace)); return;
    }
    if (req.method !== "POST" || req.url !== "/v1/chat/completions") {
      res.writeHead(404); res.end(); return;
    }
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    trace.requests++;
    const userMessages = Array.isArray(body.messages) ? body.messages.filter(item => item?.role === "user").map(item => String(item.content ?? "")) : [];
    const exactMatch = userMessages.some(message => message.includes(SKAR_DEVICE_REQUEST));
    if (!exactMatch) {
      res.writeHead(409, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { message: "No request-specific fixture matches this prompt." } })); return;
    }
    trace.requestMatched = true;
    trace.proposedPlan = structuredClone(SKAR_DEVICE_PLAN);
    if (holdPlan) await released;
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: null, tool_calls: [{
      id: "fixture-focus-music-plan", type: "function", function: { name: "execute_workflow_plan", arguments: JSON.stringify(SKAR_DEVICE_PLAN) },
    }] }, finish_reason: "tool_calls" }] }));
  });
  return { server, trace, releasePlan: () => release() };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { server } = createSkarDeviceProviderServer();
  server.listen(PORT, "127.0.0.1", () => process.stdout.write(`fixture-ready 127.0.0.1:${PORT}\n`));
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => server.close(() => process.exit(0)));
}
