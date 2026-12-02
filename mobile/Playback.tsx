import { useEffect, useState } from "react";
import { registerPlugin } from "@capacitor/core";
import { Headphones, Pause, Play } from "lucide-react";
import library from "../src/lib/audio-library.json";

interface PlaybackState { playing: boolean; asset: string; ended: boolean }
const player = registerPlugin<{ control(options: {
  action: "play" | "pause" | "state"; asset?: string; title?: string; playlist?: typeof library.tracks;
}): Promise<PlaybackState> }>("GitGudPlayback");
const sources = [...library.tracks, ...Object.values(library.ambience)];

export function Playback({ expanded }: { expanded: boolean }) {
  const [selection, setSelection] = useState(sources[0].src);
  const [state, setState] = useState<PlaybackState>({ playing: false, asset: "", ended: false });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const source = sources.find(item => item.src === selection) ?? sources[0];
  const current = sources.find(item => item.src === state.asset);
  const playing = state.playing && !state.ended;

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") void player.control({ action: "state" }).then(setState).catch(() => {});
    };
    refresh();
    const timer = window.setInterval(refresh, 1500);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, []);

  async function control(action: "play" | "pause") {
    setBusy(true);
    setError("");
    try { setState(await player.control({ action, asset: source.src, title: source.name, ...(action === "play" && { playlist: library.tracks }) })); }
    catch { setError("Could not start the Android audio player."); }
    finally { setBusy(false); }
  }

  useEffect(() => {
    const pause = () => { void player.control({ action: "pause" }).then(setState).catch(() => {}); };
    window.addEventListener("gitgud:pause-music", pause);
    return () => window.removeEventListener("gitgud:pause-music", pause);
  }, []);

  if (!expanded && !playing) return null;
  return <section aria-label="Focus audio" className="glass r-xl p-3 grid gap-2">
    {expanded && <label className="grid gap-1 text-sm">Music and ambience
      <select className="chip r-md min-h-11 px-3" value={selection} onChange={event => setSelection(event.target.value)}>
        {sources.map(item => <option key={item.src} value={item.src}>{item.name}</option>)}
      </select>
    </label>}
    <div className="flex items-center gap-2">
      <Headphones size={18} className="text-acc shrink-0" aria-hidden="true" />
      <p className="flex-1 min-w-0 truncate text-sm">{playing ? current?.name : source.name}</p>
      <button className="chip r-md grid place-items-center size-11 shrink-0" disabled={busy}
        aria-label={playing && (!expanded || source.src === state.asset) ? "Pause music" : "Play music"}
        onClick={() => void control(playing && (!expanded || source.src === state.asset) ? "pause" : "play")}>
        {playing && (!expanded || source.src === state.asset) ? <Pause size={18} /> : <Play size={18} />}
      </button>
    </div>
    {error && <p role="alert" className="text-sm text-rosy">{error}</p>}
  </section>;
}
