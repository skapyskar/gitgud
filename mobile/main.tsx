import { useEffect, useState, type ComponentProps, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import DashboardShell from "../src/app/dashboard/components/DashboardShell";
import RewardProvider from "../src/app/components/RewardLayer";
import ThemeProvider from "../src/app/components/theme";
import { getOfflineSnapshot, synchronizeNow } from "../src/lib/offline/syncEngine";
import { activeKey, installMobileTransport, signOut } from "./platform";

installMobileTransport();
type Dashboard = ComponentProps<typeof DashboardShell>;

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

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/credentials-login", { method: "POST",
        body: JSON.stringify({ username: form.get("username"), password: form.get("password") }) });
      const body = await response.json();
      if (!response.ok || typeof body.userId !== "string") throw new Error(body.error ?? "Login failed");
      setDashboard(null);
      localStorage.setItem(activeKey, body.userId);
      setAccount(body.userId);
      setReauth(false);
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
      <button disabled={busy} className="grad-primary p-2 rounded">{busy ? "Signing in…" : "Sign in"}</button>
    </form>}
    {error && <p role="alert">{error}</p>}
  </main>;
}

createRoot(document.getElementById("root")!).render(<ThemeProvider><MobileApp/></ThemeProvider>);
