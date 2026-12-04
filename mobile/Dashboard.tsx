import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { App } from "@capacitor/app";
import { ArrowLeft, BarChart3, Calendar, Check, ChevronLeft, ChevronRight, CircleCheck, Headphones, ListTodo, Plus, Search, Sparkles, Users } from "lucide-react";
import type { Task } from "../prisma/generated/client";
import type DashboardShell from "../src/app/dashboard/components/DashboardShell";
import { compareHabitSchedule, dayKey, habitWeekdayLabel, habitWeekdays, weekdayOrder } from "../src/lib/dates";
import { levelProgress, rankForLevel } from "../src/lib/gamification";
import { completeTask, createTask, deleteTask, updateTask, uncompleteTask } from "../src/app/dashboard/components/taskApi";
import { isWallpaperSkin, useTheme, SKIN_INFO } from "../src/app/components/theme";
import { TaskTier } from "../prisma/generated/enums";
import SyncStatusBadge from "../src/app/dashboard/components/SyncStatusBadge";
import VoiceAssistantDock from "../src/app/dashboard/components/VoiceAssistantDock";
import FamPageClient from "../src/app/fam/components/FamPageClient";
import { buildDayMap, trailingDays } from "../src/app/dashboard/components/momentum";
import FullPerformanceGraph from "../src/app/dashboard/components/FullPerformanceGraph";
import ActivityChart from "../src/app/dashboard/components/ActivityChart";
import { Focus } from "./Focus";
import { signOut } from "./platform";
import Mascot from "../src/app/components/Mascot";

const tabs = [
  { name: "Today", Icon: Calendar }, { name: "Tasks", Icon: ListTodo },
  { name: "Focus", Icon: Headphones }, { name: "Analysis", Icon: BarChart3 }, { name: "Fam", Icon: Users }, { name: "Assistant", Icon: Sparkles },
] as const;
type Tab = typeof tabs[number]["name"];
type Props = React.ComponentProps<typeof DashboardShell> & { native?: boolean; onSignOut?: () => void };
const control = "mobile-control min-h-11 px-3 text-sm font-semibold";
const primary = "mobile-primary min-h-11 px-4 text-sm font-bold disabled:opacity-50";
const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function localDateTime(value: Date | string | null | undefined) {
  if (!value) return "";
  const date = new Date(value);
  return dayKey(date) + "T" + date.toTimeString().slice(0, 5);
}

export default function MobileDashboard({ user, dayLogs, dailyTasks, weeklyTemplates, backlogTasks, famSummary, native = true, onSignOut }: Props) {
  const [tab, setTab] = useState<Tab>(() => !native && typeof window !== "undefined" && new URLSearchParams(window.location.search).get("scrollTo") === "fam" ? "Fam" : "Today");
  const [section, setSection] = useState<"Quests" | "Habits" | "Backlog">("Quests");
  const [habitDay, setHabitDay] = useState("");
  const [settings, setSettings] = useState(false);
  const [assistantSettings, setAssistantSettings] = useState<HTMLDivElement | null>(null);
  const [wallpaperError, setWallpaperError] = useState("");
  const [progress, setProgress] = useState(false);
  const [fullGraph, setFullGraph] = useState(false);
  const [editing, setEditing] = useState<Task | "new" | null>(null);
  const [editorSection, setEditorSection] = useState<"Details" | "Schedule">("Details");
  const [assistantTask, setAssistantTask] = useState<Task | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("");
  const [taskTool, setTaskTool] = useState<"search" | "add" | null>(null);
  const [page, setPage] = useState(0);
  const [perPage, setPerPage] = useState(2);
  const rows = useRef<HTMLDivElement>(null);
  const busyTasks = useRef(new Set<string>());
  const [durationTask, setDurationTask] = useState<Task | null>(null);
  const { skin, mode, customBg, showDashboardWallpaper, update } = useTheme();
  const customVideo = showDashboardWallpaper && skin === "custom" && customBg?.type === "video" ? customBg.url : null;
  const hasWallpaper = showDashboardWallpaper && (isWallpaperSkin(skin) || (skin === "custom" && customBg !== null));
  const today = dayKey();
  const todaysTasks = dailyTasks.filter(task => task.scheduledDate && dayKey(new Date(task.scheduledDate)) === today);
  const habitsDue = weeklyTemplates.filter(task => task.repeatDays?.split(",").includes(String(new Date().getDay())))
    .filter(task => !todaysTasks.some(instance => instance.templateId === task.id));
  const pending = [...todaysTasks, ...habitsDue].filter(task => !task.isCompleted).sort((a, b) => {
    const timeOf = (task: Task) => localDateTime(task.plannedStartTime).slice(11) || "24:00";
    return timeOf(a).localeCompare(timeOf(b));
  });
  const xpToday = dayLogs.find(log => (log as typeof log & { dateKey?: string }).dateKey === today || dayKey(new Date(log.date)) === today)?.totalXP ?? 0;
  const level = levelProgress(user.xp);
  const analysisLogs = tab === "Analysis" ? [...dayLogs].sort((a, b) => +new Date(b.date) - +new Date(a.date)) : [];
  const weekStart = new Date();
  weekStart.setDate(weekStart.getDate() - 6);
  const priorWeekStart = new Date(weekStart);
  priorWeekStart.setDate(priorWeekStart.getDate() - 7);
  const [weekXP, priorWeekXP] = analysisLogs.reduce(([current, previous], log) => {
    const key = (log as typeof log & { dateKey?: string }).dateKey ?? dayKey(new Date(log.date));
    if (key > today || key < dayKey(priorWeekStart)) return [current, previous];
    return key >= dayKey(weekStart) ? [current + log.totalXP, previous] : [current, previous + log.totalXP];
  }, [0, 0]);
  const weekChange = weekXP - priorWeekXP;
  const xpSeries = trailingDays(buildDayMap(dayLogs), 7);
  const peakXP = Math.max(1, ...xpSeries);
  const xpLine = xpSeries.map((xp, index) => `${2 + 296 * index / 6},${82 - 74 * xp / peakXP}`).join(" ");
  const dateLabel = new Intl.DateTimeFormat(undefined, { weekday: "long", day: "numeric", month: "short" }).format(new Date());
  const openBacklog = backlogTasks.filter(task => !task.isCompleted).length;

  useEffect(() => {
    const list = rows.current;
    if (!list) return;
    const observer = new ResizeObserver(([entry]) => setPerPage(Math.max(1, Math.floor(entry.contentRect.height / 66))));
    observer.observe(list);
    return () => observer.disconnect();
  }, [settings, progress, tab]);

  useEffect(() => {
    if (!native) return;
    const listener = App.addListener("backButton", () => {
      const openDialog = document.querySelector<HTMLDialogElement>("dialog[open]");
      if (openDialog) openDialog.close();
      else if (fullGraph) setFullGraph(false);
      else if (editing) setEditing(null);
      else if (settings) setSettings(false);
      else if (progress) setProgress(false);
      else if (tab !== "Today") setTab("Today");
      else void App.minimizeApp();
    });
    return () => { void listener.then(handle => handle.remove()); };
  }, [editing, settings, progress, fullGraph, tab, native]);

  function navigate(next: Tab) {
    setFullGraph(false);
    if (next !== "Assistant") setAssistantTask(null);
    setSettings(false); setProgress(false); setError(""); setTab(next); setFilter(""); setPage(0);
  }

  function edit(task: Task | "new") {
    setError("");
    setEditorSection("Details");
    setEditing(task);
  }

  function uploadWallpaper(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setWallpaperError("");
    if (!file.type.startsWith("image/") || file.size > 2_500_000) {
      setWallpaperError("Choose an image under 2.5 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => setWallpaperError("Could not read this image.");
    reader.onload = async () => {
      const url = String(reader.result);
      const image = new Image();
      image.src = url;
      try {
        await image.decode();
        update({ skin: "custom", showDashboardWallpaper: true, customBg: { type: "image", url, persist: true } });
      } catch {
        setWallpaperError("This image format could not be opened.");
      }
    };
    reader.readAsDataURL(file);
  }

  function runLocal(command: string): string | null {
    const match = tabs.find(({ name }) => command === "open " + name.toLowerCase());
    if (match) { navigate(match.name); return `Opened ${match.name}.`; }
    const focus = command.match(/^start(?: a)? (?:(\d{1,3})[- ]minutes?[- ])?focus(?: session)?$/) ??
      command.match(/^start (?:a )?focus(?: session)? for (\d{1,3}) minutes?$/);
    if (focus) {
      const minutes = Number(focus[1] ?? 25);
      if (minutes < 1 || minutes > 180) return "Choose a focus session of 1 to 180 minutes.";
      navigate("Focus");
      window.dispatchEvent(new CustomEvent("gitgud:start-focus", { detail: minutes }));
      return `Started a ${minutes}-minute focus session.`;
    }
    if (command === "use dark mode" || command === "use light mode") {
      update({ mode: command === "use dark mode" ? "dark" : "light" });
      return `Set appearance to ${command === "use dark mode" ? "dark" : "light"}.`;
    }
    const theme = command.match(/^use (aurora|terminal|zen|wallpaper [1-4])$/)?.[1];
    if (theme) {
      update({ skin: theme.replace(" ", "") as typeof skin, showDashboardWallpaper: theme.startsWith("wallpaper") });
      return `Set appearance to ${theme}.`;
    }
    if (command === "pause music" && native) {
      window.dispatchEvent(new Event("gitgud:pause-music"));
      return "Sent the pause command to the player.";
    }
    return null;
  }

  async function toggleTask(task: Task, undo = false, durationMet?: boolean) {
    if (busyTasks.current.has(task.id)) return;
    if (durationMet === undefined && !undo && !task.isCompleted && task.allocatedDuration) {
      setDurationTask(task);
      return;
    }
    busyTasks.current.add(task.id);
    setError("");
    try {
      const result = task.isCompleted || undo ? await uncompleteTask(task.id) : await completeTask({ taskId: task.id, durationMet });
      if (!result?.success) setError("This change could not be applied. Check sync status.");
    } catch { setError("This change could not be saved on this device."); }
    finally { busyTasks.current.delete(task.id); }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const task = typeof editing === "object" ? editing : null;
    const type = task?.type ?? (tab === "Tasks" && section === "Backlog" ? "BACKLOG" : "DAILY");
    const title = String(values.get("title")).trim();
    if (!title) {
      setEditorSection("Details");
      setError("Enter a task title.");
      return;
    }
    setError("");
    try {
      function getDate(name: string) {
        const value = String(values.get(name) ?? "");
        return value ? new Date(name === "scheduledDate" ? value + "T12:00" : value).toISOString() : null;
      }
      const repeatDays = values.getAll("repeatDays").join(",");
      if (type === "WEEKLY" && !repeatDays) {
        setEditorSection("Schedule");
        setError("Select at least one repeat day.");
        return;
      }
      const scheduleChanged = !task || values.get("scheduledDate") !== localDateTime(task.scheduledDate).slice(0, 10);
      const deadlineChanged = !task || values.get("deadline") !== localDateTime(task.deadlineTime);
      const fields = { title, venue: String(values.get("venue") ?? "").trim() || null, tier: String(values.get("tier")), type,
        frequency: Number(values.get("frequency")),
        allocatedDuration: Number(values.get("duration")) || null,
        ...(deadlineChanged && { deadlineTime: getDate("deadline") }),
        ...(type === "WEEKLY" && { repeatDays }),
        ...(type === "DAILY" && scheduleChanged && { scheduledDate: getDate("scheduledDate") }),
      };
      const result = task ? await updateTask({ ...fields, taskId: task.id }) : await createTask(fields);
      if (!result?.success) throw new Error();
      setEditing(null);
    } catch { setError("Could not save this task."); }
  }

  async function addListItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const title = String(values.get("name") ?? "").trim();
    if (!title) return;
    try {
      const record = section === "Habits" ? { title, type: "WEEKLY", repeatDays: "0,1,2,3,4,5,6" } : { title, type: "BACKLOG" };
      const venue = String(values.get("venue") ?? "").trim() || null;
      if (!(await createTask({ ...record, venue }))?.success) throw new Error();
      form.reset();
    } catch { setError("Could not save this task."); }
  }

  const items = (tab === "Today" ? pending : section === "Habits" ? weeklyTemplates
    .filter(task => habitDay === "" || habitWeekdays(task.repeatDays).includes(Number(habitDay)))
    .sort(compareHabitSchedule) :
    section === "Backlog" ? backlogTasks : dailyTasks)
    .filter(task => task.title.toLowerCase().includes(filter.trim().toLowerCase()));
  const pages = Math.max(1, Math.ceil(items.length / perPage));
  const current = Math.min(page, pages - 1);

  return <main className="mobile-dashboard field-workspace text-ink" data-native={native || undefined} data-wallpaper={hasWallpaper || undefined}>
    {customVideo && <video aria-hidden="true" src={customVideo} autoPlay muted loop playsInline poster="/wallpaper1.jpg" className="mobile-wallpaper-video" />}
    <header className="mobile-top">
      <button className="mobile-wordmark" onClick={() => navigate("Today")}><span className="mobile-mark" aria-hidden="true" />Git<span>Gud</span></button>
      <div className="ml-auto flex items-center gap-2">
        <SyncStatusBadge userId={user.id} inline />
        <button className="mobile-avatar grid size-11 place-items-center font-bold" aria-label="Account and appearance"
          onClick={() => { setSettings(true); setProgress(false); }}>
          {(user.name || user.username || "G").slice(0, 1).toUpperCase()}
        </button>
      </div>
    </header>
    <section className="mobile-screen" data-view={settings ? "settings" : progress ? "progress" : tab.toLowerCase()} aria-label={settings ? "Settings" : progress ? "Progress" : tab}>
      {settings || progress ? <>
        <button className={control + " self-start flex items-center gap-2"} onClick={() => { setSettings(false); setProgress(false); }}><ArrowLeft size={16} /> Back</button>
        <h1 className="text-2xl font-bold">{settings ? "Settings" : "Progress"}</h1>
        {settings ? <>
          <label className="grid gap-2 text-sm">Theme<select className={control} value={skin} onChange={e => {
            const nextSkin = e.target.value as typeof skin;
            update({ skin: nextSkin, showDashboardWallpaper: isWallpaperSkin(nextSkin) || nextSkin === "custom" });
          }}>
            {Object.entries(SKIN_INFO).map(([id, info]) => <option key={id} value={id}>{id === "custom" ? "Custom wallpaper" : info.label}</option>)}
          </select></label>
          <label className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" checked={showDashboardWallpaper}
            onChange={event => update({ showDashboardWallpaper: event.target.checked })} /> Show wallpaper</label>
          <label className={control + " relative grid place-items-center focus-within:outline focus-within:outline-acc"}>
            Upload wallpaper
            <input className="absolute inset-0 h-full w-full cursor-pointer opacity-0" aria-label="Upload wallpaper"
              type="file" accept="image/*" onChange={uploadWallpaper} />
          </label>
          {wallpaperError && <p role="alert" className="glass r-md p-2 text-sm text-rosy">{wallpaperError}</p>}
          <button className={control} onClick={() => update({ mode: mode === "light" ? "dark" : "light" })}>{mode === "light" ? "Use dark mode" : "Use light mode"}</button>
          <h2 className="font-bold">Assistant settings</h2>
          <div ref={setAssistantSettings} />
          <button className={control} onClick={() => onSignOut ? onSignOut() : void signOut()}>Sign out</button>
        </> : <div className="mobile-brief p-5 grid gap-3">
          <p className="text-sm text-ink2">{rankForLevel(level.level).title}</p>
          <p className="mobile-display text-4xl">Level {level.level}</p>
          <progress className="mobile-xp-bar" value={level.percent} max={100} aria-label="Progress to next level" />
          <p>{user.xp} lifetime XP · {level.remaining} XP to next level</p>
          <p>{user.streakDays} day streak · {user.coins} coins</p>
        </div>}
      </> : tab === "Today" || tab === "Tasks" ? <>
        <div className="mobile-page-title field-mobile-title flex items-end justify-between gap-2">
          <div>
            {tab === "Today" && <p className="mobile-date">{dateLabel}</p>}
            <h1 className="mobile-display">{tab}</h1>
          </div>
          {tab === "Today" && <button className={primary + " flex items-center gap-1"} onClick={() => edit("new")}><Plus size={16} /> New quest</button>}
        </div>
        {tab === "Today" ? <>
          <dl className="field-today-metrics">
            <div><dt>XP today</dt><dd>+{xpToday.toLocaleString()}</dd></div>
            <div><dt>Day streak</dt><dd>{user.streakDays}</dd></div>
          </dl>
          <div className="mobile-quick" aria-label="Quick actions">
            <button onClick={() => navigate("Focus")}><Headphones size={18} aria-hidden="true" />Focus session</button>
            <button onClick={() => { setSection("Backlog"); navigate("Tasks"); }}><ListTodo size={18} aria-hidden="true" />Backlog <span>{openBacklog}</span></button>
          </div>
        </> : <>
          <div className="mobile-segments grid grid-cols-3" aria-label="Task lists">
            {(["Quests", "Habits", "Backlog"] as const).map(group =>
              <button key={group} className={control + (section === group ? " text-acc" : "")} aria-pressed={section === group}
                onClick={() => { setSection(group); setPage(0); }}>{group}</button>)}
          </div>
          <div className="flex gap-2">
            <button className={control} onClick={() => setTaskTool(taskTool === "search" ? null : "search")}>Search</button>
            {<button className={control} onClick={() => section === "Quests" ? edit("new") : setTaskTool(taskTool === "add" ? null : "add")}>Add {section === "Habits" ? "habit" : section === "Quests" ? "quest" : "backlog"}</button>}
          </div>
          {taskTool === "search" && <label className="mobile-search">
            <Search size={17} aria-hidden="true" />
            <input type="search" placeholder="Find a task" aria-label="Find a task" value={filter} onChange={e => { setFilter(e.target.value); setPage(0); }} />
          </label>}
          {section === "Habits" && <select className={control} aria-label="Habit weekday" value={habitDay}
            onChange={event => { setHabitDay(event.target.value); setPage(0); }}>
            <option value="">All weekdays</option>
            {weekdayOrder.map(day => <option key={day} value={day}>{habitWeekdayLabel(String(day))}</option>)}
          </select>}
          {section !== "Quests" && taskTool === "add" && <form className="grid grid-cols-[1fr_auto] gap-2" onSubmit={addListItem}>
            <input className={control + " min-w-0 flex-1"} name="name" aria-label="New task title" placeholder={section === "Habits" ? "New daily habit" : "New backlog item"} required maxLength={120} />
            <button className={primary}>Add</button>
            <input className={control + " col-span-2 min-w-0"} name="venue" aria-label="New task venue" placeholder="Venue (optional)" maxLength={200} />
          </form>}
        </>}
        <div className="mobile-section-title field-queue-title"><h2>{tab === "Today" ? "Up next" : section}</h2><span>{items.length}</span></div>
        {error && <p role="alert" className="text-sm text-rosy">{error}</p>}
        <div ref={rows} className="field-mobile-queue flex-1 min-h-0 overflow-hidden grid content-start gap-2">
          {items.length === 0 && <div className={`mobile-empty${tab === "Today" ? " field-workspace-empty" : ""}`}>
            {tab === "Today" ? <Mascot pose="rest" /> : <CircleCheck size={25} aria-hidden="true" />}
            <div><strong>{filter ? "No matches" : tab === "Today" ? "You’re all caught up" : `No ${section.toLowerCase()} yet`}</strong>
              <p>{filter ? "Try another search." : tab === "Today" ? "Nothing due today." : section === "Quests" ? "Add a quest to make a plan." : "Add an item above when you’re ready."}</p></div>
          </div>}
          {items.slice(current * perPage, (current + 1) * perPage).map(task => <article key={task.id} className="mobile-task flex min-w-0 items-center gap-2 h-[58px] px-2.5" data-task-id={task.id}>
            <button className="mobile-task-check grid size-11 shrink-0 place-items-center" aria-pressed={task.isCompleted} aria-label={task.isCompleted ? "Undo completion" : `Log completion ${(task.completedFrequency ?? 0) + 1}`}
              onClick={() => void toggleTask(task)}><Check size={17} aria-hidden="true" /></button>
            <button className="min-w-0 flex-1 text-left" onClick={() => edit(task)}>
              <span className="block truncate text-sm font-semibold">{task.title}</span>
              <span className="flex items-center text-xs text-ink2 gap-2"><span className="mobile-tier" data-tier={task.tier}>Tier {task.tier}</span>{task.venue && <span className="truncate">{task.venue}</span>}{(task.frequency ?? 1) > 1 && <span>{task.completedFrequency ?? 0}/{task.frequency}</span>}</span>
              {(task.repeatDays || (task.plannedStartTime && task.plannedEndTime)) && <span className="block truncate text-xs text-ink2">
                {habitWeekdayLabel(task.repeatDays)}
                {task.repeatDays && task.plannedStartTime && task.plannedEndTime ? ", " : ""}
                {task.plannedStartTime && task.plannedEndTime &&
                  `${localDateTime(task.plannedStartTime).slice(11)}–${localDateTime(task.plannedEndTime).slice(11)}`}
              </span>}
            </button>
            {!task.isCompleted && task.completedFrequency > 0 && <button className="chip r-md min-h-11 px-2 text-xs"
              aria-label={`Undo completion ${task.completedFrequency}`} onClick={() => void toggleTask(task, true)}>Undo</button>}
            {"_pendingLocal" in task && task._pendingLocal === true && <span className="text-xs text-hab">Pending sync</span>}
          </article>)}
        </div>
        {pages > 1 && <div className="flex justify-between items-center gap-2 text-sm">
          <button aria-label="Previous page" className={control} disabled={current === 0} onClick={() => setPage(current - 1)}><ChevronLeft size={18} /></button>
          <span>{current + 1} / {pages}</span>
          <button aria-label="Next page" className={control} disabled={current + 1 === pages} onClick={() => setPage(current + 1)}><ChevronRight size={18} /></button>
        </div>}
      </> : tab === "Analysis" ? <>
        <h1 className="mobile-display">Analysis</h1>
        <section className="mobile-brief analysis-xp" aria-labelledby="xp-title">
          <div className="analysis-heading">
            <div className="field-xp-heading">
              <Mascot pose="firefly" />
              <div><h2 id="xp-title">XP earned</h2><p>Last 7 days</p></div>
            </div>
            <button className={control} onClick={() => setFullGraph(true)}>View history</button>
          </div>
          <div className="analysis-total"><strong>{weekXP.toLocaleString()} XP</strong>
            <span>{weekChange >= 0 ? "+" : ""}{weekChange} vs. previous week</span></div>
          <svg role="img" aria-label={`Daily XP: ${xpSeries.join(", ")}`} viewBox="0 0 300 90" preserveAspectRatio="none">
            <path d="M0 24H300 M0 52H300 M0 82H300" fill="none" stroke="var(--line)" vectorEffect="non-scaling-stroke" />
            <polyline points={xpLine} fill="none" stroke="var(--field-reward)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
          </svg>
          <div className="analysis-axis"><span>6 days ago</span><span>Today</span></div>
          <div className="analysis-level">
            <div><strong>Level {level.level}</strong><span>{rankForLevel(level.level).title}</span></div>
            <progress className="mobile-xp-bar" value={level.percent} max={100} aria-label="Progress to next level" />
            <div><span>{user.xp.toLocaleString()} lifetime XP</span><span>{level.remaining.toLocaleString()} XP to next level</span></div>
          </div>
        </section>
        <ActivityChart dayLogs={dayLogs} streak={user.streakDays} coins={user.coins} />
        {fullGraph && <FullPerformanceGraph dayLogs={analysisLogs} onClose={() => setFullGraph(false)} />}
      </> : tab === "Fam" ? <div className="min-h-0 flex-1"><FamPageClient compact summary={famSummary} currentUserId={user.id} onNavDash={() => navigate("Today")} /></div>
        : null}
      <div hidden={tab !== "Assistant" || settings || progress} className="flex-1 min-h-0">
        <VoiceAssistantDock key={user.id} settingsContainer={assistantSettings} userId={user.id} activeScreen={assistantTask ? "task" : tab.toLowerCase()}
          selectedTask={assistantTask} visible={tab === "Assistant" && !settings && !progress} embedded runLocal={runLocal}
          onWake={() => navigate("Assistant")} />
      </div>
      <Focus native={native} visible={tab === "Focus" && !settings && !progress} />
    </section>
    <nav className="mobile-nav" aria-label="GitGud tabs">
      {tabs.map(({ name, Icon }) => <button key={name} aria-current={!settings && !progress && tab === name ? "page" : undefined}
        onClick={() => navigate(name)} className="mobile-tab"><span className="mobile-tab-icon"><Icon size={19} aria-hidden="true" /></span><span>{name}</span></button>)}
    </nav>
    {durationTask && <div className="mobile-edit" role="dialog" aria-modal="true" aria-label="Confirm task duration">
      <div className="mobile-editor glass r-xl p-4 grid gap-3">
        <strong>{durationTask.title}</strong>
        <p>Did you spend at least {durationTask.allocatedDuration} minutes on this task?</p>
        <button className={primary} onClick={() => { setDurationTask(null); void toggleTask(durationTask, false, true); }}>Yes, complete</button>
        <button className={control} onClick={() => { setDurationTask(null); void toggleTask(durationTask, false, false); }}>Complete without bonus</button>
        <button className={control} onClick={() => setDurationTask(null)}>Cancel</button>
      </div>
    </div>}
    {editing && <div className="mobile-edit" role="dialog" aria-modal="true" aria-label="Edit task">
      <form className="mobile-editor glass r-xl p-4 grid gap-3" onSubmit={save}>
        <h2 className="font-display text-xl font-bold">{editing === "new" ? "New quest" : "Edit task"}</h2>
        {error && <p role="alert" className="text-sm text-rosy">{error}</p>}
        <div className="grid grid-cols-2 gap-2">
          {(["Details", "Schedule"] as const).map(name => <button key={name} type="button" className={control}
            aria-pressed={editorSection === name} onClick={() => setEditorSection(name)}>{name}</button>)}
        </div>
        <div className={editorSection === "Details" ? "grid gap-3" : "hidden"}>
        <label className="grid gap-1 text-sm">Title<input className={control} name="title" defaultValue={editing === "new" ? "" : editing.title} required={editorSection === "Details"} maxLength={120} /></label>
        <label className="grid gap-1 text-sm">Venue (optional)<input className={control} name="venue" defaultValue={editing === "new" ? "" : editing.venue ?? ""} maxLength={200} /></label>
        <div className="grid grid-cols-2 gap-2">
          <label className="grid gap-1 text-sm">Tier<select className={control} name="tier" defaultValue={editing === "new" ? "C" : editing.tier}>
            {Object.keys(TaskTier).map(tier => <option key={tier}>{tier}</option>)}
          </select></label>
          <label className="grid gap-1 text-sm">Repetitions<input className={control + " min-w-0"} name="frequency" type="number" min={1} max={50}
            defaultValue={editing === "new" ? 1 : editing.frequency ?? 1} required /></label>
        </div>
        </div>
        <div className={editorSection === "Schedule" ? "grid gap-2" : "hidden"}>
          {(editing === "new" || editing.type === "DAILY") && <label className="grid gap-1 text-sm">Scheduled day
            <input className={control + " min-w-0"} name="scheduledDate" type="date" defaultValue={editing === "new" ? today : localDateTime(editing.scheduledDate).slice(0, 10)} />
          </label>}
          {editing !== "new" && editing.type === "WEEKLY" && <fieldset>
            <legend className="text-sm">Repeat days</legend>
            <div className="grid grid-cols-4 gap-1">
              {weekdays.map((name, index) => <label key={name} className="flex min-h-11 items-center gap-1 text-xs">
                <input type="checkbox" name="repeatDays" value={index} defaultChecked={editing.repeatDays?.split(",").includes(String(index))} />{name}
              </label>)}
            </div>
          </fieldset>}
          <label className="grid gap-1 text-sm">Deadline<input className={control + " min-w-0"} name="deadline" type="datetime-local"
            defaultValue={editing === "new" ? "" : localDateTime(editing.deadlineTime)} /></label>
          <label className="grid gap-1 text-sm">Duration in minutes<input className={control + " min-w-0"} name="duration" type="number" min={1} max={1440}
            defaultValue={editing === "new" ? "" : editing.allocatedDuration ?? ""} /></label>
        </div>
        <div className="flex flex-wrap gap-2 justify-end">
          {editing !== "new" && <button type="button" className={control}
            onClick={() => { setAssistantTask(editing); setEditing(null); navigate("Assistant"); }}>Ask assistant</button>}
          {editing !== "new" && <button type="button" className={control + " mr-auto text-rosy"}
            onClick={async () => {
              if (!window.confirm(`Delete “${editing.title}”?`)) return;
              try { if (!(await deleteTask(editing.id))?.success) throw new Error(); setEditing(null); }
              catch { setError("Could not delete this task."); }
            }}>Delete</button>}
          <button type="button" className={control} onClick={() => setEditing(null)}>Cancel</button>
          <button className={primary}>Save</button>
        </div>
      </form>
    </div>}
  </main>;
}
