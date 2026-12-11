"use client";

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { DEFAULT_OPENROUTER_MODEL, OPENROUTER_MODEL_MAX_LENGTH, isOpenRouterModel } from "@/lib/assistant/openRouterModels";
import AssistantRoutineSettings from "./AssistantRoutineSettings";
import AssistantAvailabilitySettings from "./AssistantAvailabilitySettings";
import AssistantRuleSettings from "./AssistantRuleSettings";

type Status = { connected: boolean; model: string | null; enabled: boolean };
type Memory = { id: string; content: string; scope: string };
type ProbeCheck = { supported: boolean | null; code?: string };
type ProbeResult = { model: string; checks: { plainChat: ProbeCheck; strictToolCall: ProbeCheck; toolResultRoundTrip: ProbeCheck; streaming: ProbeCheck } };

export default function OpenRouterSettings({ userId, onChange }: { userId: string; onChange: (connected: boolean) => void }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [model, setModel] = useState(DEFAULT_OPENROUTER_MODEL);
  const [busy, setBusy] = useState(false);
  const [probeBusy, setProbeBusy] = useState(false);
  const [probeResult, setProbeResult] = useState<ProbeResult | null>(null);
  const [probeFeedback, setProbeFeedback] = useState("");
  const [feedback, setFeedback] = useState("");
  const [memories, setMemories] = useState<Memory[]>([]);
  const [memoryEnabled, setMemoryEnabled] = useState(false);
  const [memoryDraft, setMemoryDraft] = useState("");
  const [memoryScope, setMemoryScope] = useState("general");
  const [editingMemory, setEditingMemory] = useState<string | null>(null);
  const [memoryFeedback, setMemoryFeedback] = useState("");
  const keyInput = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const inFlight = useRef(false);
  const modelHelp = useId();

  const loadMemories = useCallback(async () => {
    try {
      const response = await fetch("/api/assistant/memory", { headers: { "X-GitGud-Account": userId }, cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not load saved preferences.");
      setMemoryEnabled(data.enabled === true);
      setMemories(Array.isArray(data.memories) ? data.memories : []);
      setMemoryFeedback("");
    } catch (error) {
      setMemoryFeedback(error instanceof Error ? error.message : "Could not load saved preferences.");
    }
  }, [userId]);

  const loadConnection = useCallback(async () => {
    const response = await fetch("/api/assistant/connection", { headers: { "X-GitGud-Account": userId }, cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error ?? "Could not load assistant settings.");
    const selected = isOpenRouterModel(data.model) ? data.model : null;
    const enabled = data.enabled === true;
    setModel(selected ?? DEFAULT_OPENROUTER_MODEL);
    setStatus({ connected: data.connected === true, model: selected, enabled });
    onChange(enabled);
  }, [onChange, userId]);

  async function updateMemorySetting(enabled: boolean) {
    setMemoryEnabled(enabled);
    setMemoryFeedback("");
    try {
      const response = await fetch("/api/assistant/memory", { method: "PATCH",
        headers: { "Content-Type": "application/json", "X-GitGud-Account": userId },
        body: JSON.stringify({ enabled }) });
      const data = await response.json();
      if (!response.ok || data.enabled !== enabled) throw new Error(data.error ?? "Could not update memory setting.");
    } catch (error) {
      setMemoryEnabled(!enabled);
      setMemoryFeedback(error instanceof Error ? error.message : "Could not update memory setting.");
    }
  }

  async function saveMemory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const editing = editingMemory;
    const response = await fetch("/api/assistant/memory", { method: editing ? "PUT" : "POST",
      headers: { "Content-Type": "application/json", "X-GitGud-Account": userId },
      body: JSON.stringify({ ...(editing && { id: editing }), content: memoryDraft, scope: memoryScope }) });
    const data = await response.json().catch(() => null);
    if (!response.ok) { setMemoryFeedback(data?.error ?? "Could not save this preference."); return; }
    setMemoryDraft(""); setMemoryScope("general"); setEditingMemory(null);
    await loadMemories();
  }

  async function deleteMemory(id: string) {
    const response = await fetch("/api/assistant/memory", { method: "DELETE",
      headers: { "Content-Type": "application/json", "X-GitGud-Account": userId }, body: JSON.stringify({ id }) });
    const data = await response.json().catch(() => null);
    if (!response.ok) { setMemoryFeedback(data?.error ?? "Could not delete this preference."); return; }
    setMemories(previous => previous.filter(memory => memory.id !== id));
    if (editingMemory === id) { setEditingMemory(null); setMemoryDraft(""); }
  }

  async function request(method: "GET" | "PUT" | "DELETE", apiKey?: string) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setFeedback("");
    try {
      const response = await fetch("/api/assistant/connection", {
        method,
        headers: { "Content-Type": "application/json", "X-GitGud-Account": userId },
        ...(method === "PUT" && { body: JSON.stringify({ model: model.trim(), ...(apiKey && { apiKey }) }) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not update the OpenRouter connection.");
      const selected = isOpenRouterModel(data.model) ? data.model : null;
      setModel(selected ?? DEFAULT_OPENROUTER_MODEL);
      const enabled = data.enabled === true;
      setStatus({ connected: data.connected === true, model: selected, enabled });
      onChange(enabled);
      if (method !== "GET") {
        setFeedback(method === "PUT" ? "OpenRouter settings saved." : "OpenRouter key removed.");
      }
    } catch (error) {
      setFeedback(!navigator.onLine ? "Connect to the internet to manage your OpenRouter key." :
        error instanceof Error && !(error instanceof SyntaxError) ? error.message : "Could not reach GitGud’s OpenRouter settings.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function testModel() {
    if (probeBusy) return;
    setProbeBusy(true); setProbeResult(null); setProbeFeedback("");
    try {
      const response = await fetch("/api/assistant/connection/probe", { method: "POST", cache: "no-store",
        headers: { "Content-Type": "application/json", "X-GitGud-Account": userId }, body: JSON.stringify({ model: model.trim() }) });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error ?? "Could not test this model.");
      setProbeResult(data.result as ProbeResult);
    } catch (error) {
      setProbeFeedback(error instanceof Error ? error.message : "Could not test this model.");
    } finally { setProbeBusy(false); }
  }

  useEffect(() => {
    let active = true;
    const refresh = (event?: Event) => {
      const kinds = (event as CustomEvent<{ kinds?: string[] }> | undefined)?.detail?.kinds ?? ["*"];
      const assistantKinds = kinds.filter(kind => kind === "*" || ["AssistantConnection", "AssistantSettings", "AssistantMemory"].includes(kind));
      if (event && assistantKinds.length === 0) return;
      const refreshes: Promise<void>[] = [];
      if (assistantKinds.some(kind => kind === "*" || kind === "AssistantConnection" || kind === "AssistantSettings")) refreshes.push(loadConnection());
      if (dialog.current?.open && assistantKinds.some(kind => kind === "*" || kind === "AssistantMemory" || kind === "AssistantSettings")) refreshes.push(loadMemories());
      void Promise.all(refreshes).catch(() => {
        if (active) setFeedback("Could not refresh saved assistant settings. Online AI stays off until they can be checked.");
      });
    };
    refresh();
    window.addEventListener("gitgud:shared-state-invalidated", refresh);
    return () => { active = false; window.removeEventListener("gitgud:shared-state-invalidated", refresh); };
  }, [loadConnection, loadMemories]);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = keyInput.current;
    const apiKey = input?.value.trim();
    if (input) input.value = "";
    void request("PUT", apiKey);
  }

  return <>
    <button type="button" className="px-3 py-2 text-left text-xs" onClick={() => {
      dialog.current?.showModal();
      void request("GET");
      void loadMemories();
    }}>OpenRouter settings{status?.connected ? " · Connected" : ""}</button>
    <dialog ref={dialog} aria-label="OpenRouter settings"
      className="m-auto max-h-[90dvh] w-[min(26rem,calc(100%-2rem))] overflow-y-auto rounded-xl border border-line bg-[var(--base)] p-4 text-ink backdrop:bg-black/60"
      onClose={() => { if (keyInput.current) keyInput.current.value = ""; }}>
    <div className="flex items-center justify-between gap-2">
      <h2 className="font-semibold">OpenRouter settings</h2>
      <button type="button" className="chip r-md min-h-10 px-3" onClick={() => dialog.current?.close()}>Done</button>
    </div>
    <form onSubmit={save} className="grid gap-3 py-2 text-sm">
      <label className="grid gap-1">OpenRouter model ID
        <input className="chip r-md min-h-10 px-2 text-base w-full" value={model}
          onChange={event => setModel(event.target.value)} required disabled={busy}
          autoComplete="off" spellCheck={false} autoCapitalize="none" maxLength={OPENROUTER_MODEL_MAX_LENGTH}
          aria-describedby={modelHelp} placeholder="openrouter/free" />
      </label>
      <p id={modelHelp} className="text-xs text-ink2">Use <code>openrouter/free</code> or a model with a <code>:free</code> suffix for free inference; availability and limits vary. Paid models can use your OpenRouter credits. When online AI is enabled, your prompt and relevant task, schedule, progress or Fam context may be sent to the selected provider. Your API key is stored encrypted on GitGud’s server.</p>
      <label className="grid gap-1">{status?.connected ? "Replacement API key (optional)" : "OpenRouter API key"}
        <input ref={keyInput} className="chip r-md min-h-10 px-2 text-base" type="password"
          autoComplete="off" spellCheck={false} autoCapitalize="none" required={status?.connected === false}
          maxLength={206} disabled={busy} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="chip r-md min-h-10 px-3 font-semibold" disabled={busy || probeBusy || status === null}>Save OpenRouter settings</button>
        {status?.connected && <button type="button" className="chip r-md min-h-10 px-3" disabled={busy || probeBusy || !isOpenRouterModel(model.trim())}
          onClick={() => void testModel()}>{probeBusy ? "Testing model…" : "Test model capabilities"}</button>}
        {status?.connected && <button type="button" disabled={busy} className="chip r-md min-h-10 px-3 text-rosy"
          onClick={() => void request("DELETE")}>Remove key</button>}
        {!status && !busy && feedback && <button type="button" className="chip r-md min-h-10 px-3"
          onClick={() => void request("GET")}>Retry</button>}
      </div>
      {feedback && <p role="status" className="text-ink2">{feedback}</p>}
    </form>
    {status?.connected && <section className="grid gap-2 border-b border-line pb-4 text-xs">
      <p className="text-ink2">The capability test uses your currently saved key and sends up to four small synthetic requests to the selected provider. It sends no GitGud tasks, chat history, preferences, or account context. Your provider may charge for these requests; free-model quotas can also be used.</p>
      {probeFeedback && <p role="status" className="text-rosy">{probeFeedback}</p>}
      {probeResult && <div className="chip r-md grid gap-1 p-3" aria-live="polite">
        <strong>Model test · {probeResult.model}</strong>
        {([...["plainChat", "strictToolCall", "toolResultRoundTrip", "streaming"]] as Array<keyof ProbeResult["checks"]>).map(key => {
          const check = probeResult.checks[key];
          const label = key === "plainChat" ? "Plain chat" : key === "strictToolCall" ? "Strict tool call" :
            key === "toolResultRoundTrip" ? "Tool result follow-up" : "Streaming text";
          const value = check.supported === null ? "Not run" : check.supported ? "Supported" : `Not confirmed${check.code ? ` · ${check.code.replaceAll("_", " ")}` : ""}`;
          return <p key={key} className="flex justify-between gap-2"><span>{label}</span><span>{value}</span></p>;
        })}
      </div>}
    </section>}
    <section className="mt-4 border-t border-line pt-4 text-sm">
      <h3 className="font-semibold">Skar memory</h3>
      <p className="my-2 text-xs text-ink2">Save preferences yourself. When enabled, up to 10 saved preferences are sent to your selected AI provider for relevant task, schedule, or progress requests; communication preferences may be used for any online reply. Skar never saves chat details automatically. Do not save private or sensitive information.</p>
      <label className="flex min-h-10 items-center gap-2 text-xs">
        <input type="checkbox" checked={memoryEnabled} onChange={event => void updateMemorySetting(event.target.checked)} />
        Use my saved preferences with online AI
      </label>
      <form onSubmit={event => void saveMemory(event)} className="mt-2 grid gap-2">
        <textarea className="chip r-md min-h-20 p-2 text-sm" maxLength={500} value={memoryDraft}
          onChange={event => setMemoryDraft(event.target.value)} placeholder="e.g. I prefer study sessions after 10 AM" required />
        <div className="flex flex-wrap gap-2">
          <select className="chip r-md min-h-10 px-2 text-xs" value={memoryScope} onChange={event => setMemoryScope(event.target.value)}>
            <option value="general">General</option><option value="schedule">Schedule</option>
            <option value="focus">Focus and tasks</option><option value="communication">Communication</option>
          </select>
          <button className="chip r-md min-h-10 px-3 text-xs font-semibold" type="submit">{editingMemory ? "Update preference" : "Save preference"}</button>
          {editingMemory && <button className="chip r-md min-h-10 px-3 text-xs" type="button" onClick={() => { setEditingMemory(null); setMemoryDraft(""); }}>Cancel</button>}
        </div>
      </form>
      <ul className="mt-3 grid max-h-40 gap-2 overflow-y-auto">
        {memories.map(memory => <li key={memory.id} className="chip r-md flex items-start justify-between gap-2 p-2 text-xs">
          <span>{memory.content}<small className="ml-2 text-ink2">{memory.scope}</small></span>
          <span className="flex shrink-0 gap-2"><button type="button" className="underline" onClick={() => {
            setEditingMemory(memory.id); setMemoryDraft(memory.content); setMemoryScope(memory.scope);
          }}>Edit</button><button type="button" className="text-rosy underline" onClick={() => void deleteMemory(memory.id)}>Delete</button></span>
        </li>)}
      </ul>
      {memoryFeedback && <p role="status" className="mt-2 text-xs text-rosy">{memoryFeedback}</p>}
    </section>
    <AssistantAvailabilitySettings userId={userId} />
    <AssistantRuleSettings userId={userId} />
    <AssistantRoutineSettings userId={userId} />
    </dialog>
  </>;
}
