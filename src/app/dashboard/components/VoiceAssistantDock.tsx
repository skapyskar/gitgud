"use client";

import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { getActiveOfflineUserId } from "./taskApi";
import { synchronizeNow, getSyncStatus } from "@/lib/offline/syncEngine";
import React, { useEffect, useEffectEvent, useRef, useState } from "react";
import { Star, Trash2, Pause, Copy, ClipboardPaste, Share2, Mic, MicOff, Send, Sparkles, Volume2, X } from "lucide-react";
import { androidWake, isSpeechRecognitionSupported, speakText, startListening, stopSpeaking, type VoiceState } from "@/lib/voice/speech";
import { normalizeUtterance, parseLocalCommand, taskReference, type LocalCommand, type TaskCommand } from "@/lib/assistant/localCommands";
import { ASSISTANT_HISTORY_MAX_MESSAGES, ASSISTANT_MESSAGE_MAX_LENGTH } from "@/lib/assistant/chatLimits";
import { approveLocalDelete, runLocalTaskCommand, type DeleteProposal, type FollowUpOffer, type TaskChoice } from "./localAssistant";
import OpenRouterSettings from "./OpenRouterSettings";
import { habitWeekdayLabel, weekdayOrder } from "@/lib/dates";
import Mascot from "../../components/Mascot";
import { readClipboard, shareChatMarkdown, writeClipboard } from "@/lib/deviceShare";
import { jsonObject } from "@/lib/assistant/providerReply";

interface Approval {
  approvalId: string;
  changes: Array<{ kind: string; title: string; input?: Record<string, unknown>; count?: number }>;
  applied?: boolean;
}
interface ChatSession { id: string; starred: boolean; messages: Message[] }

interface Message {
  role: "user" | "assistant";
  text: string;
  approvals?: Approval[];
  deleteProposal?: DeleteProposal;
  choices?: TaskChoice[];
  offer?: FollowUpOffer;
  issue?: string;
}

function chatMarkdown(messages: Message[]) {
  const sections = messages.map(message => {
    const heading = message.role === "user" ? "You" : "GitGud Assistant";
    const previews = message.approvals?.flatMap(approval => approval.changes.map(change => ({
      kind: change.kind, title: change.title, input: change.input, count: change.count,
      status: approval.applied ? "applied" : "awaiting approval",
    })));
    const details = previews?.length ? "\n\nApproval preview\n\n````json\n" +
      JSON.stringify(previews, null, 2) + "\n````" : "";
    return `## ${heading}\n\n${message.text}${message.issue ? `\n\nDiagnostic: \`${message.issue}\`` : ""}${details}`;
  });
  return "# GitGud assistant chat\n\n" + sections.join("\n\n---\n\n") + "\n";
}

function timetableWeekday(change: Approval["changes"][number]) {
  return new Date(String(change.input?.start).slice(0, 10) + "T00:00:00Z").getUTCDay();
}

function ApprovalChanges({ changes }: { changes: Approval["changes"] }) {
  const weekly = changes.every(change => change.kind === "timetable" && change.input?.type === "WEEKLY");
  if (weekly) return <div>{weekdayOrder.map(day => {
    const sessions = changes.filter(change => timetableWeekday(change) === day)
      .sort((a, b) => String(a.input?.start).slice(11, 16).localeCompare(String(b.input?.start).slice(11, 16)));
    return sessions.length > 0 && <section key={day} className="my-3">
      <h3 className="font-bold">{habitWeekdayLabel(String(day))}</h3>
      <ul>{sessions.map((change, index) => <li key={index} className="my-2">
        <strong>{change.title}</strong>
        <div>{String(change.input?.start).slice(11, 16)} to {String(change.input?.end).slice(11, 16)} · Tier {String(change.input?.tier)}
          {change.input?.venue ? ` · ${change.input.venue}` : ""}</div>
      </li>)}</ul>
    </section>;
  })}</div>;
  return <ul>{changes.map((c, i) => c.kind === "timetable" && c.input ? (
    <li key={i} className="my-2"><strong>{c.title}</strong>
      <div>{c.input.type === "WEEKLY" ? habitWeekdayLabel(String(timetableWeekday(c))) : String(c.input.start).slice(0, 10)}
        {" · "}{String(c.input.start).slice(11, 16)} to {String(c.input.end).slice(11, 16)}</div>
      <div>{c.input.type === "WEEKLY" ? "Habit" : c.input.type === "BACKLOG" ? "Dump" : "Scheduled task"} · Tier {String(c.input.tier)}{c.input.venue ? ` · ${c.input.venue}` : ""}</div>
    </li>
  ) : <li key={i}>{c.kind} · {c.title}
    {c.input && <pre className="whitespace-pre-wrap">{JSON.stringify(c.input, null, 2)}</pre>}
    {c.count && ` × ${c.count}`}</li>)}</ul>;
}

export default function VoiceAssistantDock({ activeScreen, userId, embedded = false, selectedTask, visible = true, runLocal, onWake, settingsContainer }: {
  activeScreen: string; userId: string; embedded?: boolean; visible?: boolean;
  selectedTask?: { id: string; title: string } | null; runLocal?: (text: string) => string | null; onWake?: () => void; settingsContainer?: HTMLElement | null;
}) {
  const router = useRouter();
  const [approving, setApproving] = useState<string | null>(null);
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
    if (approving) return;
    setApproving(approvalId);
    try {
      const response = await fetch("/api/assistant/approve", { method: "POST",
        headers: { "Content-Type": "application/json", "X-GitGud-Approval": "user", "X-GitGud-Account": userId },
        body: JSON.stringify({ approvalId }) });
      const data = await response.json().catch(() => null);
      if (!response.ok || typeof data?.appliedCount !== "number") {
        throw new Error(data?.error || "GitGud could not confirm the approval. Try Approve changes again.");
      }
      setMessages(prev => [...prev.map(m => ({ ...m, approvals: m.approvals?.map(a => a.approvalId === approvalId ? { ...a, applied: true } : a) })),
        { role: "assistant", text: `Applied ${data.appliedCount} approved change(s).` }]);
      await reconcile();
    } catch (error) {
      setMessages(prev => [...prev, { role: "assistant", text: error instanceof Error ? error.message : "Approval failed" }]);
    } finally {
      setApproving(null);
    }
  };
  const [open, setOpen] = useState(false);
  const [voiceState, setVoiceState] = useState<VoiceState>("idle");
  const [onlineAI, setOnlineAI] = useState(false);
  const [followUp, setFollowUp] = useState(true);
  const [wakeState, setWakeState] = useState("off");
  const [wakeEnabled, setWakeEnabled] = useState(false);
  const [wakeError, setWakeError] = useState("");
  const [wakeRequested, setWakeRequested] = useState(false);
  const [availableFrom, setAvailableFrom] = useState("09:00");
  const [availableUntil, setAvailableUntil] = useState("18:00");
  const [input, setInput] = useState("");
  const [chatNotice, setChatNotice] = useState("");
  const [exporting, setExporting] = useState(false);
  const composer = useRef<HTMLTextAreaElement>(null);
  async function copyText(text: string) {
    try {
      await writeClipboard(text);
      setChatNotice("Copied to clipboard.");
    } catch { setChatNotice("This device couldn’t write to the clipboard."); }
  }
  async function pasteDraft() {
    try {
      const pasted = await readClipboard();
      if (!pasted) { setChatNotice("There’s no text on the clipboard."); return; }
      const start = composer.current?.selectionStart ?? input.length;
      const end = composer.current?.selectionEnd ?? input.length;
      const remaining = ASSISTANT_MESSAGE_MAX_LENGTH - (input.length - (end - start));
      const text = pasted.slice(0, remaining);
      setInput(input.slice(0, start) + text + input.slice(end));
      setChatNotice(text.length < pasted.length ? "Pasted up to the 5,000 character limit." : "Pasted into draft.");
      requestAnimationFrame(() => composer.current?.setSelectionRange(start + text.length, start + text.length));
    } catch { setChatNotice("Use your keyboard’s Paste command to insert text."); }
  }
  async function exportChat() {
    if (exporting || !messages.length) return;
    setExporting(true);
    setChatNotice("");
    try { await shareChatMarkdown(chatMarkdown(messages)); }
    catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) setChatNotice("Couldn’t share the chat. Try exporting again.");
    } finally { setExporting(false); }
  }
  const storageKey = `gitgud-assistant-sessions-${userId}`;
  const [sessions, setSessions] = useState<ChatSession[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "[]");
      return Array.isArray(saved) && saved.length ? saved : [{ id: crypto.randomUUID(), starred: false, messages: [] }];
    } catch { return [{ id: crypto.randomUUID(), starred: false, messages: [] }]; }
  });
  const [sessionId, setSessionId] = useState(() => sessions[0].id);
  const [messages, setMessages] = useState<Message[]>(() => sessions[0].messages || []);
  useEffect(() => {
    setSessions(previous => previous.map(session => session.id === sessionId ? { ...session, messages } : session));
  }, [messages, sessionId]);
  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(sessions)); } catch { /* Chat remains available for this app session. */ }
  }, [sessions, storageKey]);
  function switchSession(id: string) {
    if (busy.current || approving) return;
    stopVoiceTurn();
    conversation.current = {};
    const target = sessions.find(session => session.id === id);
    if (!target) return;
    setSessionId(id);
    setMessages(target.messages);
  }
  function newSession() {
    if (busy.current || approving) return;
    stopVoiceTurn();
    conversation.current = {};
    const next = { id: crypto.randomUUID(), starred: false, messages: [] };
    setSessions(previous => [next, ...previous.filter(session => session.starred || session.id === sessionId)]);
    setSessionId(next.id);
    setMessages([]);
  }
  const messageList = useRef<HTMLDivElement>(null);
  const stopListenRef = useRef<(() => void) | null>(null);
  const busy = useRef(false);
  const onlineRequest = useRef<AbortController | null>(null);
  const remainingVoiceTurns = useRef(0);
  const conversation = useRef<{ taskId?: string; recentList?: boolean; request?: TaskCommand; choices?: TaskChoice[];
    moveTarget?: string; offer?: FollowUpOffer; reason?: string }>({});
  const wakeAvailable = embedded && androidWake.supported();
  const rearmWake = useEffectEvent(() => {
    if ((voiceState === "idle" || voiceState === "error") && !wakeRequested && !busy.current && !stopListenRef.current) {
      void androidWake.resume().catch(() => {});
    }
  });
  const landedFromWake = useEffectEvent(() => {
    onWake?.();
    setWakeRequested(true);
  });
  const listenFromWake = useEffectEvent(async () => {
    setWakeRequested(false);
    if (busy.current || stopListenRef.current) return;
    remainingVoiceTurns.current = followUp ? 4 : 0;
    setVoiceState("speaking");
    await speakText("What can I help you with?").catch(() => {});
    if (!document.hidden) beginListening();
  });
  useEffect(() => {
    if (!wakeRequested || !visible) return;
    const timer = window.setTimeout(() => listenFromWake(), 300);
    return () => window.clearTimeout(timer);
  }, [wakeRequested, visible]);

  useEffect(() => {
    if (!wakeAvailable) return;
    let mounted = true;
    const refresh = async () => {
      if (document.hidden) return;
      const status = await androidWake.state().catch(() => null);
      if (!mounted || !status) return;
      setWakeState(status.status);
      setWakeEnabled(status.enabled);
      if (status.openedFromWake) landedFromWake();
      else if (status.enabled && status.status === "handoff") rearmWake();
    };
    void refresh();
    const timer = window.setInterval(refresh, 1000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      mounted = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [wakeAvailable]);

  async function toggleWake() {
    setWakeError("");
    stopVoiceTurn();
    try {
      if (wakeEnabled) await androidWake.stop();
      else await androidWake.start();
    } catch (error) {
      setWakeError(error instanceof Error ? error.message : String((error as { message?: string })?.message ?? "Background listening could not start."));
    }
  }

  useEffect(() => {
    if (visible && messageList.current) messageList.current.scrollTop = messageList.current.scrollHeight;
  }, [visible, messages]);

  useEffect(() => {
    function endListening() {
      remainingVoiceTurns.current = 0;
      stopListenRef.current?.();
      stopListenRef.current = null;
      stopSpeaking();
    }
    function onVisibilityChange() { if (document.hidden) endListening(); }
    if (!visible) endListening();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      endListening();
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

  function speakReply(reply: string, spoken: boolean, allowFollowUp = true) {
    setVoiceState(spoken ? "speaking" : "idle");
    if (spoken) {
      void speakText(reply).then(() => {
        setVoiceState("idle");
        if (allowFollowUp && remainingVoiceTurns.current > 0 && !document.hidden && !busy.current) {
          remainingVoiceTurns.current--;
          beginListening();
        }
      }).catch(() => {
        remainingVoiceTurns.current = 0;
        setVoiceState(current => current === "speaking" ? "idle" : current);
      });
    }
  }

  const sendMessage = async (text: string, spoken = false, buttonChoice?: TaskChoice) => {
    const trimmed = text.trim();
    if (!trimmed || busy.current) return;
    busy.current = true;
    setVoiceState("thinking");
    const contextMessages = messages.filter(message => !message.issue);
    if (messages.at(-1)?.issue && contextMessages.at(-1)?.role === "user" && contextMessages.at(-1)?.text === trimmed) {
      contextMessages.pop();
    }
    const history = contextMessages.slice(-ASSISTANT_HISTORY_MAX_MESSAGES).map((m) => ({ role: m.role, content: m.text }));
    const promptMessage: Message = { role: "user", text: trimmed };
    setMessages((prev) => [...prev.map(message => message.choices || message.deleteProposal || message.offer ?
      { ...message, choices: undefined, deleteProposal: undefined, offer: undefined } : message),
      promptMessage]);
    setInput("");

    try {
      const phrase = normalizeUtterance(trimmed);
      const lower = phrase.toLowerCase();
      const context = conversation.current;
      const reference = taskReference(phrase);
      const affirmative = /^(?:yes|sure|that one|go ahead)$/.test(lower);
      const candidate = buttonChoice ? context.choices?.find(item => item === buttonChoice) :
        typeof reference === "number" ? context.choices?.[reference] :
        affirmative && context.choices?.length === 1 ? context.choices[0] : undefined;
      const timetablePattern = /\b(?:time\s?table|class schedule|VTOP|VL\d{8,})\b/i;
      const hasDayAndPeriod = /\b(?:mon|tue|wed|thu|fri|sat|sun)(?:day|sday|nesday|rsday|urday)?\b/i.test(trimmed) &&
        /\b\d{1,2}:\d{2}\s*(?:am|pm)?\s*(?:[-–—]|to)\s*\d{1,2}:\d{2}\b/i.test(trimmed);
      const timetableRequest = timetablePattern.test(trimmed) || hasDayAndPeriod ||
        (/\b(?:add|save|import|put)\b.*\b(?:all|those|them|these|it)\b/i.test(trimmed) &&
          history.some(turn => turn.role === "user" && timetablePattern.test(turn.content)));
      let command: LocalCommand | null = timetableRequest ? null :
        candidate && context.request ? context.request : parseLocalCommand(trimmed);
      if (!command && affirmative && !context.choices && context.offer) command = context.offer.command;
      const day = lower.match(/^(?:(?:and|what about|how about|for) )?(today|tomorrow)$/)?.[1] as "today" | "tomorrow" | undefined;
      if (!command && day) {
        if (context.moveTarget) command = { kind: "move", target: context.moveTarget, day };
        else if (context.recentList) command = { kind: "list", list: day };
      }
      const moveTarget = !command && (phrase.match(/^put (.+) off$/i)?.[1] ??
        phrase.match(/^push (.+) back$/i)?.[1] ?? phrase.match(/^(?:move|reschedule|push|put off|bump) (.+)$/i)?.[1]);
      const deviceReply = !command && runLocal?.(lower);
      const explanation = /^(?:why|why that one|how did you pick that)$/.test(lower) ? context.reason : undefined;
      if (timetableRequest && !onlineAI) {
        setMessages(prev => [...prev, { role: "assistant", text: "Turn on online AI to interpret a timetable." }]);
        setInput(trimmed);
        return;
      }
      if (!timetableRequest && (deviceReply || command || moveTarget || context.choices || explanation || !onlineAI)) {
        const reply = explanation ? { text: explanation } : deviceReply ? { text: deviceReply } : command ?
          await runLocalTaskCommand(userId, command,
            "target" in command && /^this\b/i.test(command.target) ? selectedTask?.id ?? context.taskId : context.taskId ?? selectedTask?.id,
            candidate) :
          moveTarget ? { text: "When should I move it, today or tomorrow?" } :
          /^(?:no|cancel|never mind)$/.test(lower) ? { text: "Okay. I’ll leave it as it is." } :
          context.choices && !/^(?:no|cancel|never mind)$/.test(lower) ?
            { text: "Which of those tasks did you mean? Say its number or tap it.", choices: context.choices, command: context.request } :
            { text: "I’m not sure what you’d like me to do. I can find your next task, change your plans, or add something to your list. Which would help?" };
        conversation.current = {
          taskId: reply.taskId ?? context.taskId,
          recentList: command?.kind === "list",
          request: reply.command,
          choices: reply.choices,
          moveTarget: moveTarget || undefined,
          offer: reply.offer,
          reason: reply.reason,
        };
        setMessages(prev => [...prev, { role: "assistant", ...reply }]);
        speakReply(reply.text, spoken, !reply.deleteProposal && !deviceReply);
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
      const controller = new AbortController();
      onlineRequest.current = controller;
      const res = await fetch("/api/assistant/chat", {
        signal: controller.signal,
        method: "POST",
        headers: { "Content-Type": "application/json", "X-GitGud-Account": userId },
        body: JSON.stringify({ message: trimmed, scene: { screen: activeScreen, selectedTaskId: selectedTask?.id,
          activeDate: new Date().toISOString(), availability: { start: todayAt(availableFrom), end: todayAt(availableUntil) },
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, pendingSyncCount }, history }),
      });
      const data = jsonObject(await res.json().catch(() => null));
      const reply = typeof data?.reply === "string" ? data.reply : typeof data?.error === "string" ? data.error
        : res.ok ? "GitGud received an empty or unreadable response. Try again." : `GitGud couldn’t finish the request (HTTP ${res.status}).`;
      const issue = typeof data?.issue === "string" ? data.issue :
        !res.ok || typeof data?.reply !== "string" ? `http-${res.status}` : undefined;
      const results = (Array.isArray(data?.toolResults) ? data.toolResults : []).flatMap(value => {
        const record = jsonObject(value);
        return typeof record?.tool === "string" ? [{ tool: record.tool, ok: record.ok === true, result: jsonObject(record.result) }] : [];
      });
      const approvals = results.flatMap(({ ok, result }) => ok && typeof result?.approvalId === "string" && Array.isArray(result.changes)
        ? [{ approvalId: result.approvalId, changes: result.changes as Approval["changes"] }] : []);
      const mutations = results.filter(r => r.ok && ["create_task", "update_task", "complete_task"].includes(r.tool));
      const receipts = mutations.map(({ tool, result }) => {
        if (tool === "create_task") return typeof result?.title === "string" ? `Created “${result.title}”.` : "Created a task.";
        return tool === "update_task" ? "Task changes saved." : "Task progress saved.";
      });
      for (const result of results) {
        if (!result.ok && typeof result.result?.error === "string") receipts.push(result.result.error);
      }
      setMessages((prev) => [...prev, { role: "assistant", text: [reply, ...new Set(receipts)].join("\n"), approvals, issue }]);
      if (mutations.length) await reconcile();
      speakReply(reply, spoken, !issue && approvals.length === 0);
    } catch {
      if (onlineRequest.current?.signal.aborted) {
        setMessages(previous => previous.filter(message => message !== promptMessage));
        setInput(trimmed);
        setVoiceState("idle");
        return;
      }
      setMessages((prev) => [
        ...prev,
        { role: "assistant", text: !onlineAI || parseLocalCommand(trimmed) ? "Could not finish this command. Check your tasks and sync status." :
          navigator.onLine ? "Could not reach online AI." : "Online AI needs an internet connection.", issue: "request-failed" },
      ]);
      setVoiceState("error");
    } finally {
      onlineRequest.current = null;
      busy.current = false;
    }
  };

  function beginListening() {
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
        remainingVoiceTurns.current = 0;
        if (err === "no-speech") {
          setVoiceState("idle");
          return;
        }
        setMessages((prev) => [...prev, { role: "assistant", text: `Mic error: ${err}` }]);
        setVoiceState("error");
      }
    );
  }

  function stopVoiceTurn() {
    remainingVoiceTurns.current = 0;
    stopListenRef.current?.();
    stopListenRef.current = null;
    stopSpeaking();
    setVoiceState("idle");
  }

  function toggleMic() {
    if (busy.current) return;
    if (stopListenRef.current || voiceState === "speaking") {
      stopVoiceTurn();
      return;
    }
    remainingVoiceTurns.current = followUp ? 4 : 0;
    beginListening();
  }

  if (!open && !embedded) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open GitGud Voice Assistant"
        className="assistant-launch fixed bottom-[calc(env(safe-area-inset-bottom)+5rem)] right-4 z-40 flex h-12 w-12 items-center justify-center rounded-full border lg:bottom-6"
      >
        <Sparkles className="h-5 w-5" />
      </button>
    );
  }

  return (
    <div className={embedded ? "mobile-chat flex flex-col h-full min-h-0" : "mobile-chat fixed bottom-[calc(env(safe-area-inset-bottom)+5rem)] right-4 z-50 flex w-80 max-w-[calc(100%_-_2rem)] flex-col lg:bottom-6"}>
      <div className="mobile-chat-header flex items-center justify-between border-b px-4 py-2.5">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Sparkles className="h-4 w-4 text-acc" />
          <span>GitGud Assistant</span>
          <span className="field-voice-status rounded px-1.5 py-0.5 text-[11px]" data-state={voiceState}>{voiceState}</span>
        </div>
        <div className="flex items-center gap-1">
          {voiceState === "speaking" && (
            <button type="button" onClick={stopVoiceTurn} className="p-1 text-ink2 hover:text-ink" title="Stop speaking">
              <Volume2 className="h-4 w-4" />
            </button>
          )}
          {!embedded && <button type="button" onClick={() => { stopVoiceTurn(); setOpen(false); }} className="p-1 text-ink2 hover:text-ink" title="Close">
            <X className="h-4 w-4" />
          </button>}
        </div>
      </div>

      <div className="flex items-center gap-2 px-3 py-2 text-xs">
        <select aria-label="Chat session" value={sessionId} className="mobile-control min-w-0 flex-1" disabled={voiceState === "thinking" || !!approving} onChange={event => switchSession(event.target.value)}>
          {sessions.map((session, index) => <option key={session.id} value={session.id}>{session.starred ? "★ " : ""}{session.messages.find(message => message.role === "user")?.text.slice(0, 35) || `Session ${sessions.length - index}`}</option>)}
        </select>
        <button type="button" className="chip px-2 py-1 aria-pressed:text-gold" aria-label="Toggle starred session" aria-pressed={sessions.find(session => session.id === sessionId)?.starred ?? false} disabled={voiceState === "thinking" || !!approving} onClick={() => setSessions(previous => previous.map(session => session.id === sessionId ? { ...session, starred: !session.starred } : session))}><Star size={16} fill={sessions.find(session => session.id === sessionId)?.starred ? "currentColor" : "none"} /></button>
        <button type="button" className="chip px-2 py-1" disabled={voiceState === "thinking" || !!approving} onClick={newSession}>New</button>
        <button type="button" className="chip px-2 py-1" aria-label="Export chat as Markdown"
          title="Export chat as Markdown" disabled={exporting || !messages.length} onClick={() => void exportChat()}><Share2 size={16} /></button>
      </div>
      {selectedTask && <p className="px-3 pt-2 text-sm text-ink2 truncate">Task: {selectedTask.title}</p>}

      <div ref={messageList} aria-live="polite" data-empty={messages.length === 0 && embedded || undefined} className={embedded ? "field-assistant-messages flex flex-1 min-h-0 flex-col gap-2 overflow-y-auto p-3 text-sm" : "flex max-h-64 min-h-32 flex-col gap-2 overflow-y-auto p-3 text-xs"}>
        {messages.length === 0 && embedded ? (
          <div className="field-assistant-empty grid gap-2 pt-2">
            <div className="field-assistant-welcome">
              <Mascot pose="listen" alt="Skar ready to listen" />
              <div>
                <p className="font-semibold">What are you working on?</p>
                <p className="text-xs text-ink2">Ask about your day or give GitGud a command.</p>
              </div>
            </div>
            <div className="field-assistant-suggestions grid grid-cols-2 gap-2">
              {["Show today’s tasks", "What should I do next?", "Help"].map(prompt => (
                <button type="button" key={prompt} className="mobile-control min-h-11 px-3 text-left"
                  disabled={voiceState === "thinking" || voiceState === "listening"} onClick={() => void sendMessage(prompt)}>{prompt}</button>
              ))}
            </div>
          </div>
        ) : messages.length === 0 && (
          <div className="field-assistant-welcome">
            <Mascot pose="listen" alt="Skar ready to listen" />
            <p className="text-ink2">
              Try “show today’s tasks,” “add a task called Finish assignment,” or “help.” Local commands work without an AI account.
            </p>
          </div>
        )}
        {messages.map((m, i) => (
          <div
            key={i}
            className={`whitespace-pre-wrap rounded-xl px-3 py-2 ${
              m.role === "user" ? "mobile-chat-user ml-6" : "mobile-chat-reply mr-6"
            }`}
          >
            <button type="button" aria-label={`Copy ${m.role} message`} title="Copy message" className="float-right ml-2 p-1" onClick={() => void copyText(m.text)}><Copy size={15} /></button>
            <button type="button" aria-label={`Delete ${m.role} message`} className="float-right ml-1 p-1" disabled={!!approving}
              onClick={() => setMessages(previous => previous.filter(message => message !== m))}><Trash2 size={15} /></button>
            <p>{m.text}</p>
            {m.offer && <button type="button" className="chip r-md my-1 min-h-11 px-3 text-left"
              disabled={voiceState === "thinking"} onClick={() => { if (m.offer) void sendMessage(m.offer.label); }}>
              {m.offer.label}
            </button>}
            {m.choices?.map(choice => <button key={choice.taskId} type="button"
              className="chip r-md my-1 block min-h-11 w-full px-3 text-left"
              disabled={voiceState === "thinking"} onClick={() => void sendMessage(choice.title, false, choice)}>
              {choice.label}
            </button>)}
            {m.deleteProposal && <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className="chip r-md min-h-11 px-3 text-rosy" disabled={voiceState === "thinking"}
                onClick={() => { if (m.deleteProposal) void confirmDelete(m.deleteProposal); }}>Confirm deletion</button>
              <button type="button" className="chip r-md min-h-11 px-3" onClick={() => setMessages(previous =>
                previous.map(message => message === m ? { ...message, deleteProposal: undefined } : message))}>Cancel</button>
            </div>}
            {m.approvals?.filter(action => !action.applied).map(action => (
              <div key={action.approvalId} className="mt-2">
                <ApprovalChanges changes={action.changes} />
                <button type="button" className="underline disabled:opacity-60" disabled={!!approving}
                  onClick={() => void approve(action.approvalId)}>{approving === action.approvalId ? "Applying changes…" : "Approve changes"}</button>
              </div>
            ))}
          </div>
        ))}
      </div>

      {embedded && !settingsContainer && <div hidden><OpenRouterSettings key={userId} userId={userId} onChange={setOnlineAI} /></div>}
      {(!embedded || settingsContainer) && (embedded && settingsContainer ? createPortal(
      <div className="mobile-chat-settings">
      {embedded && <details className="relative px-3 py-2 text-xs">
        <summary>Voice and schedule settings</summary>
        <div className="mobile-chat-options">
          <label className="flex items-center gap-2 px-3 py-2 text-xs">
            <input type="checkbox" checked={followUp} onChange={event => {
              if (!event.target.checked) remainingVoiceTurns.current = 0;
              setFollowUp(event.target.checked);
            }} /> Listen for follow-ups after spoken replies
          </label>
          {onlineAI && <div className="grid grid-cols-2 gap-2 px-3 pb-2">
            <label>Available from <input type="time" value={availableFrom} onChange={e => setAvailableFrom(e.target.value)} /></label>
            <label>Available until <input type="time" value={availableUntil} onChange={e => setAvailableUntil(e.target.value)} /></label>
          </div>}
        </div>
      </details>}
      {!embedded && <label className="flex items-center gap-2 px-3 py-2 text-xs">
        <input type="checkbox" checked={followUp} onChange={event => {
          if (!event.target.checked) remainingVoiceTurns.current = 0;
          setFollowUp(event.target.checked);
        }} /> Listen for follow-ups after spoken replies
      </label>}
      {wakeAvailable && <details className="px-3 py-2 text-xs">
        <summary>“Skar” · {wakeState === "preparing" ? "Preparing" : wakeState === "listening" ? "Listening" : wakeEnabled ? "Enabled" : "Off"}</summary>
        <p className="my-2 text-ink2">Choose GitGud as your Android digital assistant once. The first use downloads a 41 MB offline model. Say “Skar” while your phone is unlocked to open the assistant and talk.</p>
        <button type="button" className="chip r-md min-h-11 px-3" onClick={() => void toggleWake()}>
          {wakeEnabled ? "Turn off hands-free Skar" : "Enable hands-free Skar"}
        </button>
        {(wakeError || ["model_error", "unavailable", "notifications_off"].includes(wakeState)) && <p role="alert" className="mt-2 text-rosy">
          {wakeError || (wakeState === "model_error" ? "Could not prepare the offline model. Connect to the internet and try again." :
            wakeState === "notifications_off" ? "Enable GitGud’s background listening and wake phrase notifications in Android settings." :
            "Could not access background listening on this device.")}
        </p>}
      </details>}
      <label className="flex items-center gap-2 px-3 py-2 text-xs">
        <input type="checkbox" checked={onlineAI} onChange={event => setOnlineAI(event.target.checked)} /> Use online AI for other requests
      </label>
      <OpenRouterSettings key={userId} userId={userId} onChange={setOnlineAI} />
      {!embedded && onlineAI && <details className="px-3 py-2 text-xs"><summary>Available hours today</summary>
        <label>From <input type="time" value={availableFrom} onChange={e => setAvailableFrom(e.target.value)} /></label>
        <label> until <input type="time" value={availableUntil} onChange={e => setAvailableUntil(e.target.value)} /></label>
      </details>}
      </div>, settingsContainer) : <div className="contents">
        <label className="flex items-center gap-2 px-3 py-2 text-xs"><input type="checkbox" checked={followUp} onChange={event => setFollowUp(event.target.checked)} /> Listen for follow-ups after spoken replies</label>
        <label className="flex items-center gap-2 px-3 py-2 text-xs"><input type="checkbox" checked={onlineAI} onChange={event => setOnlineAI(event.target.checked)} /> Use online AI for other requests</label>
        <OpenRouterSettings key={userId} userId={userId} onChange={setOnlineAI} />
      </div>)}
      <div className="field-chat-draft-tools">
        <span role="status">{chatNotice}</span>
        <button type="button" title="Copy draft" aria-label="Copy draft" disabled={!input} onClick={() => void copyText(input)}><Copy size={15} /></button>
        <button type="button" title="Paste into draft" aria-label="Paste into draft" onClick={() => void pasteDraft()}><ClipboardPaste size={16} /></button>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (voiceState === "speaking") stopVoiceTurn();
          void sendMessage(input);
        }}
        className="mobile-chat-composer flex items-center gap-1.5 border-t p-2"
      >
        <button
          type="button"
          onClick={toggleMic}
          disabled={voiceState === "thinking"}
          className="rounded-lg p-2"
          data-listening={voiceState === "listening"}
          title={voiceState === "listening" ? "Stop listening" : "Speak"}
        >
          {voiceState === "listening" ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        </button>
        <textarea
          ref={composer}
          rows={3}
          value={input}
          maxLength={ASSISTANT_MESSAGE_MAX_LENGTH}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
          aria-label="Assistant command" placeholder="Ask or command..."
          className="min-w-0 flex-1"
        />
        {voiceState === "thinking" && <button type="button" title="Pause online request" aria-label="Pause online request"
          onClick={() => onlineRequest.current?.abort()}><Pause size={16} /></button>}
        <button
          type="submit"
          disabled={voiceState === "thinking" || voiceState === "listening"}
          className="rounded-lg p-2"
          title="Send"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
