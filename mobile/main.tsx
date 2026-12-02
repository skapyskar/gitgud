import { useEffect, useState, type ComponentProps, type FormEvent } from "react";
import { App } from "@capacitor/app";
import { createRoot } from "react-dom/client";
import DashboardShell from "../src/app/dashboard/components/DashboardShell";
import RewardProvider from "../src/app/components/RewardLayer";
import ThemeProvider from "../src/app/components/theme";
import { getOfflineSnapshot, synchronizeNow } from "../src/lib/offline/syncEngine";
import { activeKey, installMobileTransport, openGoogleSignIn, finishGoogleSignIn, signOut } from "./platform";

installMobileTransport();
type Dashboard = ComponentProps<typeof DashboardShell>;

async function readSession(response: Response) {
  const body = await response.json().catch(() => null);
  if (response.status === 404 || (response.ok && body?.success && !body.userId)) {
    throw new Error("The GitGud server still runs an older version. Switch the Vercel deployment to the Android feature branch.");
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
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!account || reauth) return;
    let live = true;
    async function load() {
      const snapshot = await getOfflineSnapshot(account!);
      if (!live || snapshot.userProfile?.id !== account) return;
      const tasks = snapshot.tasks as unknown as Dashboard["dailyTasks"];
      setDashboard({ user: snapshot.userProfile as Dashboard["user"],
        dailyTasks: tasks.filter(t => t.type === "DAILY" && t.scheduledDate),
        weeklyTemplates: tasks.filter(t => t.type === "WEEKLY"), backlogTasks: tasks.filter(t => t.type === "BACKLOG"),
        dayLogs: snapshot.dayLogs as unknown as Dashboard["dayLogs"], isGitHubLinked: false,
        famSummary: null, cacheServerProps: false });
    }
    const refresh = () => { void load().catch(() => live && setError("Could not read account data")); };
    const login = () => { if (live) { setReauth(true); setDashboard(null); } };
    const sync = () => { void synchronizeNow(account!).catch(() => live && setError("Sync unavailable. Your queue is saved.")); };
    refresh();
    sync();
    window.addEventListener("gitgud:reauthenticate", login);
    window.addEventListener("gitgud:sync-updated", refresh);
    window.addEventListener("online", sync);
    return () => {
      live = false;
      window.removeEventListener("gitgud:reauthenticate", login);
      window.removeEventListener("gitgud:sync-updated", refresh);
      window.removeEventListener("online", sync);
    };
  }, [account, reauth]);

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

  async function googleLogin() {
    setError("");
    try { await openGoogleSignIn(); }
    catch (error) { setError(error instanceof Error ? error.message : "Could not open Google sign-in."); }
  }

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/credentials-login", { method: "POST",
        body: JSON.stringify({ username: form.get("username"), password: form.get("password") }) });
      applySession(await readSession(response));
    } catch (e) { setError(e instanceof Error ? e.message : "Login failed"); }
    finally { setBusy(false); }
  }
  if (account && !reauth && dashboard) return <RewardProvider><DashboardShell key={account} {...dashboard}/></RewardProvider>;
  return <main className="mx-auto max-w-sm p-6">
    <h1 className="text-2xl font-bold">GitGud</h1>
    {account && !reauth ? <section><p>Loading your account…</p>
      <button onClick={() => location.reload()}>Retry</button> · <button onClick={() => void signOut()}>Sign out</button>
    </section> : <form className="grid gap-4 mt-6" onSubmit={login}>
      {reauth && <p>Your session expired. Sign in to sync saved changes.</p>}
      <label>Username<input className="block chip p-2 w-full" name="username" autoComplete="username" required /></label>
      <label>Password<input className="block chip p-2 w-full" name="password" autoComplete="current-password" type="password" required /></label>
      <button type="button" disabled={busy} className="chip p-2 rounded" onClick={() => void googleLogin()}>Continue with Google</button>
      <button disabled={busy} className="grad-primary p-2 rounded">{busy ? "Signing in…" : "Sign in"}</button>
    </form>}
    {error && <p role="alert">{error}</p>}
  </main>;
}

createRoot(document.getElementById("root")!).render(<ThemeProvider><MobileApp/></ThemeProvider>);
