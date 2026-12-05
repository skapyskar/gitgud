import { useEffect, useState } from "react";
import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { Headphones, Pause, Play } from "lucide-react";
import library from "../src/lib/audio-library.json";

interface PlaybackState { playing: boolean; asset: string; ended: boolean; failed?: boolean }
const player = registerPlugin<{ control(options: {
  action: "play" | "pause" | "state"; asset?: string; title?: string; playlist?: typeof library.tracks;
}): Promise<PlaybackState>;
  addListener(event: "playbackChanged", listener: (state: PlaybackState) => void): Promise<PluginListenerHandle>;
}>("GitGudPlayback");
// Android's MediaSession owns music only. Ambience plays in its own Web Audio
// engine so the two streams never replace one another.
const sources = library.tracks;

export function Playback({ expanded }: { expanded: boolean }) {
  const [selection, setSelection] = useState(sources[0].src);
  const [state, setState] = useState<PlaybackState>({ playing: false, asset: "", ended: false });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const source = sources.find(item => item.src === selection) ?? sources[0];
  const current = sources.find(item => item.src === state.asset);
  const playing = state.playing && !state.ended && !state.failed;

  useEffect(() => {
    let disposed = false;
    const receive = (next: PlaybackState) => { if (!disposed) setState(next); };
    const refresh = () => {
      if (document.visibilityState === "visible") void player.control({ action: "state" }).then(receive).catch(() => {});
    };
    const subscription = player.addListener("playbackChanged", receive);
    void subscription.then(() => { if (!disposed) refresh(); }).catch(refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      disposed = true;
      void subscription.then(handle => handle.remove()).catch(() => {});
      document.removeEventListener("visibilitychange", refresh);
    };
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
  return <section aria-label="Focus audio" className="mobile-brief p-3 grid gap-3">
    {expanded && <label className="grid gap-1 text-sm">Music
      <select className="mobile-control min-h-11 px-3 w-full" value={selection} onChange={event => setSelection(event.target.value)}>
        {sources.map(item => <option key={item.src} value={item.src}>{item.name}</option>)}
      </select>
    </label>}
    <div className="flex items-center gap-2">
      <Headphones size={18} className="text-acc shrink-0" aria-hidden="true" />
      <p className="flex-1 min-w-0 truncate text-sm">{playing ? current?.name : source.name}</p>
      <button className="mobile-primary grid place-items-center size-11 shrink-0" disabled={busy}
        aria-label={playing && (!expanded || source.src === state.asset) ? "Pause music" : "Play music"}
        onClick={() => void control(playing && (!expanded || source.src === state.asset) ? "pause" : "play")}>
        {playing && (!expanded || source.src === state.asset) ? <Pause size={18} /> : <Play size={18} />}
      </button>
    </div>
    {(error || state.failed) && <p role="alert" className="text-sm text-rosy">{error || "This audio couldn’t play. Try another track."}</p>}
  </section>;
}
