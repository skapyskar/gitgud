import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, Pause, Play, RotateCcw } from "lucide-react";
import { LocalNotifications } from "@capacitor/local-notifications";
import AudioDock from "../src/app/dashboard/components/AudioDock";
import { Playback } from "./Playback";
import ThemeArtwork from "../src/app/components/ThemeArtwork";
import { adjustFocusSession, normalizeFocusSession } from "../src/lib/assistant/focusSession";
import { focusEndCuePlan, scheduleFocusEndCue } from "../src/lib/assistant/focusEndCue";

const FOCUS_SESSION_KEY = "gitgud-focus-session-v1";
const FOCUS_END_NOTIFICATION_KEY = "gitgud-focus-end-notification-v1";
const ROUTINE_FOCUS_END_CUE_KEY = "gitgud-routine-focus-end-cue-v1";
const FOCUS_END_NOTIFICATION_ID = 2_000_000_001;
type FocusTask = { id: string; title: string };

function loadFocusSession() {
  if (typeof window === "undefined") return { durationSeconds: 25 * 60, remainingSeconds: 25 * 60, endsAt: null, paused: false };
  try {
    const saved = localStorage.getItem(FOCUS_SESSION_KEY);
    const session = saved ? normalizeFocusSession(JSON.parse(saved)) : null;
    if (session) return session;
    if (saved) localStorage.removeItem(FOCUS_SESSION_KEY);
  } catch { /* Storage may be disabled by the browser or device policy. */ }
  return { durationSeconds: 25 * 60, remainingSeconds: 25 * 60, endsAt: null, paused: false };
}

export function Focus({ visible, native, userId, tasks = [] }: { visible: boolean; native: boolean; userId?: string; tasks?: FocusTask[] }) {
  const [view, setView] = useState<"Timer" | "Audio">("Timer");
  const [initialSession] = useState(loadFocusSession);
  const [endsAt, setEndsAt] = useState<number | null>(initialSession.endsAt);
  const [seconds, setSeconds] = useState(initialSession.remainingSeconds);
  const [duration, setDuration] = useState(initialSession.durationSeconds);
  const [paused, setPaused] = useState(initialSession.paused);
  const [taskId, setTaskId] = useState<string | null>(initialSession.taskId ?? null);
  const [taskTitle, setTaskTitle] = useState<string | null>(initialSession.taskTitle ?? null);
  const [companionLine, setCompanionLine] = useState("");
  const [focusEndNotification, setFocusEndNotification] = useState(() => {
    try { return typeof window !== "undefined" && localStorage.getItem(FOCUS_END_NOTIFICATION_KEY) === "true"; }
    catch { return false; }
  });
  const [routineCueEnabled, setRoutineCueEnabled] = useState(() => {
    try { return typeof window !== "undefined" && localStorage.getItem(ROUTINE_FOCUS_END_CUE_KEY) === "true"; }
    catch { return false; }
  });
  const [notificationMessage, setNotificationMessage] = useState("");
  const notificationRevision = useRef(0);
  const notificationQueue = useRef<Promise<void>>(Promise.resolve());
  const completedSessionRef = useRef<number | null>(null);

  const reportFocusStarted = useCallback((endsAt: number) => {
    if (!native || !userId) return;
    const eventKey = `FOCUS_STARTED:${FOCUS_SESSION_KEY}:${Math.floor(endsAt / 1000)}`;
    void fetch("/api/assistant/rules/events", { method: "POST", headers: {
      "Content-Type": "application/json", "X-GitGud-Account": userId,
    }, body: JSON.stringify({ triggerType: "FOCUS_STARTED", eventKey, occurredAt: new Date().toISOString() }) })
      .then(response => response.json()).then(data => {
        if (Array.isArray(data?.notifications)) return import("../src/lib/assistant/ruleDevice").then(({ deliverRuleNotices }) => deliverRuleNotices(data.notifications, userId));
      }).catch(() => {});
  }, [native, userId]);

  useEffect(() => {
    try { localStorage.setItem(FOCUS_SESSION_KEY, JSON.stringify({ durationSeconds: duration, remainingSeconds: seconds, endsAt, paused, taskId, taskTitle })); }
    catch { /* The timer remains usable for this process if device storage is unavailable. */ }
  }, [duration, seconds, endsAt, paused, taskId, taskTitle]);

  useEffect(() => {
    if (!native) return;
    const revisionRef = notificationRevision;
    const revision = ++revisionRef.current;
    const synchronize = async () => {
      try {
        const plan = focusEndCuePlan({ enabled: focusEndNotification || routineCueEnabled, endsAt });
        if (plan.action === "cancel") {
          await LocalNotifications.cancel({ notifications: [{ id: FOCUS_END_NOTIFICATION_ID }] });
          setNotificationMessage("");
          return;
        }
        const permission = await LocalNotifications.checkPermissions();
        if (permission.display !== "granted") {
          await LocalNotifications.cancel({ notifications: [{ id: FOCUS_END_NOTIFICATION_ID }] });
          setNotificationMessage("Focus-end notification permission is off. Enable it in Android settings to receive the cue.");
          return;
        }
        await LocalNotifications.cancel({ notifications: [{ id: FOCUS_END_NOTIFICATION_ID }] });
        await LocalNotifications.schedule({ notifications: [{
          id: FOCUS_END_NOTIFICATION_ID,
          title: "Focus session complete",
          body: "Nice work. Take a short break before your next session.",
          schedule: { at: plan.at },
          autoCancel: true,
        }] });
        if (revision !== revisionRef.current) {
          await LocalNotifications.cancel({ notifications: [{ id: FOCUS_END_NOTIFICATION_ID }] });
        } else {
          setNotificationMessage("");
        }
      } catch {
        if (revision === revisionRef.current) setNotificationMessage("Android could not schedule this cue. Check notification access and battery settings.");
      }
    };
    notificationQueue.current = notificationQueue.current.catch(() => {}).then(async () => {
      if (revision === revisionRef.current) await synchronize();
    });
    return () => { revisionRef.current++; };
  }, [native, focusEndNotification, routineCueEnabled, endsAt]);

  async function toggleFocusEndNotification() {
    if (!native) return;
    if (focusEndNotification || routineCueEnabled) {
      setFocusEndNotification(false);
      setRoutineCueEnabled(false);
      try { localStorage.setItem(FOCUS_END_NOTIFICATION_KEY, "false"); } catch { /* Keep the in-memory preference for this run. */ }
      try { localStorage.removeItem(ROUTINE_FOCUS_END_CUE_KEY); } catch { /* The in-memory cue is disabled for this run. */ }
      setNotificationMessage("");
      return;
    }
    try {
      let permission = await LocalNotifications.checkPermissions();
      if (permission.display !== "granted") permission = await LocalNotifications.requestPermissions();
      if (permission.display !== "granted") {
        setNotificationMessage("Allow notifications in Android settings to turn on the focus-end cue.");
        return;
      }
      setFocusEndNotification(true);
      try { localStorage.setItem(FOCUS_END_NOTIFICATION_KEY, "true"); } catch { /* The preference remains active for this run. */ }
      setNotificationMessage("");
    } catch {
      setNotificationMessage("Could not check notification access. Try again from Android settings.");
    }
  }

  useEffect(() => {
    if (!companionLine) return;
    const timeout = window.setTimeout(() => setCompanionLine(""), 2600);
    return () => window.clearTimeout(timeout);
  }, [companionLine]);

  useEffect(() => {
    if (!endsAt) return;
    const update = () => {
      const remaining = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
      setSeconds(remaining);
      if (!remaining) {
        if (completedSessionRef.current !== endsAt) {
          completedSessionRef.current = endsAt;
          window.dispatchEvent(new CustomEvent("gitgud:focus-session-completed", { detail: { taskId } }));
        }
        setEndsAt(null);
        setRoutineCueEnabled(false);
        try { localStorage.removeItem(ROUTINE_FOCUS_END_CUE_KEY); } catch { /* The notification may already be delivered. */ }
        if (userId && native) {
          const eventKey = `FOCUS_ENDED:${FOCUS_SESSION_KEY}:${Math.floor(endsAt / 1000)}`;
          void fetch("/api/assistant/rules/events", { method: "POST", headers: {
            "Content-Type": "application/json", "X-GitGud-Account": userId,
          }, body: JSON.stringify({ triggerType: "FOCUS_ENDED", eventKey, occurredAt: new Date(endsAt).toISOString() }) })
            .then(response => response.json()).then(data => {
              if (Array.isArray(data?.notifications)) return import("../src/lib/assistant/ruleDevice").then(({ deliverRuleNotices }) => deliverRuleNotices(data.notifications, userId));
            }).catch(() => {});
        }
      }
    };
    update();
    const timer = window.setInterval(update, 1000);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [endsAt, native, taskId, userId]);

  useEffect(() => {
    const start = (event: Event) => {
      const detail = (event as CustomEvent<number | { minutes?: number; taskId?: string | null; taskTitle?: string | null; handled?: boolean; state?: { state: "running"; remainingSeconds: number; durationSeconds: number; taskId: string | null; taskTitle: string | null } }>).detail;
      const request = typeof detail === "number" ? { minutes: detail } : detail ?? {};
      const requestedDuration = Number(request.minutes ?? 25) * 60;
      if (endsAt || paused) {
        if (typeof detail !== "number") detail.handled = false;
        return;
      }
      setRoutineCueEnabled(false);
      try { localStorage.removeItem(ROUTINE_FOCUS_END_CUE_KEY); } catch { /* Clear the old session-only cue in memory below. */ }
      if (!Number.isSafeInteger(requestedDuration) || requestedDuration < 60 || requestedDuration > 180 * 60) {
        if (typeof detail !== "number") detail.handled = false;
        return;
      }
      setView("Timer");
      setDuration(requestedDuration);
      setSeconds(requestedDuration);
      setPaused(false);
      if (request.taskId !== undefined) setTaskId(request.taskId);
      if (request.taskTitle !== undefined) setTaskTitle(request.taskTitle);
      const nextEndsAt = Date.now() + requestedDuration * 1000;
      setEndsAt(nextEndsAt);
      if (typeof detail !== "number") {
        detail.handled = true;
        detail.state = { state: "running", remainingSeconds: requestedDuration, durationSeconds: requestedDuration,
          taskId: request.taskId ?? null, taskTitle: request.taskTitle ?? null };
      }
      reportFocusStarted(nextEndsAt);
    };
    const control = (event: Event) => {
      const detail = (event as CustomEvent<{ action: "pause" | "resume" | "stop" | "adjust"; seconds?: number; appliedSeconds?: number; previousDurationSeconds?: number; handled: boolean; state?: { state: "running" | "paused" | "idle"; remainingSeconds: number; durationSeconds: number; taskId: string | null; taskTitle: string | null } }>).detail;
      let snapshotDuration = duration;
      let snapshotRemaining = endsAt ? Math.max(0, Math.ceil((endsAt - Date.now()) / 1000)) : seconds;
      if (detail.action === "pause" && endsAt) {
        setSeconds(Math.max(0, Math.ceil((endsAt - Date.now()) / 1000)));
        snapshotRemaining = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
        setEndsAt(null);
        setPaused(true);
        detail.handled = true;
      } else if (detail.action === "resume" && !endsAt && paused && seconds > 0) {
        setEndsAt(Date.now() + seconds * 1000);
        snapshotRemaining = seconds;
        setPaused(false);
        detail.handled = true;
      } else if (detail.action === "stop" && (endsAt || paused || seconds < duration)) {
        setEndsAt(null);
        setSeconds(duration);
        snapshotRemaining = duration;
        setPaused(false);
        setRoutineCueEnabled(false);
        try { localStorage.removeItem(ROUTINE_FOCUS_END_CUE_KEY); } catch { /* The current session is stopped. */ }
        detail.handled = true;
      } else if (detail.action === "adjust" && (endsAt || paused) && Number.isSafeInteger(detail.seconds)) {
        const adjusted = adjustFocusSession({ durationSeconds: duration, remainingSeconds: seconds, endsAt, paused }, Number(detail.seconds));
        if (adjusted) {
          setDuration(adjusted.durationSeconds);
          setSeconds(adjusted.remainingSeconds);
          setEndsAt(adjusted.endsAt);
          setPaused(adjusted.paused);
          detail.appliedSeconds = adjusted.durationSeconds - duration;
          detail.previousDurationSeconds = duration;
          snapshotDuration = adjusted.durationSeconds;
          snapshotRemaining = adjusted.remainingSeconds;
          detail.handled = true;
        }
      }
      if (detail.handled) {
        const state = detail.action === "stop" ? "idle" : detail.action === "pause" ? "paused" : detail.action === "resume" ? "running" : endsAt ? "running" : paused ? "paused" : "idle";
        detail.state = { state, remainingSeconds: snapshotRemaining, durationSeconds: snapshotDuration, taskId, taskTitle };
      }
    };
    const status = (event: Event) => {
      const detail = (event as CustomEvent<{ handled: boolean; state: "running" | "paused" | "complete" | "idle"; remainingSeconds: number; durationSeconds?: number; taskId?: string | null; taskTitle?: string | null; snapshot?: { state: "running" | "paused" | "complete" | "idle"; remainingSeconds: number; durationSeconds: number; taskId: string | null; taskTitle: string | null } }>).detail;
      const remainingSeconds = endsAt ? Math.max(0, Math.ceil((endsAt - Date.now()) / 1000)) : seconds;
      const state = endsAt && remainingSeconds > 0 ? "running" as const : paused && remainingSeconds > 0 ? "paused" as const :
        remainingSeconds === 0 && seconds === 0 ? "complete" as const : "idle" as const;
      detail.state = state;
      detail.remainingSeconds = remainingSeconds;
      detail.durationSeconds = duration;
      detail.taskId = taskId;
      detail.taskTitle = taskTitle;
      detail.snapshot = { state, remainingSeconds, durationSeconds: duration, taskId, taskTitle };
      detail.handled = true;
    };
    const breakCue = (event: Event) => {
      const detail = (event as CustomEvent<{ handled: boolean; execute?: () => Promise<{ ok: boolean; message: string }> }>).detail;
      if (!native || !endsAt || paused || endsAt <= Date.now()) {
        detail.handled = false;
        return;
      }
      detail.handled = true;
      detail.execute = async () => scheduleFocusEndCue({
        endsAt,
        permission: async () => {
          let permission = await LocalNotifications.checkPermissions();
          if (permission.display !== "granted") permission = await LocalNotifications.requestPermissions();
          return permission.display === "granted";
        },
        schedule: async at => {
          await notificationQueue.current.catch(() => {});
          await LocalNotifications.cancel({ notifications: [{ id: FOCUS_END_NOTIFICATION_ID }] });
          await LocalNotifications.schedule({ notifications: [{ id: FOCUS_END_NOTIFICATION_ID,
            title: "Focus session complete", body: "Nice work. Take a short break before your next session.",
            schedule: { at }, autoCancel: true }] });
          setRoutineCueEnabled(true);
          try { localStorage.setItem(ROUTINE_FOCUS_END_CUE_KEY, "true"); } catch { /* Device scheduling remains confirmed for this session. */ }
          setNotificationMessage("");
        },
      });
    };
    window.addEventListener("gitgud:start-focus", start);
    window.addEventListener("gitgud:focus-control", control);
    window.addEventListener("gitgud:focus-status", status);
    window.addEventListener("gitgud:schedule-focus-break-cue", breakCue);
    return () => {
      window.removeEventListener("gitgud:start-focus", start);
      window.removeEventListener("gitgud:focus-control", control);
      window.removeEventListener("gitgud:focus-status", status);
      window.removeEventListener("gitgud:schedule-focus-break-cue", breakCue);
    };
  }, [duration, endsAt, native, paused, seconds, taskId, taskTitle, reportFocusStarted]);

  const running = !!endsAt && seconds > 0;
  return <div className={visible ? "min-h-0 flex flex-1 flex-col gap-3 overflow-auto" : "min-h-0 shrink-0"}>
    {visible && <>
    <div className="flex flex-col gap-3">
      <h1 className="mobile-display">Focus</h1>
      <div className="mobile-segments grid grid-cols-2">
        {(["Timer", "Audio"] as const).map(name => <button key={name} aria-pressed={view === name}
          className="chip r-md min-h-11 text-sm font-semibold"
          onClick={() => setView(name)}>{name}</button>)}
      </div>
      {view === "Timer" && <div className="field-focus-content grid gap-3 text-center">
        <div className="field-focus-stage" data-focus-state={running ? "running" : seconds === 0 ? "complete" : "ready"}>
          <ThemeArtwork role="focus-skar" alt="Tock and Skar settling into a focus session" interactive onReaction={setCompanionLine} />
          <div className="mobile-timer">
            <svg viewBox="0 0 160 160" aria-hidden="true">
              <circle cx="80" cy="80" r="73" />
              <circle cx="80" cy="80" r="73" pathLength="100" strokeDasharray={`${100 * seconds / duration} 100`} />
            </svg>
            <div>
              <p className="font-display tabular-nums text-4xl font-extrabold">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</p>
          <p className="mt-1 text-xs text-ink2">{seconds === 0 ? "Session complete" : companionLine || (taskTitle ? `On ${taskTitle}` : running ? "In focus" : "Focus session")}</p>
            </div>
          </div>
        </div>
        <label className="chip r-md flex min-h-11 items-center gap-2 px-3 text-left text-sm">
          <span className="shrink-0 font-semibold">Focus task</span>
          <select className="min-w-0 flex-1 bg-transparent text-right" aria-label="Focus task" value={taskId ?? ""}
            disabled={running} onChange={event => {
              const selected = tasks.find(task => task.id === event.target.value);
              setTaskId(selected?.id ?? null);
              setTaskTitle(selected?.title ?? null);
            }}>
            <option value="">No task selected</option>
            {tasks.map(task => <option key={task.id} value={task.id}>{task.title}</option>)}
          </select>
        </label>
        <div className="mobile-segments grid grid-cols-3" aria-label="Focus duration">
          {[15, 25, 45].map(minutes => <button key={minutes} type="button" className="r-md min-h-11 text-sm"
            disabled={running} aria-pressed={duration === minutes * 60}
            onClick={() => { setDuration(minutes * 60); setSeconds(minutes * 60); setPaused(false); }}>{minutes} min</button>)}
        </div>
        <div className="flex gap-2">
          <button className="mobile-primary flex flex-1 items-center justify-center gap-2 min-h-12 px-4 font-bold" onClick={() => {
          if (running) {
              setSeconds(Math.max(0, Math.ceil((endsAt - Date.now()) / 1000)));
              setEndsAt(null);
              setPaused(true);
            } else {
              const remaining = seconds || duration;
              setSeconds(remaining);
              const nextEndsAt = Date.now() + remaining * 1000;
              setEndsAt(nextEndsAt);
              if (!paused) reportFocusStarted(nextEndsAt);
              setPaused(false);
            }
          }}>{running ? <Pause size={16} /> : <Play size={16} />}{running ? "Pause timer" : "Start focus"}</button>
          <button className="mobile-control grid size-12 place-items-center" aria-label="Reset" onClick={() => { setEndsAt(null); setSeconds(duration); setPaused(false); }}><RotateCcw size={16} /></button>
        </div>
        {native && <div className="chip r-md grid gap-1 p-3 text-left">
          <label className="flex min-h-8 cursor-pointer items-center gap-2 text-sm font-semibold">
          <input type="checkbox" checked={focusEndNotification || routineCueEnabled} onChange={() => void toggleFocusEndNotification()} />
            <Bell size={16} aria-hidden="true" /> Notify me when focus ends
          </label>
          <p className="pl-6 text-xs text-ink2">Saved on this device. Android may delay delivery based on alarm and battery settings.</p>
          {notificationMessage && <p className="pl-6 text-xs text-rose-600" role="status">{notificationMessage}</p>}
        </div>}
      </div>}

    </div>
    </>}
    {native ? <>
      <Playback expanded={visible && view === "Audio"} />
      <div hidden={!visible || view !== "Audio"} className="min-h-0 overflow-auto"><AudioDock ambienceOnly /></div>
    </> : <div hidden={!visible || view !== "Audio"} className="min-h-0 overflow-auto"><AudioDock /></div>}
  </div>;
}
