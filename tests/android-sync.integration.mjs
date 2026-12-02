// Use a disposable emulator, loopback HTTPS mobile build, and isolated web test backend.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { chromium, request } from "playwright-core";

const app = "com.gitgud.app";
const serial = process.env.GITGUD_TEST_EMULATOR;
assert.match(serial ?? "", /^emulator-\d+$/);
const origin = new URL(process.env.GITGUD_TEST_ORIGIN);
assert.equal(origin.hostname, "127.0.0.1");
const adb = (...args) => execFileSync("adb", ["-s", serial, ...args], { encoding: "utf8" }).trim();
const connections = [];
const port = process.env.GITGUD_WEBVIEW_DEBUG_PORT ?? "9227";

async function until(fn, message) {
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      const result = await fn();
      if (result) return result;
    } catch { /* WebView may still be starting. */ }
    await wait(500);
  }
  throw new Error(message);
}

async function open() {
  adb("shell", "am", "start", "-n", app + "/.MainActivity");
  const processId = await until(() => adb("shell", "pidof", app).split(" ")[0], "App process missing");
  adb("forward", "tcp:" + port, "localabstract:webview_devtools_remote_" + processId);
  const browser = await until(async () => {
    const response = await fetch("http://127.0.0.1:" + port + "/json");
    if ((await response.json()).length) return chromium.connectOverCDP("http://127.0.0.1:" + port);
  }, "WebView debug endpoint missing");
  connections.push(browser);
  return browser.contexts()[0].pages()[0];
}

const web = await request.newContext({ baseURL: origin.href });
const username = "qa" + randomUUID().replaceAll("-", "").slice(0, 12);
const password = randomUUID() + "a1!";
const title = "Cross-device acceptance";
try {
  assert.equal((await web.post("/api/auth/signup", { data: { username, password } })).status(), 200);
  const created = await web.post("/api/tasks/create", { data: { title, type: "DAILY", tier: "A",
    frequency: 2, scheduledDate: new Date().toISOString() } });
  assert.equal(created.status(), 200);
  const task = (await created.json()).task;
  let page = await open();
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  const row = () => page.locator(`[data-task-id="${task.id}"]`);
  await row().getByText("0/2", { exact: true }).waitFor();
  adb("shell", "cmd", "connectivity", "airplane-mode", "enable");
  adb("shell", "svc", "wifi", "disable");
  await page.waitForFunction(() => !navigator.onLine);
  await row().getByRole("button", { name: "Log completion 1" }).click({ force: true });
  await row().getByText("1/2", { exact: true }).waitFor();
  await row().getByText("Pending sync", { exact: true }).waitFor();
  adb("shell", "am", "force-stop", app);
  page = await open();
  await row().getByText("1/2", { exact: true }).waitFor();
  await row().getByText("Pending sync", { exact: true }).waitFor();
  adb("shell", "cmd", "connectivity", "airplane-mode", "disable");
  adb("shell", "svc", "wifi", "enable");
  await row().getByText("Pending sync", { exact: true }).waitFor({ state: "hidden", timeout: 60000 });
  const session = await (await web.get("/api/auth/session")).json();
  const state = await (await web.get("/api/sync/pull", { headers: { "X-GitGud-Account": session.user.id } })).json();
  const serverTask = state.tasks.find(t => t.id === task.id);
  assert.equal(serverTask.completedFrequency, 1);
  assert.equal(state.user.xp, 30);
  assert.equal(state.user.coins, 3);
  assert.equal(state.user.streakDays, 1);
  assert.equal(state.dayLogs[0].totalXP, 30);
  assert.equal(state.dayLogs[0].tasksDone, 0);
  console.log("Android WebView showed offline partial progress before and after force-stop, and server rewards converged");
} finally {
  adb("shell", "cmd", "connectivity", "airplane-mode", "disable");
  adb("shell", "svc", "wifi", "enable");
  adb("forward", "--remove", "tcp:" + port);
  await web.dispose();
  await Promise.allSettled(connections.map(browser => browser.close()));
}
