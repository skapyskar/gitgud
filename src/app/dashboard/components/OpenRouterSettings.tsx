"use client";

import { useRef, useState, type FormEvent } from "react";
import { OPENROUTER_MODELS, isOpenRouterModel, type OpenRouterModel } from "@/lib/assistant/openRouterModels";

type Status = { connected: boolean; model: OpenRouterModel | null };

export default function OpenRouterSettings({ userId, onChange }: { userId: string; onChange: (connected: boolean) => void }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [model, setModel] = useState<OpenRouterModel>(OPENROUTER_MODELS[0].id);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const keyInput = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const inFlight = useRef(false);

  async function request(method: "GET" | "PUT" | "DELETE", apiKey?: string) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setFeedback("");
    try {
      const response = await fetch("/api/assistant/connection", {
        method,
        headers: { "Content-Type": "application/json", "X-GitGud-Account": userId },
        ...(method === "PUT" && { body: JSON.stringify({ model, ...(apiKey && { apiKey }) }) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not update the OpenRouter connection.");
      const selected = isOpenRouterModel(data.model) ? data.model : null;
      setModel(selected ?? OPENROUTER_MODELS[0].id);
      setStatus({ connected: data.connected === true, model: selected });
      if (method !== "GET") {
        onChange(data.connected === true);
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
    }}>OpenRouter settings{status?.connected ? " · Connected" : ""}</button>
    <dialog ref={dialog} aria-label="OpenRouter settings"
      className="m-auto max-h-[90dvh] w-[min(26rem,calc(100%-2rem))] overflow-y-auto rounded-xl border border-line bg-[var(--base)] p-4 text-ink backdrop:bg-black/60"
      onClose={() => { if (keyInput.current) keyInput.current.value = ""; }}>
    <div className="flex items-center justify-between gap-2">
      <h2 className="font-semibold">OpenRouter settings</h2>
      <button type="button" className="chip r-md min-h-10 px-3" onClick={() => dialog.current?.close()}>Done</button>
    </div>
    <form onSubmit={save} className="grid gap-3 py-2 text-sm">
      <label className="grid gap-1">OpenRouter model
        <select className="chip r-md min-h-10 px-2" value={model} disabled={busy} onChange={event => {
          if (isOpenRouterModel(event.target.value)) setModel(event.target.value);
        }}>
          {OPENROUTER_MODELS.map(option => <option value={option.id} key={option.id}>{option.label}</option>)}
        </select>
      </label>
      <label className="grid gap-1">{status?.connected ? "Replacement API key (optional)" : "OpenRouter API key"}
        <input ref={keyInput} className="chip r-md min-h-10 px-2 text-base" type="password"
          autoComplete="off" spellCheck={false} autoCapitalize="none" required={status?.connected === false}
          maxLength={206} disabled={busy} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="chip r-md min-h-10 px-3 font-semibold" disabled={busy || status === null}>Save OpenRouter settings</button>
        {status?.connected && <button type="button" disabled={busy} className="chip r-md min-h-10 px-3 text-rosy"
          onClick={() => void request("DELETE")}>Remove key</button>}
        {!status && !busy && feedback && <button type="button" className="chip r-md min-h-10 px-3"
          onClick={() => void request("GET")}>Retry</button>}
      </div>
      {feedback && <p role="status" className="text-ink2">{feedback}</p>}
    </form>
    </dialog>
  </>;
}
