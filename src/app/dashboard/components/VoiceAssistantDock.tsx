"use client";

import { useRouter } from "next/navigation";
import { getActiveOfflineUserId } from "./taskApi";
import { synchronizeNow, getSyncStatus } from "@/lib/offline/syncEngine";
import React, { useEffect, useRef, useState } from "react";
import { Mic, MicOff, Send, Sparkles, Volume2, X } from "lucide-react";
import { isSpeechRecognitionSupported, speakText, startListening, stopSpeaking, type VoiceState } from "@/lib/voice/speech";
import { parseLocalCommand } from "@/lib/assistant/localCommands";
import { approveLocalDelete, runLocalTaskCommand, type DeleteProposal } from "./localAssistant";

interface Approval {
  approvalId: string;
  changes: Array<{ kind: string; title: string; input?: Record<string, unknown>; count?: number }>;
}
interface Message {
  role: "user" | "assistant";
  text: string;
  approvals?: Approval[];
  deleteProposal?: DeleteProposal;
}

export default function VoiceAssistantDock({ activeScreen, userId, embedded = false, selectedTask, visible = true, runLocal }: {
  activeScreen: string; userId: string; embedded?: boolean; visible?: boolean;
  selectedTask?: { id: string; title: string } | null; runLocal?: (text: string) => string | null;
}) {
  const router = useRouter();
  const reconcile = async () => {
    const uid = getActiveOfflineUserId();
    try {
      if (uid) await synchronizeNow(uid);
    } catch {
      setMessages(prev => [...prev, { role: "assistant", text: "The change was saved on GitGud. This device will refresh when it syncs." }]);
    } finally {
      router.refresh();
    }
  };
  const approve = async (approvalId: string) => {
    try {
      const response = await fetch("/api/assistant/approve", { method: "POST",
        headers: { "Content-Type": "application/json", "X-GitGud-Approval": "user", "X-GitGud-Account": userId },
        body: JSON.stringify({ approvalId }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Approval failed");
      setMessages(prev => [...prev.map(m => ({ ...m, approvals: m.approvals?.filter(a => a.approvalId !== approvalId) })),
        { role: "assistant", text: `Applied ${data.appliedCount} approved change(s).` }]);
      await reconcile();
    } catch (error) {
      setMessages(prev => [...prev, { role: "assistant", text: error instanceof Error ? error.message : "Approval failed" }]);
    }
  };
  const [open, setOpen] = useState(false);
  const [voiceState, setVoiceState] = useState<VoiceState>("idle");
  const [onlineAI, setOnlineAI] = useState(false);
  const [availableFrom, setAvailableFrom] = useState("09:00");
  const [availableUntil, setAvailableUntil] = useState("18:00");
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const messageList = useRef<HTMLDivElement>(null);
  const stopListenRef = useRef<(() => void) | null>(null);
  const busy = useRef(false);

  useEffect(() => {
    if (visible && messageList.current) messageList.current.scrollTop = messageList.current.scrollHeight;
  }, [visible, messages]);

  useEffect(() => {
    if (!visible) {
      stopListenRef.current?.();
      stopListenRef.current = null;
    }
    return () => {
      stopListenRef.current?.();
      stopListenRef.current = null;
    };
  }, [visible]);

  async function confirmDelete(proposal: DeleteProposal) {
    if (busy.current) return;
    busy.current = true;
    setVoiceState("thinking");
    setMessages(previous => previous.map(message => message.deleteProposal === proposal ? { ...message, deleteProposal: undefined } : message));
    try {
      const reply = await approveLocalDelete(userId, proposal);
      setMessages(previous => [...previous, { role: "assistant", text: reply }]);
    } catch {
      setMessages(previous => [...previous, { role: "assistant", text: "Could not delete this task." }]);
    } finally {
      busy.current = false;
      setVoiceState("idle");
    }
  }

  function speakReply(reply: string, spoken: boolean) {
    setVoiceState(spoken ? "speaking" : "idle");
    if (spoken) {
      speakText(reply);
      window.setTimeout(() => setVoiceState(current => current === "speaking" ? "idle" : current), 4000);
    }
  }

  const sendMessage = async (text: string, spoken = false) => {
    const trimmed = text.trim();
    if (!trimmed || busy.current) return;
    busy.current = true;
    setVoiceState("thinking");
    const history = messages.slice(-8).map((m) => ({ role: m.role, content: m.text }));
    setMessages((prev) => [...prev, { role: "user", text: trimmed }]);
    setInput("");

    try {
      const deviceReply = runLocal?.(trimmed.toLowerCase().replace(/^(?:hey git\s*gud[,!]?\s+)?(?:please\s+)?/, "").replace(/[.!?]+$/, ""));
      const command = parseLocalCommand(trimmed);
      if (deviceReply || command || !onlineAI) {
        const reply = deviceReply ? { text: deviceReply } : command ? await runLocalTaskCommand(userId, command, selectedTask?.id) :
          { text: "I didn’t recognize that GitGud command. Try “help” for examples." };
        setMessages(prev => [...prev, { role: "assistant", ...reply }]);
        speakReply(reply.text, spoken);
        return;
      }
      const uid = getActiveOfflineUserId();
      const pendingSyncCount = uid ? (await getSyncStatus(uid)).pendingCount : 0;
      const todayAt = (time: string) => {
        const date = new Date();
        const [hour, minute] = time.split(":").map(Number);
        date.setHours(hour, minute, 0, 0);
        return date.toISOString();
      };
      const res = await fetch("/api/assistant/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-GitGud-Account": userId },
        body: JSON.stringify({ message: trimmed, scene: { screen: activeScreen, selectedTaskId: selectedTask?.id,
          activeDate: new Date().toISOString(), availability: { start: todayAt(availableFrom), end: todayAt(availableUntil) },
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, pendingSyncCount }, history }),
      });
      const data = (await res.json()) as { reply?: string; error?: string; toolResults?: Array<{
        tool: string; ok: boolean; result?: Partial<Approval> & { title?: string; newCompletedFrequency?: number };
      }> };
      const reply = data.reply ?? data.error ?? "Unable to reach assistant.";
      const results = data.toolResults ?? [];
      const approvals = results.flatMap(r => r.ok && r.result?.approvalId && Array.isArray(r.result.changes)
        ? [r.result as Approval] : []);
      const mutations = results.filter(r => r.ok && ["create_task", "complete_task"].includes(r.tool));
      const receipts = mutations.map(r => r.tool === "create_task"
        ? (r.result?.title ? `Created “${r.result.title}”.` : "Created a task.")
        : "Task progress saved.");
      setMessages((prev) => [...prev, { role: "assistant", text: [reply, ...receipts].join("\n"), approvals }]);
      if (mutations.length) await reconcile();
      speakReply(reply, spoken);
    } catch {
      setMessages((prev) => [
        ...prev,
        { role: "assistant", text: !onlineAI || parseLocalCommand(trimmed) ? "Could not finish this command. Check your tasks and sync status." :
          navigator.onLine ? "Could not reach online AI." : "Online AI needs an internet connection." },
      ]);
      setVoiceState("error");
    } finally {
      busy.current = false;
    }
  };

  const toggleMic = () => {
    if (busy.current) return;
    if (stopListenRef.current) {
      stopListenRef.current();
      stopListenRef.current = null;
      setVoiceState("idle");
      return;
    }
    if (!isSpeechRecognitionSupported()) {
      setMessages((prev) => [
        ...prev,
        { role: "assistant", text: "Speech recognition is not supported in this browser; please type below." },
      ]);
      return;
    }
    stopSpeaking();
    setVoiceState("listening");
    stopListenRef.current = startListening(
      (transcript) => {
        stopListenRef.current = null;
        void sendMessage(transcript, true);
      },
      (err) => {
        stopListenRef.current = null;
        setMessages((prev) => [...prev, { role: "assistant", text: `Mic error: ${err}` }]);
        setVoiceState("error");
      }
    );
  };

  if (!open && !embedded) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open GitGud Voice Assistant"
        className="fixed bottom-[calc(env(safe-area-inset-bottom)+5rem)] right-4 z-40 flex h-12 w-12 items-center justify-center rounded-full border border-white/20 bg-indigo-600/90 text-white shadow-lg backdrop-blur-md transition hover:scale-105 hover:bg-indigo-500 lg:bottom-6"
      >
        <Sparkles className="h-5 w-5" />
      </button>
    );
  }

  return (
    <div className={embedded ? "glass r-xl flex flex-col h-full min-h-0" : "fixed bottom-[calc(env(safe-area-inset-bottom)+5rem)] right-4 z-50 flex w-80 max-w-[calc(100vw-2rem)] flex-col rounded-2xl border border-white/15 bg-zinc-950/90 text-white shadow-2xl backdrop-blur-xl lg:bottom-6"}>
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-2.5">
        <div className="flex items-center gap-2 text-xs font-semibold tracking-wide uppercase">
          <Sparkles className="h-4 w-4 text-indigo-400" />
          <span>GitGud Assistant</span>
          <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-white/70">{voiceState}</span>
        </div>
        <div className="flex items-center gap-1">
          {voiceState === "speaking" && (
            <button type="button" onClick={stopSpeaking} className="p-1 text-white/70 hover:text-white" title="Stop speaking">
              <Volume2 className="h-4 w-4" />
            </button>
          )}
          {!embedded && <button type="button" onClick={() => { stopListenRef.current?.(); stopListenRef.current = null; setVoiceState("idle"); setOpen(false); }} className="p-1 text-white/70 hover:text-white" title="Close">
            <X className="h-4 w-4" />
          </button>}
        </div>
      </div>

      {selectedTask && <p className="px-3 pt-2 text-sm text-ink2 truncate">Task: {selectedTask.title}</p>}

      <div ref={messageList} aria-live="polite" className={embedded ? "flex flex-1 min-h-0 flex-col gap-2 overflow-y-auto p-3 text-sm" : "flex max-h-64 min-h-32 flex-col gap-2 overflow-y-auto p-3 text-xs"}>
        {messages.length === 0 && (
          <p className="text-white/50">
            Try “show today’s tasks,” “add a task called Finish assignment,” or “help.” Local commands work without an AI account.
          </p>
        )}
        {messages.map((m, i) => (
          <div
            key={i}
            className={`whitespace-pre-wrap rounded-xl px-3 py-2 ${
              m.role === "user" ? "ml-6 bg-indigo-600/40 text-white" : "mr-6 bg-white/10 text-white/90"
            }`}
          >
            <p>{m.text}</p>
            {m.deleteProposal && <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className="chip r-md min-h-11 px-3 text-rosy" disabled={voiceState === "thinking"}
                onClick={() => { if (m.deleteProposal) void confirmDelete(m.deleteProposal); }}>Confirm deletion</button>
              <button type="button" className="chip r-md min-h-11 px-3" onClick={() => setMessages(previous =>
                previous.map(message => message === m ? { ...message, deleteProposal: undefined } : message))}>Cancel</button>
            </div>}
            {m.approvals?.map(action => (
              <div key={action.approvalId} className="mt-2">
                <ul>{action.changes.map((c,i) => <li key={i}>{c.kind} · {c.title}
                  {c.input && <pre className="whitespace-pre-wrap">{JSON.stringify(c.input, null, 2)}</pre>}
                  {c.count && ` × ${c.count}`}</li>)}</ul>
                <button type="button" className="underline" onClick={() => void approve(action.approvalId)}>Approve changes</button>
              </div>
            ))}
          </div>
        ))}
      </div>

      <label className="flex items-center gap-2 px-3 py-2 text-xs">
        <input type="checkbox" checked={onlineAI} onChange={event => setOnlineAI(event.target.checked)} /> Use online AI for other requests
      </label>
      {onlineAI && <details className="px-3 py-2 text-xs"><summary>Available hours today</summary>
        <label>From <input type="time" value={availableFrom} onChange={e => setAvailableFrom(e.target.value)} /></label>
        <label> until <input type="time" value={availableUntil} onChange={e => setAvailableUntil(e.target.value)} /></label>
      </details>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage(input);
        }}
        className="flex items-center gap-1.5 border-t border-white/10 p-2"
      >
        <button
          type="button"
          onClick={toggleMic}
          disabled={voiceState === "thinking"}
          className={`rounded-lg p-2 transition ${
            voiceState === "listening" ? "bg-rose-500 text-white animate-pulse" : "bg-white/10 text-white/80 hover:bg-white/20"
          }`}
          title={voiceState === "listening" ? "Stop listening" : "Speak"}
        >
          {voiceState === "listening" ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        </button>
        <input
          type="text"
          value={input}
          maxLength={2000}
          onChange={(e) => setInput(e.target.value)}
          aria-label="Assistant command" placeholder="Ask or command..."
          className="flex-1 bg-transparent px-2 py-1 text-xs text-white placeholder-white/40 outline-none"
        />
        <button
          type="submit"
          disabled={voiceState === "thinking" || voiceState === "listening"}
          className="rounded-lg bg-indigo-600 p-2 text-white transition hover:bg-indigo-500"
          title="Send"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
