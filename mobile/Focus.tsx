import { useEffect, useState } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import AudioDock from "../src/app/dashboard/components/AudioDock";
import { Playback } from "./Playback";
import ThemeArtwork from "../src/app/components/ThemeArtwork";

export function Focus({ visible, native }: { visible: boolean; native: boolean }) {
  const [view, setView] = useState<"Timer" | "Audio">("Timer");
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [seconds, setSeconds] = useState(25 * 60);
  const [duration, setDuration] = useState(25 * 60);
  const [companionLine, setCompanionLine] = useState("");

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
      if (!remaining) setEndsAt(null);
    };
    update();
    const timer = window.setInterval(update, 1000);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [endsAt]);

  useEffect(() => {
    const start = (event: Event) => {
      const duration = Number((event as CustomEvent<number>).detail ?? 25) * 60;
      setView("Timer");
      setDuration(duration);
      setSeconds(duration);
      setEndsAt(Date.now() + duration * 1000);
    };
    window.addEventListener("gitgud:start-focus", start);
    return () => window.removeEventListener("gitgud:start-focus", start);
  }, []);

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
              <p className="mt-1 text-xs text-ink2">{seconds === 0 ? "Session complete" : companionLine || (running ? "In focus" : "Focus session")}</p>
            </div>
          </div>
        </div>
        <div className="mobile-segments grid grid-cols-3" aria-label="Focus duration">
          {[15, 25, 45].map(minutes => <button key={minutes} type="button" className="r-md min-h-11 text-sm"
            disabled={running} aria-pressed={duration === minutes * 60}
            onClick={() => { setDuration(minutes * 60); setSeconds(minutes * 60); }}>{minutes} min</button>)}
        </div>
        <div className="flex gap-2">
          <button className="mobile-primary flex flex-1 items-center justify-center gap-2 min-h-12 px-4 font-bold" onClick={() => {
            if (running) {
              setSeconds(Math.max(0, Math.ceil((endsAt - Date.now()) / 1000)));
              setEndsAt(null);
            } else {
              const remaining = seconds || duration;
              setSeconds(remaining);
              setEndsAt(Date.now() + remaining * 1000);
            }
          }}>{running ? <Pause size={16} /> : <Play size={16} />}{running ? "Pause timer" : "Start focus"}</button>
          <button className="mobile-control grid size-12 place-items-center" aria-label="Reset" onClick={() => { setEndsAt(null); setSeconds(duration); }}><RotateCcw size={16} /></button>
        </div>
      </div>}

    </div>
    </>}
    {native ? <>
      <Playback expanded={visible && view === "Audio"} />
      <div hidden={!visible || view !== "Audio"} className="min-h-0 overflow-auto"><AudioDock ambienceOnly /></div>
    </> : <div hidden={!visible || view !== "Audio"} className="min-h-0 overflow-auto"><AudioDock /></div>}
  </div>;
}
