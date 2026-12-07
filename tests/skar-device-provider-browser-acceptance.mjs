import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import net from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";
import dotenv from "dotenv";
import { createJiti } from "jiti";
import { chromium } from "playwright-core";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { createSkarDeviceProviderServer, SKAR_DEVICE_PLAN, SKAR_DEVICE_REQUEST } from "./fixtures/skar-device-provider.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const localEnvPath = path.join(root, ".env.local");
assert.ok(fs.existsSync(localEnvPath), "This acceptance runner requires the existing ignored .env.local.");
const localEnv = dotenv.parse(fs.readFileSync(localEnvPath));
const databaseUrl = new URL(localEnv.DATABASE_URL ?? "");
assert.ok(["127.0.0.1", "localhost"].includes(databaseUrl.hostname) &&
  ["/gitgud_test", "/gitgud_manual"].includes(databaseUrl.pathname),
"Acceptance requires only the disposable loopback gitgud_test or gitgud_manual database.");
assert.ok(localEnv.NEXTAUTH_SECRET, "Reuse NEXTAUTH_SECRET from the existing ignored .env.local.");
process.env.DATABASE_URL = databaseUrl.href;
process.env.DIRECT_URL = localEnv.DIRECT_URL ?? databaseUrl.href;
process.env.DATABASE_SSL_DISABLED = "true";
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
assert.ok(executablePath && fs.existsSync(executablePath), "Set PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH to an installed Chromium binary.");

const jiti = createJiti(import.meta.url, { alias: {
  "@": fileURLToPath(new URL("../src", import.meta.url)),
} });
const { PrismaClient } = await jiti.import("../prisma/generated/client.ts");
const pool = new Pool({ connectionString: databaseUrl.href });
const db = new PrismaClient({ adapter: new PrismaPg(pool) });
const userName = `skar_device_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
const password = randomUUID() + "!Aa1";
const targetTitle = "Synthetic top priority for Focus acceptance";
const lowerTitle = "Synthetic lower task for Focus acceptance";
let user;
let browser;
let app;
let fixture;
let tempDir;
let appPort;
let appOutput = "";
let requestId;
let chatPayload;
let voiceChatMessage;
let acceptancePassed = false;
const browserErrors = [];

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

async function waitForApp(url, processRef) {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    if (processRef.exitCode !== null) throw new Error(`Temporary Next server exited (${processRef.exitCode}).\n${appOutput.slice(-5000).replace(/postgres(?:ql)?:\/\/[^\s'"`]*/gi, "postgresql://[redacted]")}`);
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch { /* the isolated server is still starting */ }
    await delay(500);
  }
  throw new Error("Temporary Next server did not become ready within two minutes.");
}

try {
  const { createTaskForUser } = await jiti.import("../src/lib/services/taskService.ts");
  user = await db.user.create({ data: { username: userName, password: await bcrypt.hash(password, 10),
    name: "Skar device browser acceptance", email: `${userName}@example.invalid`, assistantSettings: {
      create: { onlineEnabled: true, memoryEnabled: false, sessionSyncEnabled: false },
    } } });
  await createTaskForUser(user.id, { title: targetTitle, type: "BACKLOG", tier: "S", category: "LIFE" });
  await createTaskForUser(user.id, { title: lowerTitle, type: "BACKLOG", tier: "C", category: "LIFE" });

  fixture = createSkarDeviceProviderServer({ holdPlan: true });
  await new Promise((resolve, reject) => { fixture.server.once("error", reject); fixture.server.listen(0, "127.0.0.1", resolve); });
  const fixturePort = fixture.server.address().port;

  tempDir = fs.mkdtempSync(path.join(root, ".skar-device-browser-"));
  execFileSync("git", ["worktree", "add", "--detach", tempDir, "HEAD"], { cwd: root, stdio: "ignore" });
  // Turbopack rejects node_modules symlinks escaping the worktree. Hard links
  // keep this isolated app runnable without copying or modifying dependencies.
  execFileSync("cp", ["-al", path.join(root, "node_modules"), path.join(tempDir, "node_modules")], { stdio: "ignore" });
  const tempNextConfig = path.join(tempDir, "next.config.ts");
  const tempConfigText = fs.readFileSync(tempNextConfig, "utf8").replace("const nextConfig: NextConfig = {",
    "const nextConfig: NextConfig = {\n  devIndicators: false,\n  turbopack: { root: process.cwd() },");
  fs.writeFileSync(tempNextConfig, tempConfigText);
  appPort = await freePort();
  const appEnv = {
    ...process.env,
    NODE_ENV: "development",
    DATABASE_URL: databaseUrl.href,
    DIRECT_URL: (localEnv.DIRECT_URL ?? localEnv.DATABASE_URL),
    DATABASE_SSL_DISABLED: "true",
    NEXTAUTH_URL: `http://127.0.0.1:${appPort}`,
    NEXTAUTH_SECRET: localEnv.NEXTAUTH_SECRET,
    AI_PROVIDER: "openai",
    AI_API_KEY: "local-synthetic-fixture-only",
    AI_MODEL: "skar-browser-acceptance-fixture",
    SKAR_PROVIDER_ENDPOINT: `http://127.0.0.1:${fixturePort}/v1/chat/completions`,
  };
  app = spawn("npm", ["run", "dev", "--", "--hostname", "127.0.0.1", "--port", String(appPort)], {
    cwd: tempDir, env: appEnv, stdio: ["ignore", "pipe", "pipe"],
  });
  app.stdout.on("data", chunk => { appOutput = (appOutput + chunk.toString()).slice(-10_000); });
  app.stderr.on("data", chunk => { appOutput = (appOutput + chunk.toString()).slice(-10_000); });
  await waitForApp(`http://127.0.0.1:${appPort}/login`, app);

  browser = await chromium.launch({ headless: true, executablePath, args: ["--no-sandbox"] });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(15_000);
  page.on("pageerror", error => browserErrors.push(error.message));
  page.on("console", message => { if (message.type() === "error") browserErrors.push(message.text()); });
  page.on("request", request => {
    if (request.url().endsWith("/api/assistant/chat") && request.method() === "POST") {
      try {
        const body = request.postDataJSON();
        requestId = body?.requestId;
        if (body?.message === SKAR_DEVICE_REQUEST) voiceChatMessage = body.message;
      } catch { /* body validation is covered by the route */ }
    }
  });

  await page.goto(`http://127.0.0.1:${appPort}/login`, { waitUntil: "domcontentloaded" });
  await page.locator('input[autocomplete="username"]').fill(userName);
  await page.locator('input[autocomplete="current-password"]').fill(password);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await page.waitForURL("**/dashboard");

  const compose = async text => {
    await page.getByRole("button", { name: /Assistant/ }).click();
    await page.getByLabel("Assistant command").fill(text);
  };
  const send = async () => {
    await page.getByTitle("Send").click();
  };

  // This simple command is deliberately handled offline by the local device path.
  await compose("Play music");
  await send();
  await page.getByRole("button", { name: "Focus", exact: true }).click();
  await page.getByRole("button", { name: "Audio", exact: true }).click();
  await page.getByRole("button", { name: "Pause music" }).waitFor();

  await page.getByRole("button", { name: "Assistant", exact: true }).click();
  await page.evaluate(transcript => {
    let delivered = false;
    window.SpeechRecognition = class {
      start() {
        if (delivered) { queueMicrotask(() => this.onerror?.({ error: "no-speech" })); return; }
        delivered = true;
        queueMicrotask(() => this.onresult?.({ results: [[{ transcript, confidence: 0.98, isFinal: true }]] }));
      }
      stop() {}
    };
  }, SKAR_DEVICE_REQUEST);
  const chatResponsePromise = page.waitForResponse(item => item.url().endsWith("/api/assistant/chat") && item.request().method() === "POST", { timeout: 90_000 });
  await page.locator('[title="Speak"]').click();
  const fixtureAddress = fixture.server.address();
  const fixtureTraceURL = `http://127.0.0.1:${fixtureAddress.port}/trace`;
  const fixtureDeadline = Date.now() + 90_000;
  while (!fixture.trace.requestMatched && Date.now() < fixtureDeadline) await delay(100);
  assert.ok(fixture.trace.requestMatched, "The request-specific fixture received the browser chat request.");
  assert.equal(voiceChatMessage, SKAR_DEVICE_REQUEST, "The synthetic speech transcript reached the existing chat route unchanged.");
  const proposedTrace = await (await fetch(fixtureTraceURL)).json();
  assert.deepEqual(proposedTrace.proposedPlan, SKAR_DEVICE_PLAN, "The fixture exposes the exact plan before its response is released.");
  const matchedChatRequestId = requestId;
  assert.ok(matchedChatRequestId, "The visible chat request carries the workflow idempotency key.");
  const beforeRelease = await db.assistantWorkflow.findUnique({ where: { userId_requestId: { userId: user.id, requestId: matchedChatRequestId } },
    include: { steps: true } });
  assert.ok(beforeRelease, "The authenticated chat route created the scoped workflow before provider completion.");
  assert.equal(beforeRelease.steps.length, 0, "No plan step was dispatched before the held proposal was released.");
  assert.equal((await db.task.findFirstOrThrow({ where: { userId: user.id, title: targetTitle } })).tier, "S");
  assert.equal(await db.assistantActionLog.count({ where: { userId: user.id, workflowId: beforeRelease.id,
    toolName: { in: ["update_task", "delete_task", "create_task"] } } }), 0, "The unapproved fixture proposal cannot mutate tasks.");

  fixture.releasePlan();
  const chatResponse = await chatResponsePromise;
  await chatResponse.finished();
  chatPayload = await chatResponse.json();
  assert.deepEqual(fixture.trace.proposedPlan, SKAR_DEVICE_PLAN, "The provider boundary emitted the expected typed plan.");
  assert.equal(chatResponse.status(), 200, "The real authenticated chat route accepted the fixture response.");
  assert.ok(["WAITING_DEVICE", "COMMITTED", "COMPLETED"].includes(chatPayload.workflowStatus),
    `Unexpected route workflow status: ${chatPayload.workflowStatus}`);

  await page.getByText(/requested device actions were confirmed/i).waitFor({ timeout: 60_000 });
  await page.getByRole("button", { name: "Focus", exact: true }).click();
  await page.getByRole("button", { name: "Timer", exact: true }).click();
  const focusStage = page.locator('[data-focus-state="running"]');
  await focusStage.waitFor({ timeout: 15_000 });
  const focusVisibleText = await focusStage.innerText();
  assert.match(focusVisibleText, new RegExp(targetTitle));
  assert.match(focusVisibleText, /2[45]:\d{2}/, "The visible browser timer shows the requested Focus duration.");
  await page.getByRole("button", { name: "Audio", exact: true }).click();
  assert.equal(await page.getByRole("button", { name: "Play music" }).count(), 1,
    "The mounted browser audio controller reflects the confirmed paused state.");

  const workflow = await db.assistantWorkflow.findUniqueOrThrow({ where: { userId_requestId: { userId: user.id, requestId } },
    include: { steps: { orderBy: { ordinal: "asc" } } } });
  assert.equal(workflow.status, "COMMITTED");
  assert.deepEqual(workflow.steps.map(step => [step.capabilityId, step.state]), [
    ["tasks.priority.resolve", "COMPLETED"], ["focus.start", "COMPLETED"], ["audio.music.control", "COMPLETED"],
  ]);
  const deviceReceipts = await db.assistantActionLog.findMany({ where: { userId: user.id, workflowId: workflow.id,
    toolName: { startsWith: "assistant_device_" } }, orderBy: { createdAt: "asc" }, select: { toolName: true, argsJson: true, resultJson: true } });
  assert.equal(deviceReceipts.length, 2);
  const focusReceipt = deviceReceipts.find(item => item.toolName === "assistant_device_focus.start");
  const musicReceipt = deviceReceipts.find(item => item.toolName === "assistant_device_audio.music.control");
  assert.ok(focusReceipt && musicReceipt, "Both existing browser handlers produced durable device receipts.");
  assert.equal(focusReceipt.resultJson.state.state, "running");
  assert.equal(focusReceipt.resultJson.state.durationSeconds, 1500);
  assert.equal(focusReceipt.resultJson.state.taskTitle, targetTitle);
  assert.equal(focusReceipt.resultJson.state.taskId, (await db.task.findFirstOrThrow({ where: { userId: user.id, title: targetTitle } })).id);
  assert.equal(musicReceipt.resultJson.state.playing, false);
  assert.equal((await db.task.findFirstOrThrow({ where: { userId: user.id, title: targetTitle } })).tier, "S");
  assert.equal((await db.task.findFirstOrThrow({ where: { userId: user.id, title: lowerTitle } })).tier, "C");
  assert.equal(await db.assistantActionLog.count({ where: { userId: user.id, workflowId: workflow.id,
    toolName: { in: ["update_task", "delete_task", "create_task"] } } }), 0);

  const browserControlChecks = [];
  async function askOffline(text) {
    await page.getByRole("button", { name: "Assistant", exact: true }).click();
    const replies = page.locator(".field-assistant-messages .mobile-chat-reply");
    const before = await replies.count();
    await page.getByLabel("Assistant command").fill(text);
    await page.getByTitle("Send").click();
    await page.waitForFunction(previous => document.querySelectorAll(".field-assistant-messages .mobile-chat-reply").length > previous, before);
    return (await replies.last().innerText()).replace(/Copy assistant message Delete assistant message/g, "").trim();
  }

  let localReply = await askOffline("How much time is left on my focus session?");
  assert.match(localReply, /remaining/i);
  browserControlChecks.push("Focus remaining-time query");
  localReply = await askOffline("Pause my focus timer");
  assert.match(localReply, /Paused the focus timer/i);
  localReply = await askOffline("How much time is left on my focus session?");
  assert.match(localReply, /paused/i, "Status reflects the actual paused timer state.");
  await page.getByRole("button", { name: "Focus", exact: true }).click();
  await page.getByRole("button", { name: "Timer", exact: true }).click();
  await page.getByRole("button", { name: "Start focus", exact: true }).waitFor();
  browserControlChecks.push("Focus pause");
  localReply = await askOffline("Resume my focus timer");
  assert.match(localReply, /Resumed the focus timer/i);
  await page.getByRole("button", { name: "Focus", exact: true }).click();
  await page.getByRole("button", { name: "Timer", exact: true }).click();
  await page.locator('[data-focus-state="running"]').waitFor();
  browserControlChecks.push("Focus resume");
  localReply = await askOffline("Add 1 minute to my focus timer");
  assert.match(localReply, /Extended the focus timer/i);
  localReply = await askOffline("How much time is left on my focus session?");
  assert.match(localReply, /25 minutes?/i, "The updated timer reports its adjusted remaining time.");
  browserControlChecks.push("Focus duration adjustment");
  localReply = await askOffline("Stop my focus timer");
  assert.match(localReply, /Stopped the focus timer/i);
  await page.getByRole("button", { name: "Focus", exact: true }).click();
  await page.getByRole("button", { name: "Timer", exact: true }).click();
  await page.locator('[data-focus-state="ready"]').waitFor();
  browserControlChecks.push("Focus stop");

  localReply = await askOffline("Is music playing?");
  assert.match(localReply, /paused/i);
  localReply = await askOffline("Set music volume to 40 percent");
  assert.match(localReply, /40 percent/i);
  await page.getByRole("button", { name: "Focus", exact: true }).click();
  await page.getByRole("button", { name: "Audio", exact: true }).click();
  assert.equal(await page.locator('[aria-label="Focus audio"] input[aria-label="Music volume"]').inputValue(), "40");
  browserControlChecks.push("Music status and volume");
  localReply = await askOffline("Play music");
  assert.match(localReply, /Music is playing|Music is already playing/i);
  await page.getByRole("button", { name: "Focus", exact: true }).click();
  await page.getByRole("button", { name: "Audio", exact: true }).click();
  await page.getByRole("button", { name: "Pause music" }).waitFor();
  localReply = await askOffline("Next track");
  assert.match(localReply, /selected|track|music|playing/i);
  localReply = await askOffline("Previous track");
  assert.match(localReply, /selected|track|music|playing/i);
  localReply = await askOffline("Pause music");
  assert.match(localReply, /Paused the music|Music is already paused/i);
  await page.getByRole("button", { name: "Focus", exact: true }).click();
  await page.getByRole("button", { name: "Audio", exact: true }).click();
  await page.getByRole("button", { name: "Play music" }).waitFor();
  browserControlChecks.push("Music play, next, previous, and pause");

  await page.evaluate(() => {
    const dispatch = window.dispatchEvent.bind(window);
    window.dispatchEvent = event => event.type === "gitgud:start-focus" ? true : dispatch(event);
  });
  localReply = await askOffline("Start a 15-minute Focus session");
  assert.match(localReply, /handler is unavailable/i);
  await page.evaluate(() => { window.dispatchEvent = EventTarget.prototype.dispatchEvent.bind(window); });
  browserControlChecks.push("Missing Focus handler reports unavailable without starting a timer");
  await page.evaluate(() => {
    const dispatch = window.dispatchEvent.bind(window);
    window.dispatchEvent = event => event.type === "gitgud:audio-command" ? true : dispatch(event);
  });
  localReply = await askOffline("Pause music");
  assert.match(localReply, /couldn.t reach the audio controls/i);
  await page.evaluate(() => { window.dispatchEvent = EventTarget.prototype.dispatchEvent.bind(window); });
  browserControlChecks.push("Missing audio handler reports unavailable without claiming a pause");
  assert.equal(fixture.trace.requests, 1, "All device controls after the compound request remained deterministic and offline.");

  const sanitizedTrace = {
    runDate: new Date().toISOString(),
    environment: { app: "temporary local Next.js worktree", database: databaseUrl.pathname.slice(1), provider: "request-specific synthetic fixture", browser: "headless Chromium" },
    voiceEntry: { mode: "synthetic browser SpeechRecognition transcript", transcriptReachedChatRoute: voiceChatMessage === SKAR_DEVICE_REQUEST, confidence: 0.98 },
    request: SKAR_DEVICE_REQUEST,
    proposedPlan: fixture.trace.proposedPlan,
    preExecution: { planSteps: beforeRelease.steps.length, targetTier: "S", taskMutationReceipts: 0 },
    browserEffects: { focus: "running", durationSeconds: 1500, linkedTaskTitle: targetTitle, music: "paused" },
    workflow: { status: workflow.status, steps: workflow.steps.map(step => ({ capabilityId: step.capabilityId, state: step.state })) },
    durableReceipts: deviceReceipts.map(item => {
      const state = { ...item.resultJson.state };
      delete state.taskId;
      delete state.asset;
      return { capability: item.toolName.replace("assistant_device_", ""), state, appliedSeconds: item.resultJson.appliedSeconds };
    }),
    browserControlChecks,
    provider: "synthetic fixture; no live model call",
    hardware: "Android not exercised",
  };
  fs.writeFileSync(path.join(root, "docs/skar/DEVICE_BROWSER_ACCEPTANCE_TRACE.json"), `${JSON.stringify(sanitizedTrace, null, 2)}\n`);
  acceptancePassed = true;
  process.stdout.write("PASS browser acceptance: synthetic speech reached the authenticated chat route; request-specific plan asserted before execution; real claimed-device handlers started linked Focus, paused browser music, and persisted both receipts. No Android hardware.\n");
} finally {
  if (!acceptancePassed) {
    const log = `${browserErrors.join("\n")}\n${appOutput.slice(-5000)}`.trim();
    if (log) process.stderr.write(`Temporary acceptance diagnostics (secrets redacted):\n${log.replace(/postgres(?:ql)?:\/\/[^\s'"`]*/gi, "postgresql://[redacted]")}\n`);
  }
  await browser?.close().catch(() => {});
  if (app && app.exitCode === null) {
    app.kill("SIGTERM");
    await Promise.race([new Promise(resolve => app.once("exit", resolve)), delay(5_000)]);
    if (app.exitCode === null) app.kill("SIGKILL");
  }
  if (fixture?.server.listening) await new Promise(resolve => fixture.server.close(resolve));
  if (user?.id) await db.user.delete({ where: { id: user.id } }).catch(() => {});
  await db.$disconnect().catch(() => {});
  if (tempDir) {
    execFileSync("git", ["worktree", "remove", "--force", tempDir], { cwd: root, stdio: "ignore" });
  }
}
