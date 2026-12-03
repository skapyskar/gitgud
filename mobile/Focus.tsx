import { useEffect, useState } from "react";
import AudioDock from "../src/app/dashboard/components/AudioDock";
import { Playback } from "./Playback";

export function Focus({ visible, native }: { visible: boolean; native: boolean }) {
  const [view, setView] = useState<"Timer" | "Audio">("Timer");
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [seconds, setSeconds] = useState(25 * 60);

  useEffect(() => {
    if (!endsAt) return;
    const timer = window.setInterval(() => setSeconds(Math.max(0, Math.ceil((endsAt - Date.now()) / 1000))), 350);
    return () => window.clearInterval(timer);
  }, [endsAt]);

  useEffect(() => {
    const start = (event: Event) => {
      const duration = Number((event as CustomEvent<number>).detail ?? 25) * 60;
      setView("Timer");
      setSeconds(duration);
      setEndsAt(Date.now() + duration * 1000);
    };
    window.addEventListener("gitgud:start-focus", start);
    return () => window.removeEventListener("gitgud:start-focus", start);
  }, []);

  const running = !!endsAt && seconds > 0;
  return <div className={visible ? "min-h-0 flex-1" : "min-h-0 shrink-0"}>
    {visible && <>
    <div className="flex flex-col min-h-0 gap-3">
      <h1 className="font-display text-3xl font-extrabold tracking-tight">Focus</h1>
      <div className="grid grid-cols-2 gap-2">
        {(["Timer", "Audio"] as const).map(name => <button key={name} aria-pressed={view === name}
          className={"chip r-md min-h-11 text-sm font-semibold " + (view === name ? "text-acc" : "")}
          onClick={() => setView(name)}>{name}</button>)}
      </div>
      {view === "Timer" && <div className="glass r-xl p-4 grid flex-1 place-content-center gap-4 text-center">
        <p className="text-sm text-ink2">{seconds === 0 ? "Focus session complete" : "Focus timer"}</p>
        <p className="font-display tabular-nums text-5xl font-extrabold">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</p>
        <button className="grad-primary r-md min-h-11 px-4 font-bold text-white" onClick={() => {
          if (running) setEndsAt(null);
          else { const duration = seconds || 1500; setSeconds(duration); setEndsAt(Date.now() + duration * 1000); }
        }}>{running ? "Pause timer" : "Start focus"}</button>
        <button className="chip r-md min-h-11 text-sm" onClick={() => { setEndsAt(null); setSeconds(1500); }}>Reset</button>
      </div>}

    </div>
    </>}
    {native ? <Playback expanded={visible && view === "Audio"} /> :
      <div hidden={!visible || view !== "Audio"} className="min-h-0 overflow-auto"><AudioDock /></div>}
  </div>;
}
