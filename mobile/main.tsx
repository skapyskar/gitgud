import { useEffect, useState, type ComponentProps, type FormEvent } from "react";
import { ArrowRight, Eye, EyeOff, LoaderCircle, RefreshCw, TriangleAlert } from "lucide-react";
import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";
import { createRoot } from "react-dom/client";
import MobileDashboard from "./Dashboard";
import RewardProvider from "../src/app/components/RewardLayer";
import ThemeProvider from "../src/app/components/theme";
import Mascot from "../src/app/components/Mascot";
import { getOfflineSnapshot, synchronizeNow } from "../src/lib/offline/syncEngine";
import { activeKey, cancelGoogleSignIn, checkMobileBackend, installMobileTransport, openGoogleSignIn, finishGoogleSignIn, signOut } from "./platform";
import { reminderDeviceId, snoozeDeviceReminder } from "../src/lib/assistant/reminderDevice";
import { cancelStaleRuleNotifications, deliverRuleNotices, supportsAssistantRuleNotifications, synchronizeScheduledRule } from "../src/lib/assistant/ruleDevice";
import { renderAssistantRuleBody } from "../src/lib/assistant/dailyBriefing";
import { readDeadlineAlertSettings, reconcileTaskDeadlineAlerts, type DeadlineTask } from "../src/lib/assistant/taskDeadlineNotifications";
import { cancelOtherAccountContextSuggestions, deliverContextualSuggestion } from "../src/lib/assistant/contextualAssistanceDevice";
import type { ContextTask } from "../src/lib/assistant/contextualAssistance";

installMobileTransport();
type Dashboard = ComponentProps<typeof MobileDashboard>;

async function readSession(response: Response) {
  const body = await response.json().catch(() => null);
  if (response.status === 404 || (response.ok && body?.success && !body.userId)) {
    throw new Error("This GitGud server needs an update to support Android sign-in.");
  }
  if (response.status >= 500) throw new Error("The GitGud server could not finish signing in.");
  if (!response.ok || typeof body?.userId !== "string") throw new Error(body?.error ?? "Login failed");
  return body.userId;
}

function MobileApp() {
  const [account, setAccount] = useState(localStorage.getItem(activeKey));
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [reauth, setReauth] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"password" | "google" | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!account || !dashboard) return;
    let active = true;
    let inFlight = false;
    let rerun = false;
    const runSync = async () => {
      try {
        const snapshot = await getOfflineSnapshot(account);
        const cachedTasks = snapshot.userProfile?.id === account ? snapshot.tasks : [];
        if (!active) return;
        await cancelOtherAccountContextSuggestions(account);
        const deadlineSettings = readDeadlineAlertSettings(account);
        const deadlineResult = await reconcileTaskDeadlineAlerts(account, cachedTasks as unknown as DeadlineTask[], deadlineSettings);
        window.dispatchEvent(new CustomEvent("gitgud:assistant-rule-schedule-status", { detail: {
          ok: deadlineResult.ok, message: deadlineResult.reason ?? `Task deadline alerts reconciled (${deadlineResult.scheduled} scheduled, ${deadlineResult.cancelled} cancelled).`,
        } }));
        if (!navigator.onLine) return;
        const response = await fetch("/api/assistant/rules", { headers: { "X-GitGud-Account": account }, cache: "no-store" });
        const data = await response.json().catch(() => null);
        if (!response.ok || !Array.isArray(data?.rules) || !active) return;
        const scheduledTriggers = ["DAY_START", "DAY_END", "WEEK_REVIEW"];
        const activeIds = new Set<string>(data.rules.filter((rule: { id: string; triggerType: string; enabled: boolean; expiresAt: string | null }) =>
          rule.enabled && (!rule.expiresAt || new Date(rule.expiresAt).getTime() > Date.now())).map((rule: { id: string }) => rule.id));
        await cancelStaleRuleNotifications(account, activeIds);
        for (const rule of data.rules) {
          if (!scheduledTriggers.includes(rule.triggerType)) continue;
          const result = await synchronizeScheduledRule({ id: rule.id, accountId: account, triggerType: rule.triggerType as "DAY_START" | "DAY_END" | "WEEK_REVIEW", title: rule.notificationTitle,
            body: rule.notificationBody,
            renderBody: occursAt => renderAssistantRuleBody(rule.notificationBody, rule.triggerType, cachedTasks, occursAt, rule.timeZone),
            triggerTime: rule.triggerTime, weekdays: rule.weekdays,
            timeZone: rule.timeZone, quietHoursStart: rule.quietHoursStart, quietHoursEnd: rule.quietHoursEnd,
            enabled: rule.enabled, expiresAt: rule.expiresAt });
          window.dispatchEvent(new CustomEvent("gitgud:assistant-rule-schedule-status", { detail: {
            ruleId: rule.id, ok: result.ok, message: result.error ?? "Device schedule reconciled.",
          } }));
        }
      } catch { /* Rules are refreshed when the app resumes or becomes online. */ }
    };
    const syncRules = async () => {
      if (inFlight) { rerun = true; return; }
      inFlight = true;
      try { do { rerun = false; await runSync(); } while (active && rerun); }
      finally { inFlight = false; }
    };
    const suggestFromSnapshot = async (event: "sync" | "focus-completed", focusTaskId?: string | null) => {
      if (!active) return;
      const snapshot = await getOfflineSnapshot(account);
      if (!active || snapshot.userProfile?.id !== account) return;
      const settings = readDeadlineAlertSettings(account);
      await deliverContextualSuggestion({ accountId: account, event, tasks: snapshot.tasks as unknown as ContextTask[], settings,
        focusTaskId });
    };
    const resume = App.addListener("appStateChange", state => { if (state.isActive) void syncRules(); });
    const online = () => { void syncRules(); };
    const updated = () => { void syncRules(); };
    const snapshotSynced = () => { void syncRules(); void suggestFromSnapshot("sync"); };
    const focusCompleted = (event: Event) => {
      const detail = (event as CustomEvent<{ taskId?: string | null }>).detail;
      void suggestFromSnapshot("focus-completed", detail?.taskId);
    };
    window.addEventListener("online", online);
    window.addEventListener("gitgud:sync-updated", updated);
    window.addEventListener("gitgud:assistant-rules-updated", updated);
    window.addEventListener("gitgud:account-snapshot-synced", snapshotSynced);
    window.addEventListener("gitgud:focus-session-completed", focusCompleted);
    window.addEventListener("gitgud:task-deadline-settings-changed", updated);
    void syncRules();
    return () => { active = false; window.removeEventListener("online", online); window.removeEventListener("gitgud:sync-updated", updated);
      window.removeEventListener("gitgud:assistant-rules-updated", updated);
      window.removeEventListener("gitgud:account-snapshot-synced", snapshotSynced); window.removeEventListener("gitgud:task-deadline-settings-changed", updated);
      window.removeEventListener("gitgud:focus-session-completed", focusCompleted);
      void resume.then(handle => handle.remove()); };
  }, [account, dashboard]);

  useEffect(() => {
    if (!account || !dashboard || !supportsAssistantRuleNotifications()) return;
    const listener = LocalNotifications.addListener("localNotificationReceived", notification => {
      const extra = notification.extra && typeof notification.extra === "object" ? notification.extra as Record<string, unknown> : {};
      if (typeof extra.skarRuleId !== "string" || typeof extra.day !== "number" || typeof extra.skarTriggerType !== "string") return;
      const date = new Date();
      const eventKey = typeof extra.skarEventKey === "string" ? extra.skarEventKey : "";
      if (!eventKey || !["DAY_START", "DAY_END", "WEEK_REVIEW"].includes(extra.skarTriggerType)) return;
      void fetch("/api/assistant/rules/events", { method: "POST", headers: {
        "Content-Type": "application/json", "X-GitGud-Account": account,
      }, body: JSON.stringify({ triggerType: extra.skarTriggerType, eventKey, occurredAt: date.toISOString(), source: "local_delivery" }) })
        .then(response => response.json()).then(data => { if (Array.isArray(data?.notifications)) return deliverRuleNotices(data.notifications, account); })
        .catch(() => {});
    });
    return () => { void listener.then(handle => handle.remove()); };
  }, [account, dashboard]);

  useEffect(() => {
    if (!account || reauth) return;
    let live = true;
    let hasProfile = false;
    async function load() {
      const snapshot = await getOfflineSnapshot(account!);
      if (!live || snapshot.userProfile?.id !== account) return;
      hasProfile = true;
      const tasks = snapshot.tasks as unknown as Dashboard["dailyTasks"];
      setDashboard({ user: snapshot.userProfile as Dashboard["user"],
        dailyTasks: tasks.filter(t => t.type === "DAILY" && t.scheduledDate),
        weeklyTemplates: tasks.filter(t => t.type === "WEEKLY"), backlogTasks: tasks.filter(t => t.type === "BACKLOG"),
        dayLogs: snapshot.dayLogs as unknown as Dashboard["dayLogs"], isGitHubLinked: false,
        famSummary: null, cacheServerProps: false });
    }
    const refresh = () => { void load().catch(() => live && setError("Could not read account data")); };
    const login = () => { if (live) { setReauth(true); setDashboard(null); } };
    const sync = async () => {
      try {
        if (!hasProfile) await checkMobileBackend();
        if (!live) return;
        await synchronizeNow(account);
        if (live) { setError(""); window.dispatchEvent(new Event("gitgud:account-snapshot-synced")); }
      } catch (error) {
        if (live) setError(error instanceof Error ? error.message : "Sync unavailable. Your changes are saved on this device.");
      }
    };
    window.addEventListener("gitgud:reauthenticate", login);
    window.addEventListener("gitgud:sync-updated", refresh);
    window.addEventListener("online", sync);
    void load().then(() => { if (live) return sync(); }).catch(() => {
      if (live) setError("Could not read account data");
    });
    return () => {
      live = false;
      window.removeEventListener("gitgud:reauthenticate", login);
      window.removeEventListener("gitgud:sync-updated", refresh);
      window.removeEventListener("online", sync);
    };
  }, [account, reauth, retry]);

  function applySession(userId: string) {
    setDashboard(null);
    localStorage.setItem(activeKey, userId);
    setAccount(userId);
    setReauth(false);
  }

  useEffect(() => {
    let active = true;
    const receive = async (url: string) => {
      try {
        const response = await finishGoogleSignIn(url);
        if (response && active) {
          setError("");
          applySession(await readSession(response));
        }
      } catch (error) {
        if (active) setError(error instanceof Error ? error.message : "Google sign-in could not finish.");
      }
    };
    const listener = App.addListener("appUrlOpen", ({ url }) => void receive(url));
    void App.getLaunchUrl().then(launch => { if (active && launch?.url) void receive(launch.url); });
    return () => { active = false; void listener.then(handle => handle.remove()); };
  }, []);

  useEffect(() => {
    if (!account || !Capacitor.isNativePlatform()) return;
    let active = true;
    const queueKey = `gitgud:reminder-actions:${account}`;
    const readQueue = (): Array<{ key: string; payload: Record<string, unknown> }> => {
      try {
        const value: unknown = JSON.parse(localStorage.getItem(queueKey) ?? "[]");
        return Array.isArray(value) ? value.flatMap(item => {
          if (!item || typeof item !== "object" || Array.isArray(item)) return [];
          const row = item as Record<string, unknown>;
          return typeof row.key === "string" && row.payload && typeof row.payload === "object" && !Array.isArray(row.payload)
            ? [{ key: row.key, payload: row.payload as Record<string, unknown> }] : [];
        }).slice(-50) : [];
      } catch { return []; }
    };
    let flushing = false;
    const flushQueue = async () => {
      if (flushing) return;
      flushing = true;
      try {
        const queue = readQueue();
        const completed = new Set<string>();
        for (const { key, payload } of queue) {
          try {
            const response = await fetch(`/api/assistant/reminders/${encodeURIComponent(String(payload.reminderId ?? ""))}/delivery`, {
              method: "POST", headers: { "Content-Type": "application/json", "X-GitGud-Account": account }, body: JSON.stringify(payload),
            });
            if (response.ok || response.status === 404) completed.add(key);
          } catch { /* retained for the next online/resume attempt */ }
        }
        if (active) localStorage.setItem(queueKey, JSON.stringify(readQueue().filter(item => !completed.has(item.key)).slice(-50)));
      } finally {
        flushing = false;
      }
    };
    const listener = LocalNotifications.addListener("localNotificationActionPerformed", event => {
      void (async () => {
        const extra = event.notification.extra && typeof event.notification.extra === "object" ? event.notification.extra as Record<string, unknown> : {};
        if (typeof extra.reminderId !== "string" || !Number.isSafeInteger(event.notification.id)) return;
        const action = event.actionId === "snooze-10m" ? "snoozed" : event.actionId === "dismiss" ? "dismissed" : "opened";
        const snoozedUntil = action === "snoozed" ? new Date(Date.now() + 10 * 60_000).toISOString() : undefined;
        if (snoozedUntil) {
          const snoozeId = Number(extra.snoozeNotificationId);
          const scheduled = await snoozeDeviceReminder({ reminderId: extra.reminderId, title: event.notification.body,
            notificationId: snoozeId, snoozedUntil });
          if (!scheduled) return;
        }
        const receipt = { deviceId: reminderDeviceId(), notificationId: event.notification.id, action,
          actionAt: new Date().toISOString(), ...(snoozedUntil && { snoozedUntil }) };
        const queued = readQueue();
        localStorage.setItem(queueKey, JSON.stringify([...queued, { key: crypto.randomUUID(), payload: { reminderId: extra.reminderId, ...receipt } }].slice(-50)));
        await flushQueue();
      })().catch(() => {});
    });
    const online = () => { void flushQueue(); };
    const resumeListener = App.addListener("appStateChange", state => { if (state.isActive) void flushQueue(); });
    window.addEventListener("online", online);
    void flushQueue();
    return () => { active = false; window.removeEventListener("online", online);
      void listener.then(handle => handle.remove()); void resumeListener.then(handle => handle.remove()); };
  }, [account]);

  async function googleLogin() {
    setError("");
    setBusy("google");
    try { await checkMobileBackend(); await openGoogleSignIn(); }
    catch (error) { setError(error instanceof Error ? error.message : "Could not open Google sign-in."); }
    finally { setBusy(null); }
  }

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    cancelGoogleSignIn();
    setBusy("password");
    setError("");
    try {
      await checkMobileBackend();
      const response = await fetch("/api/auth/credentials-login", { method: "POST",
        body: JSON.stringify({ username: form.get("username"), password: form.get("password") }) });
      applySession(await readSession(response));
    } catch (e) { setError(e instanceof Error ? e.message : "Login failed"); }
    finally { setBusy(null); }
  }
  if (account && !reauth && dashboard) return <RewardProvider><MobileDashboard key={account} {...dashboard}/></RewardProvider>;
  return (
    <main className="mobile-entry field-entry min-h-dvh grid place-items-center px-5 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      <section className="mobile-entry-card w-full max-w-sm p-6 shadow-2xl sm:p-8" aria-labelledby="auth-title">
        <header className="field-entry-heading mb-6">
          <div>
            <span aria-hidden="true" className="mobile-mark block mb-4" />
            <h1 id="auth-title" className="mobile-display text-balance">GitGud</h1>
            <p className="mt-2 text-sm leading-relaxed text-ink2">
              {account && !reauth ? "Sync your account to get started." :
                reauth ? "Sign in again to sync your saved changes." : "Sign in to pick up where you left off."}
            </p>
          </div>
          <Mascot pose="welcome" />
        </header>

        {error && <p role="alert" className="mb-5 flex items-start gap-2 r-md border border-rosy/35 bg-rosy/10 px-3 py-3 text-sm text-ink">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-rosy" aria-hidden="true" />{error}
        </p>}

        {account && !reauth ? (
          <div className="grid gap-3">
            {error ? <button type="button" className="grad-primary min-h-12 r-md text-sm font-bold flex items-center justify-center gap-2"
              onClick={() => { setError(""); setRetry(value => value + 1); }}><RefreshCw size={16} aria-hidden="true" />Retry sync</button>
              : <p role="status" className="flex items-center gap-2 text-sm text-ink2"><LoaderCircle size={16} aria-hidden="true" className="motion-safe:animate-spin" />Loading your account…</p>}
            <button type="button" onClick={() => void signOut()} className="chip min-h-12 r-md text-sm font-semibold">Sign out</button>
          </div>
        ) : (
          <form className="grid gap-4" onSubmit={login} aria-busy={busy !== null}>
            <button type="button" disabled={busy !== null} className="chip min-h-12 r-md px-4 font-semibold text-sm disabled:opacity-60 flex items-center justify-center gap-2"
              onClick={() => void googleLogin()}>
              {busy === "google" && <LoaderCircle size={16} className="motion-safe:animate-spin" aria-hidden="true" />}
              {busy === "google" ? "Opening Google…" : "Continue with Google"}
            </button>
            <div className="flex items-center gap-3 text-xs text-ink2 before:flex-1 before:border-t before:border-current/20 after:flex-1 after:border-t after:border-current/20">or use your username</div>
            <label className="grid gap-1.5 text-sm font-medium">Username
              <input className="chip r-md min-h-12 px-3 w-full text-base focus-visible:outline-2 focus-visible:outline-acc"
                name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required />
            </label>
            <div>
              <label htmlFor="mobile-password" className="block mb-1.5 text-sm font-medium">Password</label>
              <div className="relative">
                <input id="mobile-password" className="chip r-md min-h-12 pl-3 pr-12 w-full text-base focus-visible:outline-2 focus-visible:outline-acc"
                  name="password" autoComplete="current-password" type={showPassword ? "text" : "password"} required />
                <button type="button" onClick={() => setShowPassword(value => !value)} aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute inset-y-0 right-0 grid w-12 place-items-center r-md text-ink2 focus-visible:outline-2 focus-visible:outline-acc">
                  {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                </button>
              </div>
            </div>
            <button type="submit" disabled={busy !== null} className="grad-primary min-h-12 r-md text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-60">
              {busy === "password" ? "Signing in…" : "Sign in"}
              {busy === "password" ? <LoaderCircle size={16} aria-hidden="true" className="motion-safe:animate-spin" /> : <ArrowRight size={16} aria-hidden="true" />}
            </button>
          </form>
        )}
      </section>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<ThemeProvider><MobileApp/></ThemeProvider>);
