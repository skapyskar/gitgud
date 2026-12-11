"use client";

import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { createTask, getActiveOfflineUserId, setHabitOccurrenceSkipped } from "./taskApi";
import { getOfflineSnapshot, synchronizeNow, getSyncStatus } from "@/lib/offline/syncEngine";
import React, { useEffect, useEffectEvent, useRef, useState } from "react";
import { Star, Trash2, Copy, ClipboardPaste, Share2, Mic, MicOff, Send, Sparkles, Volume2, X, Play, Paperclip } from "lucide-react";
import { assistantCancellationOutcome } from "@/lib/assistant/cancellation";
import { assistantRequestNeedsTaskState, flushTaskStateBeforeOnlinePlanning, taskSyncBlocksOnlinePlanning } from "@/lib/assistant/effectiveState";
import { conversationContextDomains, parseApprovalFollowUp, parseRoutineDraftFollowUp, routineDraftHistoryContent } from "@/lib/assistant/contextPolicy";
import { VoiceSessionController } from "@/lib/voice/voiceSession";
import { cleanSpokenText, spokenOutcomeSummary } from "@/lib/voice/spokenSummary";
import { isPreferenceManagementMutation, localCommandRoute } from "@/lib/assistant/localRoutingPolicy";
import { parseAudioCommand } from "@/lib/assistant/audioCommands";
import { parseFocusCommand } from "@/lib/assistant/focusCommands";
import { parseFocusAudioCommand } from "@/lib/assistant/compoundCommands";
import { androidWake, finishCurrentListening, isSpeechRecognitionSupported, pauseSpeaking, resumeSpeaking, speakText, startListening, stopSpeaking, type VoiceState } from "@/lib/voice/speech";
import { interpretLocalRequest, isContinueSpeakingRequest, isReminderListRequest, isReminderRequest, isRepeatResponseRequest, isStopSpeakingRequest, isWaitRequest, normalizeUtterance, parseAppearanceCommand, parseLocalCommand, parseNavigationCommand, parseReminderCancellation, parseThemeCommand, taskReference, type LocalCommand, type NavigationDestination, type TaskCommand } from "@/lib/assistant/localCommands";
import { parseAssistantRuleCommand } from "@/lib/assistant/ruleCommands";
import { parseHabitReminderWorkflow, type HabitReminderWorkflowDraft } from "@/lib/assistant/habitReminderWorkflow";
import { ASSISTANT_HISTORY_MAX_MESSAGES, ASSISTANT_MESSAGE_MAX_LENGTH } from "@/lib/assistant/chatLimits";
import { approveLocalDelete, runLocalTaskCommand, type DeleteProposal, type FollowUpOffer, type TaskChoice } from "./localAssistant";
import OpenRouterSettings from "./OpenRouterSettings";
import { runAssistantWorkflowWithDeviceActions, runRoutineWithDeviceActions } from "@/lib/assistant/routineDeviceClient";
import { habitWeekdayLabel, weekdayOrder } from "@/lib/dates";
import Mascot from "../../components/Mascot";
import { readClipboard, shareChatMarkdown, writeClipboard } from "@/lib/deviceShare";
import { jsonObject } from "@/lib/assistant/providerReply";
import { DEFAULT_FOLLOW_UP_TIMEOUT, FOLLOW_UP_TIMEOUTS, followUpExpiresAt, isFollowUpSessionActive, normalizeFollowUpTimeout } from "@/lib/voice/followUpSession";
import { normalizeRecognitionTimeout, normalizeSilenceTimeout, RECOGNITION_TIMEOUTS_MS, SILENCE_TIMEOUTS_MS } from "@/lib/voice/speechEndpoint";
import { explicitPreferenceFromUtterance, parsePreferenceCommand } from "@/lib/assistant/memoryPolicy";
import { unsupportedSensitiveActionReply } from "@/lib/assistant/securityPolicy";
import { parseReminderRequest } from "@/lib/assistant/reminderPolicy";
import { cancelDeviceReminder, reminderDeviceId, scheduleDeviceReminder, supportsDeviceReminders } from "@/lib/assistant/reminderDevice";
import { mergeAssistantSessions, normalizeAssistantSessions, type SyncedAssistantSession } from "@/lib/assistant/sessionSync";
import { THEME_CATALOG, useTheme } from "@/app/components/theme";
import { extractTimetableDocument, type ExtractedTimetableDocument } from "@/lib/assistant/documentExtractor";

interface Approval {
  approvalId: string;
  changes: Array<{ kind: string; title: string; input?: Record<string, unknown>; count?: number }>;
  applied?: boolean;
  stale?: boolean;
}
interface RoutineDraft {
  name: string;
  steps: Array<{ capabilityId: string; input: Record<string, unknown> }>;
  preview: Array<{ order: number; description: string; risk: string; policy: string; input: Record<string, unknown> }>;
  saved?: boolean;
  cancelled?: boolean;
}
interface RoutineRunProposal {
  id: string; name: string; version: number;
  preview: Array<{ order: number; description: string; risk: string; policy: string; input: Record<string, unknown> }>;
  requestId?: string; runId?: string; status?: string; error?: string;
}
interface HabitReminderWorkflow extends HabitReminderWorkflowDraft {
  taskId: string;
  skipInstanceId: string;
  reminderRequestId: string;
  notificationIds: number[];
  reminderId?: string;
  reminderDeviceId?: string;
  notificationId?: number;
  taskSaved?: boolean;
  reminderScheduled?: boolean;
  occurrenceSkipped?: boolean;
  status: "preview" | "running" | "partial" | "complete" | "cancelled";
  error?: string;
}
interface FamInviteProposal { famId: string; famName: string; username: string; status?: "sent" | "failed" | "unknown" }
interface FamGoalProposal { famId: string; famName: string; description: string; targetValue: number; status?: "submitted" | "failed" | "unknown" }
interface FamGoalVoteProposal { goalId: string; famName: string; description: string; targetValue: number; approve: boolean; status?: "submitted" | "failed" | "unknown"; activated?: boolean }
interface FamGoalContributionProposal { goalId: string; operationId: string; famName: string; description: string; currentValue: number; targetValue: number; amount: number; projectedValue: number; status?: "submitted" | "failed" | "unknown"; completed?: boolean }
interface FamChallengeProposal { famId: string; famName: string; opponentId: string; opponentName: string; metric: string; target: number; status?: "sent" | "failed" | "unknown" }
interface FamChallengeResponseProposal { challengeId: string; famName: string; challengerName: string; metric: string; target: number; action: "accept" | "decline"; status?: "resolved" | "failed" | "unknown" }
interface FamChallengeContributionProposal { challengeId: string; operationId: string; famName: string; metric: string; target: number; currentValue: number; otherValue: number; amount: number; projectedValue: number; userName: string; userIsChallenger: boolean; status?: "submitted" | "failed" | "unknown"; completed?: boolean }
interface ChatSession { id: string; starred: boolean; messages: Message[]; updatedAt: string }

interface Message {
  role: "user" | "assistant";
  text: string;
  approvals?: Approval[];
  deleteProposal?: DeleteProposal;
  choices?: TaskChoice[];
  offer?: FollowUpOffer;
  issue?: string;
  requestId?: string;
  workflowId?: string;
  workflowStatus?: string;
  outcomeUnknown?: boolean;
  reminder?: { id: string; title: string; scheduledAt: string; repeatDays?: string | null; deviceId: string; notificationId: number; notificationIds?: number[]; cancelled?: boolean; deviceCancelled?: boolean; otherDevicesScheduled?: boolean };
  reminderList?: Array<{ id: string; title: string; scheduledAt: string; repeatDays?: string | null; status: string; deviceId?: string; notificationId?: number; notificationIds?: number[]; lastAction?: string | null; snoozedUntil?: string | null; cancelled?: boolean; deviceCancelled?: boolean; otherDevicesScheduled?: boolean }>;
  habitWorkflow?: HabitReminderWorkflow;
  routineDraft?: RoutineDraft;
  routineRun?: RoutineRunProposal;
  famInvite?: FamInviteProposal;
  famGoal?: FamGoalProposal;
  famGoalVote?: FamGoalVoteProposal;
  famGoalContribution?: FamGoalContributionProposal;
  famChallenge?: FamChallengeProposal;
  famChallengeResponse?: FamChallengeResponseProposal;
  famChallengeContribution?: FamChallengeContributionProposal;
  bulkMoveSummary?: { included: Array<{ id: string; title: string }>; excluded: Array<{ id: string; title: string; reason: string }>; targetDate: string };
}

interface ActionReceipt {
  tool: string; title: string | null; taskId: string | null; savedAt: string;
  changes?: Array<{ title: string | null; kind: string | null; fields: Array<{ field: string; value: unknown }> }>;
}

function reminderDaysLabel(value: string | null | undefined) {
  if (!value) return null;
  const names = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const days = value.split(",").map(Number);
  if (!days.length || days.some(day => !Number.isInteger(day) || !names[day])) return null;
  return days.map(day => names[day]).join(", ");
}

async function fetchActionReceipt(userId: string, requestId: string): Promise<ActionReceipt[] | null> {
  try {
    const response = await fetch(`/api/assistant/receipt?requestId=${encodeURIComponent(requestId)}`, {
      headers: { "X-GitGud-Account": userId }, cache: "no-store",
    });
    if (!response.ok) return null;
    const data = jsonObject(await response.json().catch(() => null));
    if (!Array.isArray(data?.actions)) return null;
    return data.actions.flatMap(value => {
      const action = jsonObject(value);
      return typeof action?.tool === "string" && typeof action.savedAt === "string" ? [{
        tool: action.tool,
        title: typeof action.title === "string" ? action.title : null,
        taskId: typeof action.taskId === "string" ? action.taskId : null,
        savedAt: action.savedAt,
        changes: Array.isArray(action.changes) ? action.changes.flatMap(value => {
          const change = jsonObject(value);
          return change && Array.isArray(change.fields) ? [{ title: typeof change.title === "string" ? change.title : null,
            kind: typeof change.kind === "string" ? change.kind : null,
            fields: change.fields.flatMap(fieldValue => {
              const field = jsonObject(fieldValue);
              return field && typeof field.field === "string" && Object.hasOwn(field, "value")
                ? [{ field: field.field, value: field.value }] : [];
            }) }] : [];
        }) : [],
      }] : [];
    });
  } catch { return null; }
}

async function fetchAssistantWorkflow(userId: string, requestId: string): Promise<Record<string, unknown> | null> {
  try {
    const response = await fetch(`/api/assistant/workflow?requestId=${encodeURIComponent(requestId)}`, {
      headers: { "X-GitGud-Account": userId }, cache: "no-store",
    });
    const value = jsonObject(await response.json().catch(() => null));
    return response.ok ? value ?? null : null;
  } catch { return null; }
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

function syncableSessions(sessions: ChatSession[]): SyncedAssistantSession[] {
  return sessions.map(session => ({
    id: session.id,
    starred: session.starred,
    updatedAt: session.updatedAt,
    messages: session.messages.map(message => ({
      role: message.role,
      text: message.text,
      ...(message.requestId ? { requestId: message.requestId } : {}),
      ...(message.issue ? { issue: message.issue } : {}),
      ...(message.workflowId ? { workflowId: message.workflowId } : {}),
      ...(message.workflowStatus ? { workflowStatus: message.workflowStatus } : {}),
      ...(message.outcomeUnknown ? { outcomeUnknown: true } : {}),
      ...(message.approvals ? { approvals: message.approvals } : {}),
      ...(message.routineDraft ? { routineDraft: message.routineDraft } : {}),
      ...(message.routineRun ? { routineRun: message.routineRun } : {}),
    })),
  }));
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

export default function VoiceAssistantDock({ activeScreen, userId, embedded = false, selectedTask, visible = true, runLocal, onNavigate, openRequest = 0, onWake, settingsContainer }: {
  activeScreen: string; userId: string; embedded?: boolean; visible?: boolean;
  selectedTask?: { id: string; title: string } | null; runLocal?: (text: string) => string | null | Promise<string | null>;
  onNavigate?: (destination: NavigationDestination) => string | null; openRequest?: number;
  onWake?: () => void; settingsContainer?: HTMLElement | null;
}) {
  const { update: updateTheme } = useTheme();
  const router = useRouter();
  const [approving, setApproving] = useState<string | null>(null);
  const [savingRoutine, setSavingRoutine] = useState<string | null>(null);
  const [runningRoutine, setRunningRoutine] = useState<string | null>(null);
  const [runningHabitWorkflow, setRunningHabitWorkflow] = useState<string | null>(null);
  const [sendingFamInvite, setSendingFamInvite] = useState<string | null>(null);
  const [sendingFamGoal, setSendingFamGoal] = useState<string | null>(null);
  const [sendingFamGoalVote, setSendingFamGoalVote] = useState<string | null>(null);
  const [sendingFamContribution, setSendingFamContribution] = useState<string | null>(null);
  const [sendingFamChallenge, setSendingFamChallenge] = useState<string | null>(null);
  const [respondingFamChallenge, setRespondingFamChallenge] = useState<string | null>(null);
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
      const continuation = jsonObject(data.continuation);
      const routineContinuation = jsonObject(data.routineContinuation);
      const continuationStatus = typeof continuation?.status === "string" ? continuation.status : null;
      const continuationText = routineContinuation ? " The approved routine step is saved. Review and resume the routine card to continue its remaining steps."
        : continuationStatus === "COMMITTED" ? " The remaining dependent steps also completed."
        : continuationStatus === "AWAITING_APPROVAL" ? " The next dependent step needs its own review before it can continue."
          : continuationStatus === "OUTCOME_UNKNOWN" ? " A later action has an uncertain result; check the workflow status before retrying."
            : continuationStatus === "PARTIALLY_COMMITTED" ? " The workflow stopped after a partial result; review the recorded steps before retrying."
              : continuation?.resumed === false && continuation?.reason !== "already-claimed-or-not-authorized" ? " The approval was saved, but continuation could not be verified. Check workflow status before retrying." : "";
      const continuedApprovals = Array.isArray(continuation?.outcomes) ? continuation.outcomes.flatMap(value => {
        const outcome = jsonObject(value); const result = jsonObject(outcome?.result);
        return outcome?.status === "WAITING_APPROVAL" && typeof result?.approvalId === "string" && Array.isArray(result.changes)
          ? [{ approvalId: result.approvalId, changes: result.changes as Approval["changes"] }] : [];
      }) : [];
      const sourceWorkflow = messages.find(message => message.approvals?.some(action => action.approvalId === approvalId))?.workflowId;
      const sourceRequestId = messages.find(message => message.approvals?.some(action => action.approvalId === approvalId))?.requestId;
      setMessages(prev => [...prev.map(m => {
        const routineRun = m.routineRun;
        const approvals = m.approvals?.map(a => a.approvalId === approvalId ? { ...a, applied: true } : a);
        if (routineContinuation && routineRun && routineRun.requestId === routineContinuation.requestId) {
          return { ...m, approvals, routineRun: {
            ...routineRun, status: "PARTIALLY_COMMITTED" as const, runId: String(routineContinuation.runId),
          } };
        }
        return { ...m, approvals };
      }),
        { role: "assistant", text: `${continuedApprovals.length ? "The first approval was saved." : `Applied ${data.appliedCount} approved change(s).`}${continuationText}${messages.some(message => message.bulkMoveSummary && message.approvals?.some(action => action.approvalId === approvalId)) ? " To undo this batch, ask Skar to undo the last action; it will show a separate review before reverting." : ""}`,
          ...(sourceRequestId && { requestId: sourceRequestId }),
          ...(continuedApprovals.length && { approvals: continuedApprovals, workflowId: sourceWorkflow, workflowStatus: "AWAITING_APPROVAL" }) }]);
      await reconcile();
    } catch (error) {
      setMessages(prev => [...prev, { role: "assistant", text: error instanceof Error ? error.message : "Approval failed" }]);
    } finally {
      setApproving(null);
    }
  };
  const saveRoutineDraft = async (message: Message): Promise<boolean> => {
    const draft = message.routineDraft;
    if (!draft || draft.saved || savingRoutine) return false;
    const draftKey = message.requestId ?? `${draft.name}:${draft.steps.length}`;
    setSavingRoutine(draftKey);
    try {
      const response = await fetch("/api/assistant/routines", { method: "POST",
        headers: { "Content-Type": "application/json", "X-GitGud-Account": userId },
        body: JSON.stringify({ name: draft.name, steps: draft.steps, confirmed: true }) });
      const data = jsonObject(await response.json().catch(() => null));
      if (!response.ok || !data?.routine) throw new Error(typeof data?.error === "string" ? data.error : "Could not save the routine.");
      setMessages(previous => previous.map(item => item === message
        ? { ...item, routineDraft: { ...draft, saved: true }, text: `${item.text}\nSaved routine “${draft.name}”.` } : item));
      return true;
    } catch (error) {
      setMessages(previous => [...previous, { role: "assistant", text: error instanceof Error ? error.message : "Could not save this routine." }]);
      return false;
    } finally {
      setSavingRoutine(null);
    }
  };
  const sendFamInvite = async (message: Message) => {
    const proposal = message.famInvite;
    if (!proposal || proposal.status || sendingFamInvite) return;
    const key = `${proposal.famId}:${proposal.username}`;
    setSendingFamInvite(key);
    try {
      const response = await fetch("/api/fam/invite", { method: "POST",
        headers: { "Content-Type": "application/json", "X-GitGud-Account": userId },
        body: JSON.stringify({ famId: proposal.famId, username: proposal.username }) });
      const data = jsonObject(await response.json().catch(() => null));
      if (!response.ok || data?.success !== true || !jsonObject(data.invite)) {
        const error = typeof data?.error === "string" ? data.error : "The invitation could not be created.";
        setMessages(previous => previous.map(item => item === message ? {
          ...item, famInvite: { ...proposal, status: "failed" }, text: `${item.text}\n${error}`,
        } : item));
        return;
      }
      setMessages(previous => previous.map(item => item === message ? {
        ...item, famInvite: { ...proposal, status: "sent" },
        text: `${item.text}\nInvite sent to @${proposal.username} for ${proposal.famName}. They need to accept it.`,
      } : item));
    } catch {
      setMessages(previous => previous.map(item => item === message ? {
        ...item, famInvite: { ...proposal, status: "unknown" },
        text: `${item.text}\nI couldn’t verify whether GitGud created the invite. Check this Fam’s invitations before retrying.`,
      } : item));
    } finally { setSendingFamInvite(null); }
  };
  const submitFamGoal = async (message: Message) => {
    const proposal = message.famGoal;
    if (!proposal || proposal.status || sendingFamGoal) return;
    const key = `${proposal.famId}:${proposal.description}`;
    setSendingFamGoal(key);
    try {
      const response = await fetch(`/api/fam/${encodeURIComponent(proposal.famId)}/goals`, { method: "POST",
        headers: { "Content-Type": "application/json", "X-GitGud-Account": userId },
        body: JSON.stringify({ description: proposal.description, targetValue: proposal.targetValue }) });
      const data = jsonObject(await response.json().catch(() => null));
      if (response.status >= 500) {
        setMessages(previous => previous.map(item => item === message ? {
          ...item, famGoal: { ...proposal, status: "unknown" },
          text: `${item.text}\nThe server did not confirm the outcome. Check Fam goals before retrying.`,
        } : item));
        return;
      }
      if (!response.ok || data?.success !== true || !jsonObject(data.goal)) {
        const error = typeof data?.error === "string" ? data.error : "The Fam goal proposal could not be submitted.";
        setMessages(previous => previous.map(item => item === message ? {
          ...item, famGoal: { ...proposal, status: "failed" }, text: `${item.text}\n${error}`,
        } : item));
        return;
      }
      setMessages(previous => previous.map(item => item === message ? {
        ...item, famGoal: { ...proposal, status: "submitted" },
        text: `${item.text}\nProposed “${proposal.description}” to ${proposal.famName}. Fam members still need to vote.`,
      } : item));
    } catch {
      setMessages(previous => previous.map(item => item === message ? {
        ...item, famGoal: { ...proposal, status: "unknown" },
        text: `${item.text}\nI couldn’t verify whether the goal proposal was submitted. Check Fam goals before retrying.`,
      } : item));
    } finally { setSendingFamGoal(null); }
  };
  const submitFamGoalVote = async (message: Message) => {
    const proposal = message.famGoalVote;
    if (!proposal || proposal.status || sendingFamGoalVote) return;
    setSendingFamGoalVote(proposal.goalId);
    try {
      const response = await fetch(`/api/fam/goals/${encodeURIComponent(proposal.goalId)}/vote`, { method: "POST",
        headers: { "Content-Type": "application/json", "X-GitGud-Account": userId },
        body: JSON.stringify({ approve: proposal.approve }) });
      const data = jsonObject(await response.json().catch(() => null));
      if (response.status >= 500) {
        setMessages(previous => previous.map(item => item === message ? {
          ...item, famGoalVote: { ...proposal, status: "unknown" },
          text: `${item.text}\nThe server did not confirm the vote outcome. Check Fam goals before retrying.`,
        } : item));
        return;
      }
      if (!response.ok || data?.success !== true || typeof data.activated !== "boolean") {
        const error = typeof data?.error === "string" ? data.error : "The Fam goal vote could not be confirmed.";
        setMessages(previous => previous.map(item => item === message ? {
          ...item, famGoalVote: { ...proposal, status: "failed" }, text: `${item.text}\n${error}`,
        } : item));
        return;
      }
      const activated = data.activated;
      setMessages(previous => previous.map(item => item === message ? {
        ...item, famGoalVote: { ...proposal, status: "submitted", activated },
        text: `${item.text}\nYour ${proposal.approve ? "approval" : "opposition"} vote was recorded${activated ? "; the Fam goal is now active" : ""}.`,
      } : item));
    } catch {
      setMessages(previous => previous.map(item => item === message ? {
        ...item, famGoalVote: { ...proposal, status: "unknown" },
        text: `${item.text}\nI couldn’t verify the vote. Check this goal in Fam before retrying.`,
      } : item));
    } finally { setSendingFamGoalVote(null); }
  };
  const contributeToFamGoal = async (message: Message) => {
    const proposal = message.famGoalContribution;
    if (!proposal || (proposal.status && proposal.status !== "unknown") || sendingFamContribution) return;
    const key = `goal:${proposal.goalId}`;
    setSendingFamContribution(key);
    try {
      const response = await fetch(`/api/fam/goals/${encodeURIComponent(proposal.goalId)}/contribute`, {
        method: "POST", headers: { "Content-Type": "application/json", "X-GitGud-Account": userId },
        body: JSON.stringify({ amount: proposal.amount, operationId: proposal.operationId }),
      });
      const data = jsonObject(await response.json().catch(() => null));
      if (response.status >= 500) {
        setMessages(previous => previous.map(item => item === message ? {
          ...item, famGoalContribution: { ...proposal, status: "unknown" },
          text: `${item.text}\nThe server did not confirm the contribution. Check Fam goals before retrying.`,
        } : item));
        return;
      }
      if (!response.ok || data?.success !== true || typeof data.currentValue !== "number" || typeof data.completed !== "boolean") {
        const error = typeof data?.error === "string" ? data.error : "The Fam goal contribution could not be confirmed.";
        setMessages(previous => previous.map(item => item === message ? {
          ...item, famGoalContribution: { ...proposal, status: "failed" }, text: `${item.text}\n${error}`,
        } : item));
        return;
      }
      setMessages(previous => previous.map(item => item === message ? {
        ...item, famGoalContribution: { ...proposal, status: "submitted", completed: data.completed === true },
        text: `${item.text}\nAdded ${proposal.amount} to “${proposal.description}” in ${proposal.famName}; progress is ${data.currentValue}/${proposal.targetValue}${data.completed === true ? " and the goal is complete" : ""}.`,
      } : item));
    } catch {
      setMessages(previous => previous.map(item => item === message ? {
        ...item, famGoalContribution: { ...proposal, status: "unknown" },
        text: `${item.text}\nI couldn’t verify the contribution. Check Fam goals before retrying.`,
      } : item));
    } finally { setSendingFamContribution(null); }
  };
  const contributeToFamChallenge = async (message: Message) => {
    const proposal = message.famChallengeContribution;
    if (!proposal || (proposal.status && proposal.status !== "unknown") || sendingFamContribution) return;
    const key = `challenge:${proposal.challengeId}`;
    setSendingFamContribution(key);
    try {
      const response = await fetch(`/api/fam/challenges/${encodeURIComponent(proposal.challengeId)}/contribute`, {
        method: "POST", headers: { "Content-Type": "application/json", "X-GitGud-Account": userId },
        body: JSON.stringify({ amount: proposal.amount, operationId: proposal.operationId }),
      });
      const data = jsonObject(await response.json().catch(() => null));
      if (response.status >= 500) {
        setMessages(previous => previous.map(item => item === message ? {
          ...item, famChallengeContribution: { ...proposal, status: "unknown" },
          text: `${item.text}\nThe server did not confirm the challenge contribution. Check Fam challenges before retrying.`,
        } : item));
        return;
      }
      if (!response.ok || data?.success !== true || typeof data.challengerProgress !== "number" ||
          typeof data.opponentProgress !== "number" || !(typeof data.winnerId === "string" || data.winnerId === null)) {
        const error = typeof data?.error === "string" ? data.error : "The Fam challenge contribution could not be confirmed.";
        setMessages(previous => previous.map(item => item === message ? {
          ...item, famChallengeContribution: { ...proposal, status: "failed" }, text: `${item.text}\n${error}`,
        } : item));
        return;
      }
      const completed = data.winnerId !== null;
      const userProgress = proposal.userIsChallenger ? data.challengerProgress : data.opponentProgress;
      const otherProgress = proposal.userIsChallenger ? data.opponentProgress : data.challengerProgress;
      setMessages(previous => previous.map(item => item === message ? {
        ...item, famChallengeContribution: { ...proposal, status: "submitted", completed },
        text: `${item.text}\nAdded ${proposal.amount} to your ${proposal.metric} progress in ${proposal.famName}.${completed ? " The challenge is complete." : ` Progress: you ${userProgress}/${proposal.target}, other member ${otherProgress}/${proposal.target}.`}`,
      } : item));
    } catch {
      setMessages(previous => previous.map(item => item === message ? {
        ...item, famChallengeContribution: { ...proposal, status: "unknown" },
        text: `${item.text}\nI couldn’t verify the challenge contribution. Check Fam before retrying.`,
      } : item));
    } finally { setSendingFamContribution(null); }
  };
  const sendFamChallenge = async (message: Message) => {
    const proposal = message.famChallenge;
    if (!proposal || proposal.status || sendingFamChallenge) return;
    const key = `${proposal.famId}:${proposal.opponentId}`;
    setSendingFamChallenge(key);
    try {
      const response = await fetch(`/api/fam/${encodeURIComponent(proposal.famId)}/challenges`, { method: "POST",
        headers: { "Content-Type": "application/json", "X-GitGud-Account": userId },
        body: JSON.stringify({ opponentId: proposal.opponentId, metric: proposal.metric, target: proposal.target }) });
      const data = jsonObject(await response.json().catch(() => null));
      if (response.status >= 500) {
        setMessages(previous => previous.map(item => item === message ? {
          ...item, famChallenge: { ...proposal, status: "unknown" },
          text: `${item.text}\nThe server did not confirm whether the challenge was sent. Check Fam challenges before retrying.`,
        } : item));
        return;
      }
      if (!response.ok || data?.success !== true || !jsonObject(data.challenge)) {
        const error = typeof data?.error === "string" ? data.error : "The Fam challenge could not be sent.";
        setMessages(previous => previous.map(item => item === message ? {
          ...item, famChallenge: { ...proposal, status: "failed" }, text: `${item.text}\n${error}`,
        } : item));
        return;
      }
      setMessages(previous => previous.map(item => item === message ? {
        ...item, famChallenge: { ...proposal, status: "sent" },
        text: `${item.text}\nChallenge sent to ${proposal.opponentName} in ${proposal.famName}; they can accept or decline it.`,
      } : item));
    } catch {
      setMessages(previous => previous.map(item => item === message ? {
        ...item, famChallenge: { ...proposal, status: "unknown" },
        text: `${item.text}\nI couldn’t verify whether the challenge was sent. Check Fam challenges before retrying.`,
      } : item));
    } finally { setSendingFamChallenge(null); }
  };
  const respondToFamChallenge = async (message: Message) => {
    const proposal = message.famChallengeResponse;
    if (!proposal || proposal.status || respondingFamChallenge) return;
    setRespondingFamChallenge(proposal.challengeId);
    try {
      const response = await fetch(`/api/fam/challenges/${encodeURIComponent(proposal.challengeId)}/respond`, {
        method: "POST", headers: { "Content-Type": "application/json", "X-GitGud-Account": userId },
        body: JSON.stringify({ action: proposal.action }),
      });
      const data = jsonObject(await response.json().catch(() => null));
      if (response.status >= 500) {
        setMessages(previous => previous.map(item => item === message ? { ...item,
          famChallengeResponse: { ...proposal, status: "unknown" },
          text: `${item.text}\nThe server did not confirm your response. Check the challenge in Fam before trying again.`,
        } : item));
        return;
      }
      if (!response.ok || data?.success !== true) {
        const error = typeof data?.error === "string" ? data.error : "The challenge response could not be confirmed.";
        setMessages(previous => previous.map(item => item === message ? { ...item,
          famChallengeResponse: { ...proposal, status: "failed" }, text: `${item.text}\n${error}`,
        } : item));
        return;
      }
      setMessages(previous => previous.map(item => item === message ? { ...item,
        famChallengeResponse: { ...proposal, status: "resolved" },
        text: `${item.text}\nYou ${proposal.action === "accept" ? "accepted" : "declined"} ${proposal.challengerName}’s challenge.`,
      } : item));
    } catch {
      setMessages(previous => previous.map(item => item === message ? { ...item,
        famChallengeResponse: { ...proposal, status: "unknown" },
        text: `${item.text}\nI couldn’t verify your response. Check the challenge in Fam before trying again.`,
      } : item));
    } finally { setRespondingFamChallenge(null); }
  };
  const runRoutine = async (message: Message) => {
    const proposal = message.routineRun;
    if (!proposal || proposal.status === "COMPLETED" || runningRoutine) return;
    const requestId = proposal.requestId ?? crypto.randomUUID();
    const runKey = `${proposal.id}:${requestId}`;
    setRunningRoutine(runKey);
    setMessages(previous => previous.map(item => item === message
      ? { ...item, routineRun: { ...proposal, requestId, error: undefined } } : item));
    try {
      const data = await runRoutineWithDeviceActions(userId, proposal.id, { confirmed: true, expectedVersion: proposal.version, requestId,
          ...(proposal.runId && ["FAILED", "PARTIALLY_COMMITTED", "AWAITING_APPROVAL"].includes(proposal.status ?? "")
            ? { resumeRunId: proposal.runId, resumeConfirmed: true } : {}) });
      const status = data.status;
      const pendingApprovals = Array.isArray(data.results) ? data.results.flatMap((value: unknown) => {
        const row = jsonObject(value); const result = jsonObject(row?.result);
        return typeof result?.approvalId === "string" && Array.isArray(result.changes)
          ? [{ approvalId: result.approvalId, changes: result.changes as Approval["changes"] }] : [];
      }) : [];
      setMessages(previous => previous.map(item => item === message || (item.routineRun?.id === proposal.id && item.routineRun.requestId === requestId)
        ? { ...item, workflowId: typeof data.workflowId === "string" ? data.workflowId : item.workflowId,
          workflowStatus: status, approvals: pendingApprovals.length ? [ ...(item.approvals ?? []), ...pendingApprovals ] : item.approvals,
          routineRun: { ...proposal, requestId, runId: typeof data.runId === "string" ? data.runId : proposal.runId, status, error: typeof data.error === "string" ? data.error : undefined } } : item));
      if (status === "COMPLETED") await reconcile();
    } catch (error) {
      setMessages(previous => previous.map(item => item === message || (item.routineRun?.id === proposal.id && item.routineRun.requestId === requestId)
        ? { ...item, routineRun: { ...proposal, requestId, error: error instanceof Error ? error.message : "Routine run status is unknown. Retry to reconcile." } } : item));
    } finally { setRunningRoutine(null); }
  };
  const checkWorkflowStatus = async (message: Message) => {
    if (!message.requestId) return;
    const workflow = await fetchAssistantWorkflow(userId, message.requestId);
    if (!workflow || typeof workflow.status !== "string") {
      setMessages(previous => previous.map(item => item === message ? { ...item, text: `${item.text}\nI could not retrieve the saved action status. Check your connection and try again.` } : item));
      return;
    }
    const steps = Array.isArray(workflow.steps) ? workflow.steps.flatMap(value => {
      const step = jsonObject(value);
      return typeof step?.capabilityId === "string" && typeof step.state === "string"
        ? [`${step.capabilityId.replace(/^assistant\.tool\./, "").replaceAll("_", " ")} (${step.state.toLowerCase().replaceAll("_", " ")})`] : [];
    }) : [];
    const names = Array.isArray(workflow.operations) ? workflow.operations.flatMap(operation => {
      const row = jsonObject(operation);
      return typeof row?.tool === "string" ? [row.tool.replaceAll("_", " ")] : [];
    }) : [];
    const recorded = steps.length ? steps : names;
    const detail = recorded.length ? ` Recorded steps: ${recorded.join(", ")}.` : " No task action receipt is recorded.";
    const approvals = Array.isArray(workflow.approvals) ? workflow.approvals.flatMap(value => {
      const row = jsonObject(value);
      return typeof row?.approvalId === "string" && Array.isArray(row.changes)
        ? [{ approvalId: row.approvalId, changes: row.changes as Approval["changes"] }] : [];
    }) : [];
    setMessages(previous => previous.map(item => item === message ? { ...item, workflowId: typeof workflow.workflowId === "string" ? workflow.workflowId : item.workflowId,
      workflowStatus: workflow.status as string, outcomeUnknown: workflow.status === "OUTCOME_UNKNOWN" || workflow.status === "PARTIALLY_COMMITTED",
      approvals: approvals.length ? approvals : item.approvals,
      text: `${item.text}\nSaved workflow status: ${String(workflow.status).toLowerCase().replaceAll("_", " ")}.${detail}` } : item));
  };
  const [open, setOpen] = useState(false);
  useEffect(() => { if (openRequest > 0) setOpen(true); }, [openRequest]);
  const [voiceState, setVoiceState] = useState<VoiceState>("idle");
  const [liveTranscript, setLiveTranscript] = useState("");
  const [speechPaused, setSpeechPaused] = useState(false);
  const [onlineAI, setOnlineAI] = useState(false);
  const [onlineAIError, setOnlineAIError] = useState("");
  const [followUp, setFollowUp] = useState(true);
  const [followUpTimeout, setFollowUpTimeout] = useState(DEFAULT_FOLLOW_UP_TIMEOUT);
  const [recognitionTimeoutMs, setRecognitionTimeoutMs] = useState(30_000);
  const [silenceTimeoutMs, setSilenceTimeoutMs] = useState(2_000);
  const [wakeState, setWakeState] = useState("off");
  const [wakeEnabled, setWakeEnabled] = useState(false);
  const [wakeError, setWakeError] = useState("");
  const [wakeRequested, setWakeRequested] = useState(false);
  const [wakeCommand, setWakeCommand] = useState("");
  const [wakeConfidence, setWakeConfidence] = useState<number | undefined>();
  const [availableFrom, setAvailableFrom] = useState("09:00");
  const [availableUntil, setAvailableUntil] = useState("18:00");
  const [input, setInput] = useState("");
  const [timetableDocument, setTimetableDocument] = useState<ExtractedTimetableDocument | null>(null);
  const [extractingDocument, setExtractingDocument] = useState(false);
  const documentInput = useRef<HTMLInputElement>(null);
  const [chatNotice, setChatNotice] = useState("");
  const [exporting, setExporting] = useState(false);
  const [sessionSyncEnabled, setSessionSyncEnabled] = useState(false);
  const [sessionSyncLoaded, setSessionSyncLoaded] = useState(false);
  const sessionSyncReady = useRef(false);
  const composer = useRef<HTMLTextAreaElement>(null);
  const followUpExpiry = useRef<number | null>(null);
  const followUpTimer = useRef<number | null>(null);
  const followUpStorageKey = `gitgud-assistant-follow-up-${userId}`;
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(followUpStorageKey) || "null");
      if (saved && typeof saved === "object") {
        setFollowUp(saved.enabled !== false);
        setFollowUpTimeout(normalizeFollowUpTimeout(saved.timeoutMs));
        setRecognitionTimeoutMs(normalizeRecognitionTimeout(saved.recognitionTimeoutMs));
        setSilenceTimeoutMs(normalizeSilenceTimeout(saved.silenceTimeoutMs));
      }
    } catch { /* Keep the safe defaults for this app session. */ }
  }, [followUpStorageKey]);
  useEffect(() => {
    try { localStorage.setItem(followUpStorageKey, JSON.stringify({ enabled: followUp, timeoutMs: followUpTimeout, recognitionTimeoutMs, silenceTimeoutMs })); }
    catch { /* Voice remains usable for this app session. */ }
  }, [followUp, followUpTimeout, recognitionTimeoutMs, silenceTimeoutMs, followUpStorageKey]);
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
  async function selectTimetableDocument(file?: File) {
    if (!file || extractingDocument) return;
    setExtractingDocument(true);
    setChatNotice("Reading the timetable on this device…");
    try {
      const extracted = await extractTimetableDocument(file);
      setTimetableDocument(extracted);
      setChatNotice(`Read ${extracted.pages} page${extracted.pages === 1 ? "" : "s"} locally. Extracted text is sent only when you choose to use online AI.`);
    } catch (error) {
      setTimetableDocument(null);
      setChatNotice(error instanceof Error ? error.message : "Could not read this timetable file.");
    } finally {
      setExtractingDocument(false);
      if (documentInput.current) documentInput.current.value = "";
    }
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
      return Array.isArray(saved) && saved.length ? saved.filter(session => session && typeof session.id === "string" && Array.isArray(session.messages))
        .map(session => ({ ...session, starred: session.starred === true, updatedAt: typeof session.updatedAt === "string" ? session.updatedAt : new Date().toISOString() }))
        : [{ id: crypto.randomUUID(), starred: false, messages: [], updatedAt: new Date().toISOString() }];
    } catch { return [{ id: crypto.randomUUID(), starred: false, messages: [], updatedAt: new Date().toISOString() }]; }
  });
  const [sessionId, setSessionId] = useState(() => sessions[0].id);
  const previousSessionId = useRef(sessionId);
  const [messages, setMessages] = useState<Message[]>(() => sessions[0].messages || []);
  useEffect(() => {
    if (previousSessionId.current === sessionId) return;
    previousSessionId.current = sessionId;
    setTimetableDocument(null);
    setChatNotice("");
  }, [sessionId]);
  useEffect(() => {
    setSessions(previous => previous.map(session => session.id === sessionId ? { ...session, messages, updatedAt: new Date().toISOString() } : session));
  }, [messages, sessionId]);
  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(sessions)); } catch { /* Chat remains available for this app session. */ }
  }, [sessions, storageKey]);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/assistant/sessions", { headers: { "X-GitGud-Account": userId }, cache: "no-store" });
        const data = jsonObject(await response.json().catch(() => null));
        if (!response.ok || typeof data?.enabled !== "boolean") throw new Error();
        if (cancelled) return;
        setSessionSyncEnabled(data.enabled);
        if (data.enabled) {
          const remote = normalizeAssistantSessions(data.sessions);
          if (remote.error) throw new Error();
          const local = normalizeAssistantSessions(syncableSessions(sessions));
          const merged = mergeAssistantSessions(local.sessions, remote.sessions);
          const localById = new Map(sessions.map(session => [session.id, session]));
          const next = merged.map(session => {
            const current = localById.get(session.id);
            return current && Date.parse(current.updatedAt) >= Date.parse(session.updatedAt)
              ? current : { ...session, messages: session.messages as Message[] };
          });
          setSessions(next);
          const active = next.find(session => session.id === sessionId);
          if (active) setMessages(active.messages);
        }
      } catch {
        if (!cancelled) setChatNotice("Saved chats could not sync. This device still has its local copy.");
      } finally { sessionSyncReady.current = true; if (!cancelled) setSessionSyncLoaded(true); }
    })();
    return () => { cancelled = true; };
  // Load remote state once per signed-in account; local changes are uploaded by the next effect.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);
  useEffect(() => {
    if (!sessionSyncEnabled || !sessionSyncReady.current) return;
    const timer = window.setTimeout(() => {
      void fetch("/api/assistant/sessions", { method: "PUT", headers: { "Content-Type": "application/json", "X-GitGud-Account": userId },
        body: JSON.stringify({ sessions: syncableSessions(sessions) }) })
        .then(async response => {
          const data = jsonObject(await response.json().catch(() => null));
          if (!response.ok || !Array.isArray(data?.sessions)) throw new Error();
        })
        .catch(() => setChatNotice("Chat sync paused. Your messages remain saved on this device."));
    }, 700);
    return () => window.clearTimeout(timer);
  }, [sessionSyncEnabled, sessions, userId]);
  async function changeSessionSync(enabled: boolean) {
    try {
      const response = await fetch("/api/assistant/sessions", { method: "PATCH", headers: { "Content-Type": "application/json", "X-GitGud-Account": userId },
        body: JSON.stringify({ enabled }) });
      const data = jsonObject(await response.json().catch(() => null));
      if (!response.ok || data?.enabled !== enabled) throw new Error(typeof data?.error === "string" ? data.error : "Could not change chat sync.");
      sessionSyncReady.current = true;
      setSessionSyncLoaded(true);
      setSessionSyncEnabled(enabled);
      setChatNotice(enabled ? "Chat sync is on. Saved conversations will sync across your signed-in devices." : "Chat sync is off. Server copies were deleted; this device keeps its local chats.");
    } catch (error) { setChatNotice(error instanceof Error ? error.message : "Could not change chat sync."); }
  }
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
    const next = { id: crypto.randomUUID(), starred: false, messages: [], updatedAt: new Date().toISOString() };
    setSessions(previous => [next, ...previous.filter(session => session.starred || session.id === sessionId)]);
    setSessionId(next.id);
    setMessages([]);
  }
  const messageList = useRef<HTMLDivElement>(null);
  const stopListenRef = useRef<(() => void) | null>(null);
  const voiceSession = useRef(new VoiceSessionController());
  const busy = useRef(false);
  const onlineRequest = useRef<AbortController | null>(null);
  const activeRequestId = useRef<string | null>(null);
  async function setOnlineAIEnabled(enabled: boolean) {
    setOnlineAIError("");
    if (!enabled) {
      setOnlineAI(false);
      onlineRequest.current?.abort();
    }
    try {
      const response = await fetch("/api/assistant/connection", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-GitGud-Account": userId },
        body: JSON.stringify({ enabled }),
      });
      const data = jsonObject(await response.json().catch(() => null));
      if (!response.ok || data?.enabled !== enabled) {
        throw new Error(typeof data?.error === "string" ? data.error : "Could not save the online AI setting.");
      }
      setOnlineAI(enabled);
    } catch (error) {
      if (enabled) setOnlineAI(false);
      setOnlineAIError(error instanceof Error ? error.message : "Could not save the online AI setting.");
    }
  }
  function endFollowUpSession() {
    followUpExpiry.current = null;
    if (followUpTimer.current !== null) window.clearTimeout(followUpTimer.current);
    followUpTimer.current = null;
  }
  function scheduleFollowUpExpiry() {
    if (followUpTimer.current !== null) window.clearTimeout(followUpTimer.current);
    const expiresAt = followUpExpiry.current;
    if (expiresAt === null) return;
    const expireWhenIdle = () => {
      const currentExpiry = followUpExpiry.current;
      if (currentExpiry !== null && isFollowUpSessionActive(currentExpiry, Date.now())) {
        followUpTimer.current = window.setTimeout(expireWhenIdle, Math.max(0, currentExpiry - Date.now()));
        return;
      }
      followUpExpiry.current = null;
      followUpTimer.current = null;
      // A follow-up window limits how long Skar waits between turns. It must
      // not truncate a recognizer that is already capturing the user's turn.
      if (stopListenRef.current) return;
      setVoiceState(current => current === "listening" ? "idle" : current);
    };
    followUpTimer.current = window.setTimeout(expireWhenIdle, Math.max(0, expiresAt - Date.now()));
  }
  function beginFollowUpSession() {
    endFollowUpSession();
    if (!followUp) return;
    followUpExpiry.current = followUpExpiresAt(Date.now(), followUpTimeout);
    scheduleFollowUpExpiry();
  }
  function refreshFollowUpSession() {
    if (!followUp || followUpExpiry.current === null) return;
    followUpExpiry.current = followUpExpiresAt(Date.now(), followUpTimeout);
    scheduleFollowUpExpiry();
  }
  function setFollowUpEnabled(enabled: boolean) {
    if (!enabled) {
      endFollowUpSession();
      stopListenRef.current?.();
      stopListenRef.current = null;
      setVoiceState(current => current === "listening" ? "idle" : current);
    }
    setFollowUp(enabled);
  }
  const conversation = useRef<{ taskId?: string; recentList?: boolean; request?: TaskCommand; choices?: TaskChoice[];
    moveTarget?: string; offer?: FollowUpOffer; reason?: string }>({});
  const wakeAvailable = embedded && androidWake.supported();
  const rearmWake = useEffectEvent(() => {
    if ((voiceState === "idle" || voiceState === "error") && !wakeRequested && !busy.current && !stopListenRef.current) {
      void androidWake.resume().catch(() => {});
    }
  });
  const landedFromWake = useEffectEvent((command?: string, confidence?: number) => {
    onWake?.();
    if (command?.trim()) { setWakeConfidence(confidence); setWakeCommand(command.trim()); }
    else setWakeRequested(true);
  });
  const listenFromWake = useEffectEvent(async () => {
    setWakeRequested(false);
    if (busy.current || stopListenRef.current) return;
    beginFollowUpSession();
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
      if (status.openedFromWake) landedFromWake(status.wakeCommand, status.wakeConfidence);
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

  async function retryWake() {
    setWakeError("");
    try {
      await androidWake.resume();
      setWakeState("preparing");
    } catch (error) {
      setWakeError(error instanceof Error ? error.message : String((error as { message?: string })?.message ?? "Background listening could not restart."));
    }
  }

  useEffect(() => {
    if (visible && messageList.current) messageList.current.scrollTop = messageList.current.scrollHeight;
  }, [visible, messages]);

  useEffect(() => {
    function endListening() {
      endFollowUpSession();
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

  const clearAssistantStateOnUnmount = useEffectEvent(() => {
    conversation.current = {};
    if (onlineRequest.current && activeRequestId.current) void cancelOnlineRequest();
  });
  useEffect(() => () => clearAssistantStateOnUnmount(), []);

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
    setSpeechPaused(false);
    setVoiceState(spoken ? "speaking" : "idle");
    if (!spoken) {
      voiceSession.current.transition("idle");
      return;
    }
    if (spoken) {
      voiceSession.current.transition("speaking");
      void speakText(cleanSpokenText(reply)).then(() => {
        voiceSession.current.transition(allowFollowUp && followUp && !document.hidden ? "follow-up" : "idle");
        setVoiceState("idle");
        if (allowFollowUp && !document.hidden && !busy.current) {
          beginFollowUpSession();
          beginListening();
        }
      }).catch(() => {
        voiceSession.current.transition("error");
        endFollowUpSession();
        setVoiceState(current => current === "speaking" ? "idle" : current);
      });
    }
  }

  async function scheduleReminderFromChat(text: string, spoken: boolean) {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    const parsed = parseReminderRequest(text, new Date(), timeZone);
    if (!parsed) {
      const reply = "What date and time should I remind you? Say something like ‘remind me to call home tomorrow at 8 PM’ or ‘in 15 minutes’. I need an explicit time.";
      setMessages(previous => [...previous, { role: "assistant", text: reply }]);
      speakReply(reply, spoken, false);
      return;
    }
    if (!supportsDeviceReminders()) {
      const reply = "Timed reminders are available in the Android app. This browser cannot confirm a background notification, so I haven’t saved this as scheduled.";
      setMessages(previous => [...previous, { role: "assistant", text: reply }]);
      speakReply(reply, spoken, false);
      return;
    }

    try {
      const clientRequestId = crypto.randomUUID();
      const response = await fetch("/api/assistant/reminders", { method: "POST",
        headers: { "Content-Type": "application/json", "X-GitGud-Account": userId },
        body: JSON.stringify({ ...parsed, clientRequestId }) });
      const data = jsonObject(await response.json().catch(() => null));
      const record = jsonObject(data?.reminder);
      if (!response.ok || typeof record?.id !== "string" || typeof record.title !== "string" || typeof record.scheduledAt !== "string") {
        throw new Error(typeof data?.error === "string" ? data.error : "Could not save the reminder.");
      }
      const scheduled = await scheduleDeviceReminder({ reminderId: record.id, title: record.title, scheduledAt: record.scheduledAt, repeatDays: typeof record.repeatDays === "string" ? record.repeatDays : undefined });
      const receiptResponse = await fetch(`/api/assistant/reminders/${encodeURIComponent(record.id)}/delivery`, {
        method: "POST", headers: { "Content-Type": "application/json", "X-GitGud-Account": userId },
        body: JSON.stringify({ deviceId: scheduled.deviceId, notificationId: scheduled.notificationId, notificationIds: scheduled.notificationIds, status: scheduled.ok ? "scheduled" : "failed" }),
      });
      await receiptResponse.json().catch(() => null);
      if (!scheduled.ok) {
        const reply = `${scheduled.error}${receiptResponse.ok ? " No notification was scheduled." : " The saved reminder could not be synced; check your reminder list before retrying."}`;
        setMessages(previous => [...previous, { role: "assistant", text: reply }]);
        speakReply(reply, spoken, false);
        return;
      }
      const when = new Date(record.scheduledAt);
      const suffix = receiptResponse.ok ? "Android accepted the local schedule; system timing and battery settings can delay delivery." :
        "Android accepted the local schedule, but GitGud could not confirm the server receipt.";
      const weekdays = reminderDaysLabel(typeof record.repeatDays === "string" ? record.repeatDays : null);
      const reply = weekdays
        ? `Scheduled “${record.title}” every ${weekdays} at ${when.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}. ${suffix}`
        : `Scheduled “${record.title}” for ${when.toLocaleString()}. ${suffix}`;
      setMessages(previous => [...previous, { role: "assistant", text: reply, reminder: {
        id: record.id as string, title: record.title as string, scheduledAt: record.scheduledAt as string,
        repeatDays: typeof record.repeatDays === "string" ? record.repeatDays : null,
        deviceId: scheduled.deviceId, notificationId: scheduled.notificationId,
        notificationIds: scheduled.notificationIds,
      } }]);
      speakReply(reply, spoken, false);
    } catch (error) {
      const reply = error instanceof Error ? error.message : "Could not schedule that reminder.";
      setMessages(previous => [...previous, { role: "assistant", text: reply }]);
      speakReply(reply, spoken, false);
    }
  }

  async function runHabitReminderWorkflow(message: Message) {
    const initial = message.habitWorkflow;
    if (!initial || runningHabitWorkflow) return;
    if (initial.status === "complete" || initial.status === "cancelled") return;
    const key = initial.reminderRequestId;
    const save = (updates: Partial<HabitReminderWorkflow>, text?: string) => {
      workflow = { ...workflow, ...updates };
      setMessages(previous => previous.map(item => item.habitWorkflow?.reminderRequestId === key
        ? { ...item, ...(text ? { text } : {}), habitWorkflow: workflow } : item));
    };
    let workflow: HabitReminderWorkflow = { ...initial, status: "running", error: undefined };
    setRunningHabitWorkflow(key);
    save({ status: "running", error: undefined });
    try {
      if (!supportsDeviceReminders()) throw new Error("This workflow needs the Android app to register a real background reminder. No changes were made.");
      if (!navigator.onLine) throw new Error("Connect to the internet before applying this plan. No changes were made.");

      if (!workflow.taskSaved) {
        const snapshot = await getOfflineSnapshot(userId);
        const existing = snapshot.tasks.find(task => task.id === workflow.taskId);
        if (existing) {
          if (existing.title !== workflow.title || existing.type !== "WEEKLY" ||
              String(existing.repeatDays ?? "") !== workflow.repeatDays || Number(existing.allocatedDuration ?? 0) !== workflow.durationMinutes) {
            throw new Error("The saved task ID has different details. I stopped to avoid changing the wrong task.");
          }
          save({ taskSaved: true });
        } else {
          const created = await createTask({ id: workflow.taskId, title: workflow.title, type: "WEEKLY",
            repeatDays: workflow.repeatDays, allocatedDuration: workflow.durationMinutes, frequency: 1, tier: "C", category: "LIFE" });
          if (!created?.success) throw new Error("The habit could not be saved. No reminder or occurrence change was attempted.");
          save({ taskSaved: true });
        }
      }

      await synchronizeNow(userId);
      const taskSync = await getSyncStatus(userId);
      if (taskSyncBlocksOnlinePlanning(taskSync)) throw new Error("The habit is saved on this device, but its account sync is unresolved. Check sync status before continuing; this same plan can safely resume.");

      const reminderResponse = await fetch("/api/assistant/reminders", { method: "POST",
        headers: { "Content-Type": "application/json", "X-GitGud-Account": userId },
        body: JSON.stringify({ title: workflow.title, scheduledAt: workflow.reminderAt, timeZone: workflow.reminderTimeZone,
          repeatDays: workflow.repeatDays, taskId: workflow.taskId, clientRequestId: workflow.reminderRequestId }) });
      const reminderData = jsonObject(await reminderResponse.json().catch(() => null));
      const reminderRecord = jsonObject(reminderData?.reminder);
      if (!reminderResponse.ok || typeof reminderRecord?.id !== "string" || typeof reminderRecord.title !== "string" || typeof reminderRecord.scheduledAt !== "string") {
        throw new Error(typeof reminderData?.error === "string" ? reminderData.error : "GitGud did not confirm the reminder record. The saved habit remains; retry this plan to reconcile.");
      }
      save({ reminderId: reminderRecord.id });

      if (!workflow.reminderScheduled) {
        const scheduled = await scheduleDeviceReminder({ reminderId: reminderRecord.id, title: reminderRecord.title,
          scheduledAt: reminderRecord.scheduledAt, repeatDays: workflow.repeatDays, notificationIds: workflow.notificationIds });
        if (!scheduled.ok) throw new Error(`${scheduled.error} The habit is saved; the reminder and Sunday exception can be retried from this plan.`);
        workflow = { ...workflow, reminderScheduled: true, reminderDeviceId: scheduled.deviceId,
          notificationId: scheduled.notificationId, notificationIds: scheduled.notificationIds };
        save({ reminderScheduled: true, reminderDeviceId: scheduled.deviceId,
          notificationId: scheduled.notificationId, notificationIds: scheduled.notificationIds });
      }

      const delivery = await fetch(`/api/assistant/reminders/${encodeURIComponent(reminderRecord.id)}/delivery`, {
        method: "POST", headers: { "Content-Type": "application/json", "X-GitGud-Account": userId },
        body: JSON.stringify({ deviceId: workflow.reminderDeviceId, notificationId: workflow.notificationId,
          notificationIds: workflow.notificationIds, status: "scheduled" }),
      });
      if (!delivery.ok) throw new Error("Android accepted the reminder schedule, but GitGud could not save its device receipt. Retry this plan to reconcile before continuing.");

      if (!workflow.occurrenceSkipped) {
        const [year, month, day] = workflow.skipDate.split("-").map(Number);
        const occurrenceDate = new Date(year, month - 1, day, 12, 0, 0, 0);
        const skipped = await setHabitOccurrenceSkipped({ taskId: workflow.taskId, instanceId: workflow.skipInstanceId,
          skipped: true, occurrenceDate });
        if (!skipped?.success) throw new Error("Habit and reminder are saved, but the Sunday exception was not confirmed. Retry this plan to apply the remaining step.");
        save({ occurrenceSkipped: true });
      }
      await synchronizeNow(userId);
      const finalSync = await getSyncStatus(userId);
      if (taskSyncBlocksOnlinePlanning(finalSync)) throw new Error("All requested changes were queued, but account sync is still unresolved. Check the sync indicator before relying on the plan.");
      const skippedDay = new Date(`${workflow.skipDate}T12:00:00`);
      const done = `Done. “${workflow.title}” is a daily ${workflow.durationMinutes}-minute habit, its daily reminder is scheduled for ${new Date(workflow.reminderAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}, and only ${skippedDay.toLocaleDateString()} is skipped.`;
      save({ status: "complete", error: undefined }, done);
      speakReply(done, false, false);
      router.refresh();
    } catch (error) {
      const detail = error instanceof Error ? error.message : "The workflow did not finish.";
      save({ status: "partial", error: detail }, `This plan stopped before all steps were confirmed. ${detail}`);
    } finally {
      setRunningHabitWorkflow(null);
    }
  }

  async function listRemindersFromChat(spoken: boolean) {
    try {
      const response = await fetch("/api/assistant/reminders", { headers: { "X-GitGud-Account": userId }, cache: "no-store" });
      const data = jsonObject(await response.json().catch(() => null));
      if (!response.ok || !Array.isArray(data?.reminders)) throw new Error(typeof data?.error === "string" ? data.error : "Could not load reminders.");
      const deviceId = supportsDeviceReminders() ? reminderDeviceId() : undefined;
      const reminders = data.reminders.flatMap(value => {
        const item = jsonObject(value);
        if (!item || typeof item.id !== "string" || typeof item.title !== "string" || typeof item.scheduledAt !== "string") return [];
        const deliveries = Array.isArray(item.deliveries) ? item.deliveries : [];
        const delivery = deviceId ? deliveries.map(jsonObject).find(entry => entry?.deviceId === deviceId && entry.status === "scheduled") : undefined;
        return [{ id: item.id, title: item.title, scheduledAt: item.scheduledAt, repeatDays: typeof item.repeatDays === "string" ? item.repeatDays : null,
          status: typeof item.status === "string" ? item.status : "PENDING_DELIVERY",
          deviceId: delivery?.deviceId as string | undefined,
          notificationId: typeof delivery?.notificationId === "number" ? delivery.notificationId : undefined,
          notificationIds: Array.isArray(delivery?.notificationIds) ? delivery.notificationIds.filter((id): id is number => typeof id === "number") : undefined,
          lastAction: typeof delivery?.lastAction === "string" ? delivery.lastAction : null,
          snoozedUntil: typeof delivery?.snoozedUntil === "string" ? delivery.snoozedUntil : null }];
      });
      const text = reminders.length ? `You have ${reminders.length} saved reminder${reminders.length === 1 ? "" : "s"}.` : "You have no active reminders.";
      setMessages(previous => [...previous, { role: "assistant", text, reminderList: reminders }]);
      speakReply(text, spoken, false);
    } catch (error) {
      const text = error instanceof Error ? error.message : "Could not load reminders.";
      setMessages(previous => [...previous, { role: "assistant", text }]);
      speakReply(text, spoken, false);
    }
  }

  async function cancelReminderFromRequest(title: string | null, spoken: boolean) {
    let localCancelled = false;
    try {
      const response = await fetch("/api/assistant/reminders", { headers: { "X-GitGud-Account": userId }, cache: "no-store" });
      const data = jsonObject(await response.json().catch(() => null));
      if (!response.ok || !Array.isArray(data?.reminders)) throw new Error("I couldn’t load your reminders, so nothing was cancelled.");
      const deviceId = supportsDeviceReminders() ? reminderDeviceId() : undefined;
      const reminders = data.reminders.flatMap(value => {
        const item = jsonObject(value);
        if (!item || typeof item.id !== "string" || typeof item.title !== "string" || typeof item.scheduledAt !== "string") return [];
        const deliveries = Array.isArray(item.deliveries) ? item.deliveries : [];
        const delivery = deviceId ? deliveries.map(jsonObject).find(entry => entry?.deviceId === deviceId && entry.status === "scheduled") : undefined;
        return [{ id: item.id, title: item.title, scheduledAt: item.scheduledAt,
          repeatDays: typeof item.repeatDays === "string" ? item.repeatDays : null,
          status: typeof item.status === "string" ? item.status : "PENDING_DELIVERY",
          deviceId: delivery?.deviceId as string | undefined,
          notificationId: typeof delivery?.notificationId === "number" ? delivery.notificationId : undefined,
          notificationIds: Array.isArray(delivery?.notificationIds) ? delivery.notificationIds.filter((id): id is number => typeof id === "number") : undefined,
          lastAction: typeof delivery?.lastAction === "string" ? delivery.lastAction : null,
          snoozedUntil: typeof delivery?.snoozedUntil === "string" ? delivery.snoozedUntil : null }];
      });
      const normalizedTitle = (value: string) => value.normalize("NFKC").toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
      const candidates = title ? reminders.filter(item => normalizedTitle(item.title) === normalizedTitle(title)) : [];
      if (!title) {
        const text = reminders.length ? `Which reminder should I cancel? ${reminders.map(item => `“${item.title}”`).join(", ")}.` : "You have no active reminders to cancel.";
        setMessages(previous => [...previous, { role: "assistant", text, reminderList: reminders }]);
        speakReply(text, spoken, false);
        return;
      }
      if (candidates.length !== 1) {
        const text = candidates.length > 1 ? "More than one reminder has that title. Open your reminder list and choose the exact one." :
          `I couldn’t find one active reminder named “${title}”. Nothing was cancelled.`;
        setMessages(previous => [...previous, { role: "assistant", text, reminderList: reminders }]);
        speakReply(text, spoken, false);
        return;
      }
      const item = candidates[0];
      if (!item.deviceId || !item.notificationIds?.length) {
        const text = supportsDeviceReminders() ? `“${item.title}” is not scheduled on this device, so I left it unchanged.`
          : "Reminder cancellation needs the Android device that owns its notification. Nothing was changed.";
        setMessages(previous => [...previous, { role: "assistant", text, reminderList: reminders }]);
        speakReply(text, spoken, false);
        return;
      }
      const cancelled = await Promise.all(item.notificationIds.map(cancelDeviceReminder));
      if (cancelled.some(ok => !ok)) throw new Error("I couldn’t confirm cancellation on this device. The saved reminder is unchanged.");
      localCancelled = true;
      const deleteResponse = await fetch(`/api/assistant/reminders/${encodeURIComponent(item.id)}`, {
        method: "DELETE", headers: { "Content-Type": "application/json", "X-GitGud-Account": userId },
        body: JSON.stringify({ deviceId: item.deviceId }),
      });
      const outcome = jsonObject(await deleteResponse.json().catch(() => null));
      if (!deleteResponse.ok) throw new Error(typeof outcome?.error === "string" ? outcome.error : "The local notification was cancelled, but saved reminder state could not be updated.");
      const text = outcome?.localOnly === true ? `Cancelled “${item.title}” on this device; it may still be scheduled on another device.` : `Cancelled “${item.title}” on this device.`;
      setMessages(previous => [...previous, { role: "assistant", text, reminderList: reminders.map(row => row.id === item.id ? { ...row, cancelled: true, otherDevicesScheduled: outcome?.localOnly === true } : row) }]);
      speakReply(text, spoken, false);
    } catch (error) {
      const detail = error instanceof Error ? error.message : "I couldn’t confirm reminder cancellation.";
      const text = localCancelled ? `The notification was cancelled on this device, but I couldn’t update the saved reminder: ${detail}` : detail;
      setMessages(previous => [...previous, { role: "assistant", text }]);
      speakReply(text, spoken, false);
    }
  }

  async function cancelListedReminder(message: Message, item: NonNullable<Message["reminderList"]>[number]) {
    if (!item.deviceId || !item.notificationId || item.cancelled) return;
    const ids = item.notificationIds?.length ? item.notificationIds : [item.notificationId];
    const cancelled = await Promise.all(ids.map(cancelDeviceReminder));
    if (cancelled.some(ok => !ok)) return;
    try {
      const response = await fetch(`/api/assistant/reminders/${encodeURIComponent(item.id)}`, {
        method: "DELETE", headers: { "Content-Type": "application/json", "X-GitGud-Account": userId },
        body: JSON.stringify({ deviceId: item.deviceId }),
      });
      if (!response.ok) throw new Error("Cancelled on this device, but the saved schedule could not be updated.");
      const result = jsonObject(await response.json().catch(() => null));
      setMessages(previous => previous.map(entry => entry === message ? {
        ...entry, reminderList: entry.reminderList?.map(reminder => reminder.id === item.id ? {
          ...reminder, cancelled: true, otherDevicesScheduled: result?.localOnly === true,
        } : reminder),
      } : entry));
    } catch (error) {
      setMessages(previous => previous.map(entry => entry === message ? {
        ...entry, text: `${entry.text}\n${error instanceof Error ? error.message : "Could not update the saved reminder."}`,
        reminderList: entry.reminderList?.map(reminder => reminder.id === item.id ? { ...reminder, deviceCancelled: true } : reminder),
      } : entry));
    }
  }

  async function cancelReminderFromChat(message: Message) {
    const reminder = message.reminder;
    if (!reminder || reminder.cancelled) return;
    const ids = reminder.notificationIds?.length ? reminder.notificationIds : [reminder.notificationId];
    const localResults = await Promise.all(ids.map(cancelDeviceReminder));
    if (localResults.some(ok => !ok)) {
      setMessages(previous => previous.map(item => item === message ? { ...item, text: `${item.text}\nCould not confirm cancellation on this device.` } : item));
      return;
    }
    try {
      const response = await fetch(`/api/assistant/reminders/${encodeURIComponent(reminder.id)}`, {
        method: "DELETE", headers: { "Content-Type": "application/json", "X-GitGud-Account": userId },
        body: JSON.stringify({ deviceId: reminder.deviceId }),
      });
      if (!response.ok) throw new Error("The notification was cancelled on this device, but its server state could not be updated.");
      const result = jsonObject(await response.json().catch(() => null));
      setMessages(previous => previous.map(item => item === message ? {
        ...item, text: `${item.text}\n${result?.localOnly === true ? "Cancelled on this device; another device still has it scheduled." : "Cancelled on this device."}`,
        reminder: { ...reminder, cancelled: true, otherDevicesScheduled: result?.localOnly === true },
      } : item));
    } catch (error) {
      setMessages(previous => previous.map(item => item === message ? {
        ...item, text: `${item.text}\n${error instanceof Error ? error.message : "The server state could not be updated."}`,
        reminder: { ...reminder, deviceCancelled: true },
      } : item));
    }
  }

  const sendMessage = async (text: string, spoken = false, buttonChoice?: TaskChoice,
    importedDocument: ExtractedTimetableDocument | null = timetableDocument, speechConfidence?: number) => {
    const trimmed = text.trim();
    if (!trimmed || busy.current) return;
    const sensitiveActionReply = unsupportedSensitiveActionReply(trimmed);
    if (sensitiveActionReply) {
      setMessages(previous => [...previous, { role: "assistant", text: sensitiveActionReply }]);
      speakReply(sensitiveActionReply, spoken, false);
      return;
    }
    busy.current = true;
    setVoiceState("thinking");
    const contextMessages = messages.filter(message => !message.issue);
    if (messages.at(-1)?.issue && contextMessages.at(-1)?.role === "user" && contextMessages.at(-1)?.text === trimmed) {
      contextMessages.pop();
    }
    const history = contextMessages.slice(-ASSISTANT_HISTORY_MAX_MESSAGES).map((m) => ({ role: m.role,
      content: routineDraftHistoryContent(m.text, m.routineDraft) }));
    const requestId = crypto.randomUUID();
    let requestSent = false;
    const promptMessage: Message = { role: "user", text: importedDocument ? `${trimmed}\n[Timetable document: ${importedDocument.name}]` : trimmed, requestId };
    const latestAssistant = [...messages].reverse().find(message => message.role === "assistant");
    const latestPendingApprovals = (latestAssistant?.approvals ?? []).filter(action => !action.applied && !action.stale);
    const approvalFollowUp = parseApprovalFollowUp(trimmed, Boolean(latestAssistant && latestPendingApprovals.length === 1));
    if (latestAssistant && latestPendingApprovals.length === 1 && approvalFollowUp) {
      if (spoken && !voiceSession.current.isConfidentForApproval(speechConfidence)) {
        const reply = "I didn’t hear a clear enough confirmation. The proposed action is still waiting; please say approve again clearly or use the button.";
        setMessages(previous => [...previous, promptMessage, { role: "assistant", text: reply }]);
        voiceSession.current.transition("idle");
        busy.current = false;
        setVoiceState("idle");
        return;
      }
      busy.current = true;
      setVoiceState("thinking");
      setMessages(previous => [...previous, promptMessage]);
      setInput("");
      const approvalId = latestPendingApprovals[0].approvalId;
      if (approvalFollowUp === "approve") {
        await approve(approvalId);
      } else {
        try {
          const response = await fetch("/api/assistant/approve/cancel", { method: "POST",
            headers: { "Content-Type": "application/json", "X-GitGud-Account": userId }, body: JSON.stringify({ approvalId }) });
          const result = jsonObject(await response.json().catch(() => null));
          if (!response.ok) throw new Error(typeof result?.error === "string" ? result.error : "I couldn’t confirm cancellation.");
          setMessages(previous => previous.map(message => message === latestAssistant ? { ...message,
            approvals: message.approvals?.map(action => action.approvalId === approvalId ? { ...action, stale: true } : action) } : message));
          setMessages(previous => [...previous, { role: "assistant", text: "Cancelled that pending approval. No proposed changes were applied." }]);
        } catch (error) {
          setMessages(previous => [...previous, { role: "assistant", text: error instanceof Error ? error.message : "I couldn’t confirm cancellation." }]);
        }
      }
      busy.current = false;
      setVoiceState("idle");
      voiceSession.current.transition("idle");
      return;
    }
    // A new prompt may correct or replace an unapproved plan. Expire all pending previews
    // before the next request so an older plan cannot still be approved afterward.
    const staleApprovals = messages.flatMap(message =>
      (message.approvals ?? []).filter(action => !action.applied && !action.stale).map(action => action.approvalId));
    setMessages((prev) => [...prev.map(message => ({
      ...message,
      ...(message.approvals ? { approvals: message.approvals.map(action => action.applied ? action : { ...action, stale: true }) } : {}),
      ...(message.choices || message.deleteProposal || message.offer ? { choices: undefined, deleteProposal: undefined, offer: undefined } : {}),
    })),
      promptMessage]);
    setInput("");
    if (staleApprovals.length) {
      const invalidations = await Promise.all(staleApprovals.map(async approvalId => {
        try {
          const response = await fetch("/api/assistant/approve/cancel", { method: "POST",
            headers: { "Content-Type": "application/json", "X-GitGud-Account": userId },
            body: JSON.stringify({ approvalId }) });
          return response.ok;
        } catch { return false; }
      }));
      if (invalidations.some(ok => !ok)) setMessages(previous => [...previous, { role: "assistant",
        text: "I marked the previous previews as superseded here, but could not confirm that GitGud expired every old approval. Do not approve an older proposal; request a fresh preview." }]);
    }

    if (isRepeatResponseRequest(trimmed)) {
      const previous = [...contextMessages].reverse().find(message => message.role === "assistant" && !message.issue && message.text.trim());
      const reply = previous?.text ?? "I haven’t answered anything in this chat yet.";
      setMessages(current => [...current, { role: "assistant", text: reply }]);
      busy.current = false;
      speakReply(reply, spoken, false);
      return;
    }

    if (isStopSpeakingRequest(trimmed)) {
      stopSpeaking();
      setSpeechPaused(false);
      endFollowUpSession();
      stopListenRef.current?.();
      stopListenRef.current = null;
      const reply = "Okay, I’ll stop speaking.";
      setMessages(current => [...current, { role: "assistant", text: reply }]);
      busy.current = false;
      setVoiceState("idle");
      return;
    }

    if (isWaitRequest(trimmed)) {
      if (voiceState === "speaking" && pauseSpeaking()) {
        setSpeechPaused(true);
        setVoiceState("idle");
        setMessages(current => [...current, { role: "assistant", text: "Paused. Say ‘continue’ to resume speaking, or ‘stop talking’ to stop." }]);
      } else {
        const reply = "I’m here. Take your time; I haven’t sent or changed anything.";
        setMessages(current => [...current, { role: "assistant", text: reply }]);
        speakReply(reply, spoken, false);
      }
      busy.current = false;
      return;
    }

    if (isContinueSpeakingRequest(trimmed)) {
      if (speechPaused && resumeSpeaking()) {
        setSpeechPaused(false);
        setVoiceState("speaking");
      } else {
        const reply = "There isn’t a paused spoken reply to continue.";
        setMessages(current => [...current, { role: "assistant", text: reply }]);
        speakReply(reply, spoken, false);
      }
      busy.current = false;
      return;
    }

    try {
      const phrase = normalizeUtterance(trimmed);
      const lower = phrase.toLowerCase();
      const pendingRoutineDraft = [...messages].reverse().find(message => message.role === "assistant" &&
        message.routineDraft && !message.routineDraft.saved && !message.routineDraft.cancelled);
      const pendingRoutine = pendingRoutineDraft?.routineDraft;
      const routineFollowUp = pendingRoutine ? parseRoutineDraftFollowUp(phrase, pendingRoutine.name) : null;
      if (pendingRoutineDraft && pendingRoutine && routineFollowUp === "save") {
        const saved = await saveRoutineDraft(pendingRoutineDraft);
        if (!saved) { busy.current = false; return; }
        setMessages(previous => [...previous, { role: "assistant", text: `I saved “${pendingRoutine.name}”. You can now ask me to run it; I’ll show a separate run preview.` }]);
        busy.current = false;
        speakReply(`I saved ${pendingRoutine.name}.`, spoken, false);
        return;
      }
      if (pendingRoutineDraft && pendingRoutine && routineFollowUp === "cancel") {
        setMessages(previous => previous.map(item => item === pendingRoutineDraft && item.routineDraft
          ? { ...item, routineDraft: { ...item.routineDraft, cancelled: true } } : item));
        setMessages(previous => [...previous, { role: "assistant", text: `I cancelled the unsaved “${pendingRoutine.name}” draft. It was not saved.` }]);
        busy.current = false;
        return;
      }
      if (pendingRoutineDraft && pendingRoutine && routineFollowUp === "run") {
        const reply = `“${pendingRoutine.name}” is still an unsaved draft. Save it first, then ask me to run it. I haven’t created a second routine.`;
        setMessages(previous => [...previous, { role: "assistant", text: reply }]);
        busy.current = false;
        speakReply(reply, spoken, false);
        return;
      }
      const preferenceCommand = parsePreferenceCommand(phrase);
      if (preferenceCommand) {
        let reply = "I couldn’t load saved preferences. No preferences or tasks were changed.";
        try {
          const response = await fetch("/api/assistant/memory", { headers: { "X-GitGud-Account": userId }, cache: "no-store" });
          const data = jsonObject(await response.json().catch(() => null));
          if (!response.ok || !Array.isArray(data?.memories)) throw new Error(typeof data?.error === "string" ? data.error : "Preferences are unavailable.");
          const memories = data.memories.flatMap(value => { const row = jsonObject(value); return row && typeof row.id === "string" &&
            typeof row.content === "string" && typeof row.scope === "string" ? [{ id: row.id, content: row.content, scope: row.scope }] : []; });
          if (preferenceCommand.kind === "read") {
            const terms = preferenceCommand.query?.toLocaleLowerCase().split(/\s+/).filter(word => word.length > 2) ?? [];
            const matches = preferenceCommand.query ? memories.filter(item => terms.some(term => item.content.toLocaleLowerCase().includes(term))) : memories;
            reply = matches.length ? `${data.enabled ? "Saved preferences" : "Saved preferences (memory is currently off)"}:\n${matches.map(item => `• ${item.content}`).join("\n")}`
              : data.enabled ? "I couldn’t find a matching saved preference." : "Skar memory is off, so no preferences are currently available to use.";
          } else {
            const target = preferenceCommand.target.toLocaleLowerCase();
            const refersToPriorPreference = /^(?:that|this|it|that preference|this preference|the preference)$/.test(target);
            const priorAssistantText = [...messages].reverse().find(item => item.role === "assistant")?.text.toLocaleLowerCase() ?? "";
            const referenced = refersToPriorPreference ? memories.filter(item => priorAssistantText.includes(item.content.toLocaleLowerCase())) : [];
            const matches = refersToPriorPreference
              ? referenced.length === 1 ? referenced : memories.length === 1 ? memories : []
              : memories.filter(item => item.content.toLocaleLowerCase() === target || item.content.toLocaleLowerCase().includes(target));
            if (matches.length !== 1) reply = matches.length ? `I found ${matches.length} matching preferences. Tell me the exact saved wording to change or remove.`
              : refersToPriorPreference ? "I can’t tell which saved preference you mean. Name the preference, and I’ll leave all data unchanged until then."
                : "I couldn’t find that saved preference. I haven’t changed or deleted anything.";
            else if (preferenceCommand.kind === "remove") {
              const removed = await fetch("/api/assistant/memory", { method: "DELETE", headers: { "Content-Type": "application/json", "X-GitGud-Account": userId }, body: JSON.stringify({ id: matches[0].id }) });
              const result = jsonObject(await removed.json().catch(() => null));
              reply = removed.ok && result?.deleted === true ? `Removed the saved preference “${matches[0].content}”. No task was changed.`
                : typeof result?.error === "string" ? result.error : "I couldn’t confirm the preference removal.";
            } else if (!data.enabled) reply = "Skar memory is off, so I didn’t update the saved preference. Turn memory on in Assistant settings first.";
            else {
              const updated = await fetch("/api/assistant/memory", { method: "PUT", headers: { "Content-Type": "application/json", "X-GitGud-Account": userId },
                body: JSON.stringify({ id: matches[0].id, content: preferenceCommand.content, scope: matches[0].scope }) });
              const result = jsonObject(await updated.json().catch(() => null)); const record = jsonObject(result?.memory);
              reply = updated.ok && typeof record?.content === "string" ? `Updated that saved preference to “${record.content}”. No task was changed.`
                : typeof result?.error === "string" ? result.error : "I couldn’t confirm the preference update.";
            }
          }
        } catch (error) { reply = error instanceof Error ? error.message : reply; }
        setMessages(previous => [...previous, { role: "assistant", text: reply }]);
        busy.current = false;
        speakReply(reply, spoken, false);
        return;
      }
      if (/^(?:skar[, ]+)?remember(?: that)? i (?:prefer|like|want)\b/i.test(trimmed)) {
        const preference = explicitPreferenceFromUtterance(trimmed);
        let reply = "I couldn’t save that preference. Check that it is under 500 characters and doesn’t include a password, key, token, or payment number.";
        if (preference) {
          const scope = /\b(?:study|class|schedule|morning|evening|time|weekday|weekend)\b/i.test(preference) ? "schedule" :
            /\b(?:focus|break|task|work session)\b/i.test(preference) ? "focus" :
              /\b(?:reply|answer|explain|short|detailed|tone|language)\b/i.test(preference) ? "communication" : "general";
          try {
            const response = await fetch("/api/assistant/memory", { method: "POST",
              headers: { "Content-Type": "application/json", "X-GitGud-Account": userId },
              body: JSON.stringify({ content: preference, scope }) });
            const result = jsonObject(await response.json().catch(() => null));
            const savedMemory = jsonObject(result?.memory);
            reply = response.ok && typeof savedMemory?.id === "string" && savedMemory.content === preference
              ? `Saved that preference: “${savedMemory.content}”. I’ll use it in relevant requests when Skar memory is enabled.` : response.status === 409 ?
              "Skar memory is off, so I didn’t save that preference. I can still use it during this conversation; it won’t be carried into future chats." :
              typeof result?.error === "string" ? result.error : "Could not save that preference.";
          } catch { reply = "Could not reach GitGud to save that preference."; }
        }
        setMessages(prev => [...prev, { role: "assistant", text: reply }]);
        speakReply(reply, spoken, false);
        return;
      }
      if (isPreferenceManagementMutation(trimmed)) {
        const reply = "I haven’t changed or deleted any tasks. To manage saved preferences, open Assistant settings → Skar memory; when memory is off, preferences remain only in this conversation.";
        setMessages(prev => [...prev, { role: "assistant", text: reply }]);
        speakReply(reply, spoken, false);
        return;
      }
      const asksPreviousOutcome = /^(?:did that happen|did it happen|did you do that|was that saved|did it save|did it go through)$/.test(lower);
      const asksWhatChanged = /^(?:what exactly did you change|what did you change|what exactly changed|what changes did you make)$/.test(lower);
      const targetOperation = (asksPreviousOutcome || asksWhatChanged)
        ? [...messages].reverse().find(message => message.role === "assistant" && message.requestId &&
          (asksWhatChanged ? message.approvals?.some(action => action.applied) || ["COMMITTED", "COMPLETED", "PARTIALLY_COMMITTED"].includes(message.workflowStatus ?? "")
            : message.outcomeUnknown)) : undefined;
      const uncertainRequest = targetOperation;
      if (uncertainRequest?.requestId) {
        const [actions, workflow] = await Promise.all([
          fetchActionReceipt(userId, uncertainRequest.requestId), fetchAssistantWorkflow(userId, uncertainRequest.requestId),
        ]);
        const recoveredApprovals = Array.isArray(workflow?.approvals) ? workflow.approvals.flatMap(value => {
          const row = jsonObject(value);
          return typeof row?.approvalId === "string" && Array.isArray(row.changes)
            ? [{ approvalId: row.approvalId, changes: row.changes as Approval["changes"] }] : [];
        }) : [];
        if (recoveredApprovals.length) setMessages(previous => previous.map(item => item === uncertainRequest ? { ...item, approvals: recoveredApprovals,
          workflowId: typeof workflow?.workflowId === "string" ? workflow.workflowId : item.workflowId, workflowStatus: "AWAITING_APPROVAL" } : item));
        const changedDetails = actions?.flatMap(action => (action.changes ?? []).flatMap(change => {
          const fields = change.fields.map(field => {
            const label = field.field.replace(/[A-Z]/g, letter => ` ${letter.toLowerCase()}`);
            const value = typeof field.value === "string" ? field.value : String(field.value);
            return `${label}: ${value}`;
          });
          return fields.length ? [`${change.title ? `“${change.title}”` : "Task"} — ${fields.join(", ")}`] : [];
        })) ?? [];
        const reply = asksWhatChanged
          ? changedDetails.length ? `I verified these saved changes: ${changedDetails.join("; ")}.` : recoveredApprovals.length
            ? "That request is still awaiting approval; no change has been committed yet."
            : workflow?.status === "OUTCOME_UNKNOWN" || workflow?.status === "PARTIALLY_COMMITTED"
              ? "I can’t confirm every change yet. The workflow has a partial or uncertain outcome; check its status before retrying."
              : "I couldn’t find a confirmed change for that request, so I won’t guess what changed."
          : recoveredApprovals.length
          ? "I found the saved preview. Review it here and approve it if you still want those changes."
          : actions?.length
          ? `Yes. I verified ${actions.map(action => action.title ? `“${action.title}”` : action.tool.replaceAll("_", " ")).join(" and ")} was saved.`
          : workflow?.status === "PARTIALLY_COMMITTED"
            ? "Some steps were saved and others did not finish. Check the action status on the earlier message before retrying."
            : workflow?.status === "FAILED"
              ? "I found no saved action for that request. You can try again now."
              : workflow?.status === "COMMITTED" || workflow?.status === "COMPLETED"
                ? "The request completed. I found no task write in its saved action receipts."
          : actions
            ? "I found no completed direct task action for that request. It could still have produced an approval proposal, so check the chat and your task list before trying again."
            : "I can’t verify that request right now. Check your connection and ask me again before retrying the action.";
        setMessages(prev => [...prev, { role: "assistant", text: reply }]);
        speakReply(reply, spoken);
        return;
      }
      const habitWorkflowDraft = parseHabitReminderWorkflow(trimmed, new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
      if (habitWorkflowDraft) {
        const notificationIds = new Set<number>();
        while (notificationIds.size < 8) notificationIds.add((crypto.getRandomValues(new Uint32Array(1))[0] % 2_000_000_000) + 1);
        const habitWorkflow: HabitReminderWorkflow = {
          ...habitWorkflowDraft,
          taskId: `local_${crypto.randomUUID()}`,
          skipInstanceId: `local_${crypto.randomUUID()}`,
          reminderRequestId: crypto.randomUUID(),
          notificationIds: [...notificationIds],
          status: "preview",
        };
        const day = new Date(`${habitWorkflow.skipDate}T12:00:00`);
        const reply = `Here’s the plan: create “${habitWorkflow.title}” as a daily ${habitWorkflow.durationMinutes}-minute habit, remind you every day at ${new Date(habitWorkflow.reminderAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}, and skip only ${day.toLocaleDateString()}’s occurrence. The habit remains daily on other dates.`;
        setMessages(previous => [...previous, { role: "assistant", text: reply, habitWorkflow }]);
        speakReply(reply, spoken, false);
        return;
      }
      if (isReminderListRequest(phrase)) {
        await listRemindersFromChat(spoken);
        return;
      }
      const cancelReminder = parseReminderCancellation(phrase);
      if (cancelReminder) {
        await cancelReminderFromRequest(cancelReminder.title, spoken);
        return;
      }
      if (isReminderRequest(phrase)) {
        await scheduleReminderFromChat(trimmed, spoken);
        return;
      }
      const context = conversation.current;
      const reference = taskReference(phrase);
      const affirmative = /^(?:yes|sure|that one|go ahead)$/.test(lower);
      const candidate = buttonChoice ? context.choices?.find(item => item === buttonChoice) :
        typeof reference === "number" ? context.choices?.[reference] :
        affirmative && context.choices?.length === 1 ? context.choices[0] : undefined;
      const timetablePattern = /\b(?:time\s?table|class schedule|VTOP|VL\d{8,})\b/i;
      const hasDayAndPeriod = /\b(?:mon|tue|wed|thu|fri|sat|sun)(?:day|sday|nesday|rsday|urday)?\b/i.test(trimmed) &&
        /\b\d{1,2}:\d{2}\s*(?:am|pm)?\s*(?:[-–—]|to)\s*\d{1,2}:\d{2}\b/i.test(trimmed);
      const timetableRequest = Boolean(importedDocument) || timetablePattern.test(trimmed) || hasDayAndPeriod ||
        (/\b(?:add|save|import|put)\b.*\b(?:all|those|them|these|it)\b/i.test(trimmed) &&
          history.some(turn => turn.role === "user" && timetablePattern.test(turn.content)));
      const themeSelection = parseThemeCommand(phrase, THEME_CATALOG);
      const appearanceCommand = parseAppearanceCommand(phrase);
      const ruleCommand = parseAssistantRuleCommand(trimmed);
      const parsedFocusAudioControl = parseFocusAudioCommand(phrase);
      const parsedFocusControl = !parsedFocusAudioControl ? parseFocusCommand(phrase) : null;
      const parsedAudioControl = !parsedFocusAudioControl && !parsedFocusControl ? parseAudioCommand(phrase) : null;
      const localInterpretation = interpretLocalRequest(trimmed);
      const interpretedCommand: LocalCommand | null = localInterpretation.intent === "unresolved" ? null :
        localInterpretation.actions.length === 1 ? localInterpretation.actions[0] :
        localInterpretation.actions.length > 1 ? { kind: "compound", actions: localInterpretation.actions as Extract<LocalCommand, { kind: "compound" }>["actions"] } : null;
      let command: LocalCommand | null = timetableRequest || themeSelection || ruleCommand || parsedFocusAudioControl || parsedFocusControl || parsedAudioControl ? null :
        candidate && context.request ? context.request : interpretedCommand ?? parseLocalCommand(trimmed);
      if (!command && affirmative && !context.choices && context.offer) command = context.offer.command;
      const day = lower.match(/^(?:(?:and|what about|how about|for) )?(today|tomorrow)$/)?.[1] as "today" | "tomorrow" | undefined;
      if (!command && day) {
        if (context.moveTarget) command = { kind: "move", target: context.moveTarget, day };
        else if (context.recentList) command = { kind: "list", list: day };
      }
      const moveTarget = !command && (phrase.match(/^put (.+) off$/i)?.[1] ??
        phrase.match(/^push (.+) back$/i)?.[1] ?? phrase.match(/^(?:move|reschedule|push|put off|bump) (.+)$/i)?.[1]);
      const destination = !command ? parseNavigationCommand(phrase) : null;
      const audioControl = !command ? parsedAudioControl : null;
      const focusAudioControl = !command ? parsedFocusAudioControl : null;
      const focusControl = !command ? parsedFocusControl : null;
      const simpleLocalControl = !/\b(?:and|also|then|but|except|unless|while)\b/i.test(phrase) &&
        Boolean(themeSelection || appearanceCommand || destination || ruleCommand || audioControl || focusControl || focusAudioControl);
      const route = localCommandRoute(trimmed, command, { onlineEnabled: onlineAI, history: history.map(turn => turn.content),
        hasPendingChoices: Boolean(context.choices?.length && !candidate), hasIncompleteMoveTarget: Boolean(moveTarget) });
      const runParsedLocalControl = simpleLocalControl &&
        (route.route === "local" || route.reason === "no-complete-local-command");
      const themeReply = runParsedLocalControl && themeSelection ? `Set the appearance to ${themeSelection.name}.` : null;
      if (runParsedLocalControl && themeSelection) updateTheme({ skin: themeSelection.id as (typeof THEME_CATALOG)[number]["id"] });
      const appearanceReply = appearanceCommand ? appearanceCommand.kind === "wallpaper"
        ? `${appearanceCommand.enabled ? "Showing" : "Hiding"} theme wallpapers.`
        : `${appearanceCommand.enabled ? "Enabled" : "Disabled"} character animations.` : null;
      if (runParsedLocalControl && appearanceCommand) updateTheme(appearanceCommand.kind === "wallpaper"
        ? { showWallpaper: appearanceCommand.enabled } : { animateCharacters: appearanceCommand.enabled });
      const deviceReply = runParsedLocalControl && !command && (themeReply || appearanceReply || (destination ? onNavigate?.(destination) : null)) ||
        (runParsedLocalControl && !command && await runLocal?.(lower));
      const explanation = /^(?:why|why that one|how did you pick that)$/.test(lower) ? context.reason : undefined;
      if (timetableRequest && !onlineAI) {
        setMessages(prev => [...prev, { role: "assistant", text: "Turn on online AI to interpret a timetable." }]);
        setInput(trimmed);
        return;
      }
      if (!timetableRequest && (deviceReply || (command && route.route === "local") || (moveTarget && route.route === "local") ||
        (context.choices && route.route === "local") || explanation || (!onlineAI && route.route === "clarify"))) {
        const reply = explanation ? { text: explanation } : deviceReply ? { text: deviceReply } : command ?
          await runLocalTaskCommand(userId, command,
            "target" in command && /^this\b/i.test(command.target) ? selectedTask?.id ?? context.taskId : context.taskId ?? selectedTask?.id,
            candidate) :
          moveTarget ? { text: "When should I move it, today or tomorrow?" } :
          /^(?:no|cancel|never mind)$/.test(lower) ? { text: "Okay. I’ll leave it as it is." } :
          context.choices && !/^(?:no|cancel|never mind)$/.test(lower) ?
            { text: "Which of those tasks did you mean? Say its number or tap it.", choices: context.choices, command: context.request } :
          !onlineAI && route.route === "clarify" && route.reason !== "no-complete-local-command" ?
            { text: "This request needs online AI to interpret safely. Turn it on in Assistant settings, or rephrase it as one supported offline action. I haven’t changed anything." } :
            { text: "I’m not sure what you’d like me to do. I can find your next task, change your plans, or add something to your list. Which would help?" };
        conversation.current = /^(?:no|cancel|never mind)$/.test(lower) ? {} : {
          // A contextual task reference is valid only when this reply itself
          // identifies one task. Never let an old entity leak across a newer
          // list, status, or unrelated answer.
          taskId: reply.taskId ?? (moveTarget && taskReference(moveTarget) === "current" ? context.taskId : undefined),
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
      // A fresh online request must not inherit stale local choices or move targets.
      if (route.route !== "local" && !candidate) conversation.current = {};
      const uid = getActiveOfflineUserId();
      const requestDomains = conversationContextDomains(history.map(turn => ({ content: turn.content })), trimmed);
      const controller = new AbortController();
      onlineRequest.current = controller;
      activeRequestId.current = requestId;
      let pendingSyncCount = 0;
      if (uid && assistantRequestNeedsTaskState(requestDomains)) {
        let syncStatus;
        try {
          syncStatus = await flushTaskStateBeforeOnlinePlanning(
            () => getSyncStatus(uid), () => synchronizeNow(uid), controller.signal,
          );
        } catch (error) {
          if (controller.signal.aborted) throw error;
          setMessages(prev => [...prev, { role: "assistant", text: "I couldn’t sync your latest task changes, so I haven’t planned or changed anything. Check your connection and sync status, then try again." }]);
          setInput(trimmed);
          setVoiceState("idle");
          return;
        }
        if (taskSyncBlocksOnlinePlanning(syncStatus)) {
          const conflicts = syncStatus.conflicts.length;
          setMessages(prev => [...prev, { role: "assistant", text: conflicts > 0
            ? `Your task changes still have ${conflicts} sync conflict${conflicts === 1 ? "" : "s"}. I haven’t planned or changed anything; resolve the conflict and try again.`
            : "Your task changes are still waiting to sync. I haven’t planned or changed anything; try again when sync finishes." }]);
          setInput(trimmed);
          setVoiceState("idle");
          return;
        }
        pendingSyncCount = syncStatus.pendingCount;
      }
      const todayAt = (time: string) => {
        const date = new Date();
        const [hour, minute] = time.split(":").map(Number);
        date.setHours(hour, minute, 0, 0);
        return date.toISOString();
      };
      const availabilityWindows = Array.from({ length: 14 }, (_, offset) => {
        const start = new Date();
        start.setDate(start.getDate() + offset);
        const [startHour, startMinute] = availableFrom.split(":").map(Number);
        start.setHours(startHour, startMinute, 0, 0);
        const end = new Date(start);
        const [endHour, endMinute] = availableUntil.split(":").map(Number);
        end.setHours(endHour, endMinute, 0, 0);
        if (end <= start) end.setDate(end.getDate() + 1);
        return { start: start.toISOString(), end: end.toISOString() };
      });
      if (uid && assistantRequestNeedsTaskState(requestDomains)) {
        const latestSyncStatus = await flushTaskStateBeforeOnlinePlanning(
          () => getSyncStatus(uid), () => synchronizeNow(uid), controller.signal,
        );
        if (taskSyncBlocksOnlinePlanning(latestSyncStatus)) {
          const conflicts = latestSyncStatus.conflicts.length;
          setMessages(prev => [...prev, { role: "assistant", text: conflicts > 0
            ? `Your task changes still have ${conflicts} sync conflict${conflicts === 1 ? "" : "s"}. I haven’t planned or changed anything; resolve the conflict and try again.`
            : "Your task changes are still waiting to sync. I haven’t planned or changed anything; try again when sync finishes." }]);
          setInput(trimmed);
          setVoiceState("idle");
          return;
        }
        pendingSyncCount = latestSyncStatus.pendingCount;
      }
      requestSent = true;
      const res = await fetch("/api/assistant/chat", {
        signal: controller.signal,
        method: "POST",
        headers: { "Content-Type": "application/json", "X-GitGud-Account": userId },
        body: JSON.stringify({ message: trimmed, requestId,
          ...(importedDocument && { attachment: { name: importedDocument.name, text: importedDocument.text } }),
          scene: { screen: activeScreen, selectedTaskId: selectedTask?.id,
          activeDate: new Date().toISOString(), availability: { start: todayAt(availableFrom), end: todayAt(availableUntil) },
          availabilityWindows, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, pendingSyncCount }, history }),
      });
      const data = jsonObject(await res.json().catch(() => null));
      const reply = typeof data?.reply === "string" ? data.reply : typeof data?.error === "string" ? data.error
        : res.ok ? "GitGud received an empty or unreadable response. Try again." : `GitGud couldn’t finish the request (HTTP ${res.status}).`;
      let issue = typeof data?.issue === "string" ? data.issue :
        !res.ok || typeof data?.reply !== "string" ? `http-${res.status}` : undefined;
      const results = (Array.isArray(data?.toolResults) ? data.toolResults : []).flatMap(value => {
        const record = jsonObject(value);
        return typeof record?.tool === "string" ? [{ tool: record.tool, ok: record.ok === true, result: jsonObject(record.result) }] : [];
      });
      const approvals = results.flatMap(({ ok, result }) => ok && typeof result?.approvalId === "string" && Array.isArray(result.changes)
        ? [{ approvalId: result.approvalId, changes: result.changes as Approval["changes"] }] : []);
      const bulkMoveSummary = results.flatMap(({ ok, result }) => {
        const summary = jsonObject(result?.bulkMoveSummary);
        if (!ok || !summary || typeof summary.targetDate !== "string" || !Array.isArray(summary.included) || !Array.isArray(summary.excluded)) return [];
        const included = summary.included.flatMap(value => {
          const row = jsonObject(value);
          return typeof row?.id === "string" && typeof row.title === "string" ? [{ id: row.id, title: row.title }] : [];
        });
        const excluded = summary.excluded.flatMap(value => {
          const row = jsonObject(value);
          return typeof row?.id === "string" && typeof row.title === "string" && typeof row.reason === "string"
            ? [{ id: row.id, title: row.title, reason: row.reason }] : [];
        });
        return [{ included, excluded, targetDate: summary.targetDate }];
      })[0];
      const routineDraft = results.flatMap(({ ok, result }) => {
        const draft = jsonObject(result?.routineDraft);
        if (!ok || typeof draft?.name !== "string" || !Array.isArray(draft.steps) || !Array.isArray(draft.preview)) return [];
        const steps = draft.steps.flatMap(value => {
          const step = jsonObject(value); const input = jsonObject(step?.input);
          return typeof step?.capabilityId === "string" && input ? [{ capabilityId: step.capabilityId, input }] : [];
        });
        const preview = draft.preview.flatMap(value => {
          const row = jsonObject(value); const rowInput = jsonObject(row?.input);
          return Number.isSafeInteger(row?.order) && typeof row?.description === "string" && typeof row?.risk === "string" &&
            typeof row?.policy === "string" && rowInput
            ? [{ order: Number(row.order), description: row.description, risk: row.risk, policy: row.policy, input: rowInput }] : [];
        });
        return steps.length && steps.length === preview.length ? [{ name: draft.name, steps, preview }] : [];
      })[0];
      const routineRun = results.flatMap(({ ok, result }) => {
        const proposal = jsonObject(result?.routineRunProposal);
        if (!ok || typeof proposal?.id !== "string" || typeof proposal.name !== "string" ||
            !Number.isSafeInteger(proposal.version) || !Array.isArray(proposal.preview)) return [];
        const preview = proposal.preview.flatMap(value => {
          const row = jsonObject(value); const input = jsonObject(row?.input);
          return Number.isSafeInteger(row?.order) && typeof row?.description === "string" &&
            typeof row?.risk === "string" && typeof row?.policy === "string" && input
            ? [{ order: Number(row.order), description: row.description, risk: row.risk, policy: row.policy, input }] : [];
        });
        return preview.length ? [{ id: proposal.id, name: proposal.name, version: Number(proposal.version), preview }] : [];
      })[0];
      const famInvite = results.flatMap(({ ok, result }) => {
        const proposal = jsonObject(result?.famInviteProposal);
        return ok && typeof proposal?.famId === "string" && typeof proposal.famName === "string" &&
          typeof proposal.username === "string" && /^[a-z][a-z0-9_]{2,19}$/.test(proposal.username)
          ? [{ famId: proposal.famId, famName: proposal.famName, username: proposal.username }] : [];
      })[0];
      const famGoal = results.flatMap(({ ok, result }) => {
        const proposal = jsonObject(result?.famGoalProposal);
        return ok && typeof proposal?.famId === "string" && typeof proposal.famName === "string" &&
          typeof proposal.description === "string" && Number.isFinite(proposal.targetValue)
          ? [{ famId: proposal.famId, famName: proposal.famName, description: proposal.description, targetValue: Number(proposal.targetValue) }] : [];
      })[0];
      const famGoalVote = results.flatMap(({ ok, result }) => {
        const proposal = jsonObject(result?.famGoalVoteProposal);
        return ok && typeof proposal?.goalId === "string" && typeof proposal.famName === "string" &&
          typeof proposal.description === "string" && Number.isSafeInteger(proposal.targetValue) && typeof proposal.approve === "boolean"
          ? [{ goalId: proposal.goalId, operationId: crypto.randomUUID(), famName: proposal.famName, description: proposal.description,
            targetValue: Number(proposal.targetValue), approve: proposal.approve }] : [];
      })[0];
      const famGoalContribution = results.flatMap(({ ok, result }) => {
        const proposal = jsonObject(result?.famGoalContributionProposal);
        return ok && typeof proposal?.goalId === "string" && typeof proposal.famName === "string" &&
          typeof proposal.description === "string" && Number.isFinite(proposal.currentValue) &&
          Number.isFinite(proposal.targetValue) && Number.isFinite(proposal.amount) && Number.isFinite(proposal.projectedValue)
          ? [{ goalId: proposal.goalId, operationId: crypto.randomUUID(), famName: proposal.famName, description: proposal.description,
            currentValue: Number(proposal.currentValue), targetValue: Number(proposal.targetValue),
            amount: Number(proposal.amount), projectedValue: Number(proposal.projectedValue) }] : [];
      })[0];
      const famChallenge = results.flatMap(({ ok, result }) => {
        const proposal = jsonObject(result?.famChallengeProposal);
        return ok && typeof proposal?.famId === "string" && typeof proposal.famName === "string" &&
          typeof proposal.opponentId === "string" && typeof proposal.opponentName === "string" &&
          typeof proposal.metric === "string" && Number.isSafeInteger(proposal.target)
          ? [{ famId: proposal.famId, famName: proposal.famName, opponentId: proposal.opponentId,
            opponentName: proposal.opponentName, metric: proposal.metric, target: Number(proposal.target) }] : [];
      })[0];
      const famChallengeResponse = results.flatMap(({ ok, result }) => {
        const proposal = jsonObject(result?.famChallengeResponseProposal);
        return ok && typeof proposal?.challengeId === "string" && typeof proposal.famName === "string" &&
          typeof proposal.challengerName === "string" && typeof proposal.metric === "string" &&
          Number.isSafeInteger(proposal.target) && (proposal.action === "accept" || proposal.action === "decline")
          ? [{ challengeId: proposal.challengeId, famName: proposal.famName, challengerName: proposal.challengerName,
            metric: proposal.metric, target: Number(proposal.target), action: proposal.action as "accept" | "decline" }] : [];
      })[0];
      const famChallengeContribution = results.flatMap(({ ok, result }) => {
        const proposal = jsonObject(result?.famChallengeContributionProposal);
        return ok && typeof proposal?.challengeId === "string" && typeof proposal.famName === "string" &&
          typeof proposal.metric === "string" && typeof proposal.userName === "string" &&
          typeof proposal.userIsChallenger === "boolean" &&
          Number.isSafeInteger(proposal.target) && Number.isFinite(proposal.currentValue) && Number.isFinite(proposal.otherValue) &&
          Number.isFinite(proposal.amount) && Number.isFinite(proposal.projectedValue)
          ? [{ challengeId: proposal.challengeId, operationId: crypto.randomUUID(), famName: proposal.famName, metric: proposal.metric,
            target: Number(proposal.target), currentValue: Number(proposal.currentValue), otherValue: Number(proposal.otherValue),
            amount: Number(proposal.amount), projectedValue: Number(proposal.projectedValue), userName: proposal.userName,
            userIsChallenger: proposal.userIsChallenger }] : [];
      })[0];
      const mutations = results.filter(r => r.ok && ["create_task", "update_task", "complete_task"].includes(r.tool));
      const receipts = mutations.map(({ tool, result }) => {
        if (tool === "create_task") return typeof result?.title === "string" ? `Created “${result.title}”.` : "Created a task.";
        return tool === "update_task" ? "Task changes saved." : "Task progress saved.";
      });
      for (const result of results) {
        if (!result.ok && typeof result.result?.error === "string") receipts.push(result.result.error);
      }
      const workflowId = typeof data?.workflowId === "string" ? data.workflowId : undefined;
      let workflowStatus = typeof data?.workflowStatus === "string" ? data.workflowStatus : typeof data?.status === "string" ? data.status : undefined;
      let deviceReceiptText: string | undefined;
      const pendingDeviceAction = results.flatMap(({ ok, result }) => {
        const action = jsonObject(result?.pendingDeviceAction);
        return ok && action ? [action] : [];
      })[0];
      if (pendingDeviceAction) {
        try {
          const deviceResult = await runAssistantWorkflowWithDeviceActions(userId, requestId, pendingDeviceAction);
          workflowStatus = typeof deviceResult.status === "string" ? deviceResult.status : workflowStatus;
          if (workflowStatus === "COMMITTED" || workflowStatus === "COMPLETED") issue = undefined;
          deviceReceiptText = workflowStatus === "COMMITTED" || workflowStatus === "COMPLETED"
            ? "The requested device actions were confirmed."
            : workflowStatus === "OUTCOME_UNKNOWN"
              ? "A device action outcome could not be confirmed. Check workflow status before retrying."
              : workflowStatus === "WAITING_APPROVAL" ? "A remaining step needs your approval."
                : "The device action did not finish; review the recorded workflow result before retrying.";
        } catch {
          deviceReceiptText = "The device handoff could not be confirmed. Check workflow status before retrying; Skar will not replay an uncertain device action.";
        }
      }
      setMessages((prev) => [...prev, { role: "assistant", text: [reply, ...new Set(receipts), deviceReceiptText].filter(Boolean).join("\n"), approvals, bulkMoveSummary, routineDraft, routineRun, famInvite, famGoal, famGoalVote, famGoalContribution, famChallenge, famChallengeResponse, famChallengeContribution, issue,
        requestId, workflowId, workflowStatus,
        outcomeUnknown: workflowStatus === "OUTCOME_UNKNOWN" || workflowStatus === "PARTIALLY_COMMITTED" || issue === "workflow-exists" }]);
      if (mutations.length) await reconcile();
      speakReply(spokenOutcomeSummary({
        reply,
        committedReceipts: mutations.length ? receipts.filter(receipt => !results.some(result => !result.ok && result.result?.error === receipt)) : undefined,
        approvalPending: approvals.length > 0,
        workflowStatus,
        deviceConfirmed: Boolean(pendingDeviceAction && ["COMMITTED", "COMPLETED"].includes(workflowStatus ?? "")),
      }), spoken, !issue && approvals.length === 0);
    } catch {
      if (onlineRequest.current?.signal.aborted) {
        if (!requestSent) {
          setMessages(previous => [...previous.filter(message => message !== promptMessage), {
            role: "assistant", text: "Canceled before Skar sent the request. No online plan or action ran.", issue: "request-cancelled", requestId,
          }]);
          setInput(trimmed);
          setVoiceState("idle");
          return;
        }
        const [actions, workflow] = await Promise.all([
          fetchActionReceipt(userId, requestId), fetchAssistantWorkflow(userId, requestId),
        ]);
        const workflowStatus = typeof workflow?.status === "string" ? workflow.status : null;
        const outcome = assistantCancellationOutcome(workflowStatus, Boolean(actions?.length));
        const confirmed = outcome === "saved-actions"
          ? `I stopped waiting for the response, but verified ${(actions ?? []).map(action => action.title ? `“${action.title}”` : action.tool.replaceAll("_", " ")).join(" and ")} was saved.`
          : outcome === "cancelled"
            ? "The saved workflow confirms it was cancelled before a change was committed."
            : outcome === "completed"
              ? "The saved workflow reports that the request completed. Check the task list before retrying."
              : outcome === "partial"
                ? "The saved workflow reports that some changes committed. Review its steps and your task list before retrying."
                : outcome === "failed"
                  ? "The saved workflow reports a failure. Check the task list and workflow steps before retrying."
                  : outcome === "awaiting-approval"
                    ? "The saved workflow contains changes awaiting approval. Review the earlier preview before retrying."
                    : `I stopped waiting on this device, but the server did not confirm cancellation${workflowStatus ? ` (workflow: ${workflowStatus.toLowerCase().replaceAll("_", " ")})` : ""}. A change may still finish; check workflow status before retrying.`;
        const knownOutcome = outcome !== "unknown";
        setMessages(previous => [...previous.filter(message => message !== promptMessage), {
          role: "assistant",
          text: confirmed,
          issue: knownOutcome ? "request-cancelled" : "outcome-unknown",
          requestId,
          workflowId: typeof workflow?.workflowId === "string" ? workflow.workflowId : undefined,
          workflowStatus: workflowStatus ?? "OUTCOME_UNKNOWN",
          outcomeUnknown: !knownOutcome,
        }]);
        setInput(trimmed);
        setVoiceState("idle");
        return;
      }
      if (!requestSent) {
        setMessages(prev => [...prev, { role: "assistant", text: "I couldn’t prepare this request, so it wasn’t sent to online AI. Your app data was not changed." }]);
        setInput(trimmed);
        setVoiceState("idle");
        return;
      }
      const actions = await fetchActionReceipt(userId, requestId);
      if (actions?.length) {
        const confirmed = `The connection dropped, but I verified ${actions.map(action => action.title ? `“${action.title}”` : action.tool.replaceAll("_", " ")).join(" and ")} was saved.`;
        setMessages(prev => [...prev, { role: "assistant", text: confirmed }]);
        await reconcile();
        return;
      }
      setMessages((prev) => [
        ...prev,
        { role: "assistant", text: !onlineAI || parseLocalCommand(trimmed) ? "Could not finish this command. Check your tasks and sync status." :
          navigator.onLine ? "Could not reach online AI." : "Online AI needs an internet connection.",
          issue: "request-failed", requestId, outcomeUnknown: true },
      ]);
      setVoiceState("error");
    } finally {
      onlineRequest.current = null;
      activeRequestId.current = null;
      if (voiceSession.current.state === "processing") voiceSession.current.transition("idle");
      busy.current = false;
    }
  };

  async function cancelOnlineRequest() {
    const controller = onlineRequest.current;
    const requestId = activeRequestId.current;
    if (!controller || !requestId || controller.signal.aborted) return;
    const cancellation = new AbortController();
    const timeout = window.setTimeout(() => cancellation.abort(), 1500);
    try {
      await fetch("/api/assistant/workflow/cancel", { method: "POST", signal: cancellation.signal,
        headers: { "Content-Type": "application/json", "X-GitGud-Account": userId }, body: JSON.stringify({ requestId }) });
    } catch { /* Client abort still works; the response will disclose if the server outcome remains unknown. */ }
    finally {
      window.clearTimeout(timeout);
      controller.abort();
    }
  }

  const submitWakeCommand = useEffectEvent((command: string, confidence?: number) => {
    const sessionId = voiceSession.current.startListening();
    if (sessionId === null) return;
    if (!voiceSession.current.acceptTranscript(sessionId, command)) {
      voiceSession.current.transition("idle", sessionId);
      setInput(command.trim());
      const reply = "I heard the wake command, but that listening turn had expired. I put it in the message box so you can review and tap send, or try again.";
      setMessages(previous => [...previous, { role: "assistant", text: reply }]);
      setVoiceState("idle");
      return;
    }
    if (!followUpExpiry.current) beginFollowUpSession();
    void sendMessage(command, true, undefined, timetableDocument, confidence);
  });

  useEffect(() => {
    if (!wakeCommand || !visible) return;
    const command = wakeCommand;
    const confidence = wakeConfidence;
    const timer = window.setTimeout(() => {
      setWakeCommand("");
      setWakeConfidence(undefined);
      submitWakeCommand(command, confidence);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [wakeCommand, visible, followUp, wakeConfidence]);

  function beginListening() {
    if (!isSpeechRecognitionSupported()) {
      setMessages((prev) => [
        ...prev,
        { role: "assistant", text: "Speech recognition is not supported in this browser; please type below." },
      ]);
      return;
    }
    if (!speechPaused) stopSpeaking();
    const sessionId = voiceSession.current.startListening();
    if (sessionId === null) return;
    setLiveTranscript("");
    setVoiceState("listening");
    stopListenRef.current = startListening(
      (transcript, confidence) => {
        stopListenRef.current = null;
        setLiveTranscript("");
        if (!voiceSession.current.acceptTranscript(sessionId, transcript)) {
          voiceSession.current.transition("idle", sessionId);
          endFollowUpSession();
          setVoiceState("idle");
          setInput(transcript.trim());
          setMessages(previous => [...previous, { role: "assistant", text: "I heard those words, but the listening turn had expired before I could send them. I put them in the message box so you can review and tap send, or try again." }]);
          return;
        }
        if (followUpExpiry.current !== null) refreshFollowUpSession();
        void sendMessage(transcript, true, undefined, timetableDocument, confidence);
      },
      (err) => {
        stopListenRef.current = null;
        setLiveTranscript("");
        if (err === "no-speech") voiceSession.current.transition("idle", sessionId);
        else voiceSession.current.transition("error", sessionId);
        endFollowUpSession();
        if (err === "no-speech") {
          setVoiceState("idle");
          return;
        }
        setMessages((prev) => [...prev, { role: "assistant", text: `Mic error: ${err}` }]);
        setVoiceState("error");
      },
      refreshFollowUpSession,
      transcript => setLiveTranscript(transcript.slice(0, 240)),
      { recognitionTimeoutMs, silenceTimeoutMs }
    );
  }

  function stopVoiceTurn() {
    endFollowUpSession();
    stopListenRef.current?.();
    stopListenRef.current = null;
    stopSpeaking();
    setLiveTranscript("");
    if (!voiceSession.current.interrupt()) voiceSession.current.cancel();
    setSpeechPaused(false);
    setVoiceState("idle");
  }

  function toggleMic() {
    if (busy.current) return;
    if (voiceState === "speaking") {
      stopSpeaking();
      voiceSession.current.interrupt();
      endFollowUpSession();
      beginFollowUpSession();
      beginListening();
      return;
    }
    if (stopListenRef.current) {
      void finishCurrentListening().then(finalized => {
        if (!finalized && stopListenRef.current) stopVoiceTurn();
      });
      return;
    }
    beginFollowUpSession();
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
          {voiceState === "listening" && liveTranscript && <span className="max-w-36 truncate text-xs text-ink2" aria-live="polite">{liveTranscript}</span>}
        </div>
        <div className="flex items-center gap-1">
          {speechPaused && <button type="button" onClick={() => void sendMessage("continue", false)}
            className="p-1 text-ink2 hover:text-ink" title="Resume speaking" aria-label="Resume speaking">
            <Play className="h-4 w-4" />
          </button>}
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
        <button type="button" className="chip px-2 py-1 aria-pressed:text-gold" aria-label="Toggle starred session" aria-pressed={sessions.find(session => session.id === sessionId)?.starred ?? false} disabled={voiceState === "thinking" || !!approving} onClick={() => setSessions(previous => previous.map(session => session.id === sessionId ? { ...session, starred: !session.starred, updatedAt: new Date().toISOString() } : session))}><Star size={16} fill={sessions.find(session => session.id === sessionId)?.starred ? "currentColor" : "none"} /></button>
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
            {m.habitWorkflow && <section className="mt-2 rounded-lg border border-line bg-surface/70 p-3" aria-label="Habit reminder workflow preview">
              <strong className="block">Habit + reminder plan</strong>
              <ol className="mt-2 grid list-decimal gap-1 pl-5 text-xs">
                <li>Create daily habit “{m.habitWorkflow.title}” · {m.habitWorkflow.durationMinutes} min · every day</li>
                <li>Schedule a real Android reminder every day at {new Date(m.habitWorkflow.reminderAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</li>
                <li>Skip only {new Date(`${m.habitWorkflow.skipDate}T12:00:00`).toLocaleDateString()}; keep the daily template</li>
              </ol>
              {m.habitWorkflow.status === "complete"
                ? <p className="mt-2 text-emerald-600">All steps synced and confirmed.</p>
                : m.habitWorkflow.status === "cancelled"
                  ? <p className="mt-2 text-ink2">Canceled before any changes were made.</p>
                  : <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" className="chip r-md min-h-10 px-3 font-semibold"
                      disabled={!!runningHabitWorkflow} onClick={() => void runHabitReminderWorkflow(m)}>
                      {runningHabitWorkflow === m.habitWorkflow.reminderRequestId ? "Applying…" : m.habitWorkflow.status === "preview" ? "Confirm and apply" : "Continue / check status"}
                    </button>
                    {m.habitWorkflow.status === "preview" && <button type="button" className="chip r-md min-h-10 px-3"
                      disabled={!!runningHabitWorkflow} onClick={() => setMessages(previous => previous.map(item => item === m
                        ? { ...item, habitWorkflow: { ...m.habitWorkflow!, status: "cancelled" }, text: "Canceled. I haven’t changed your tasks or scheduled a reminder." } : item))}>Cancel</button>}
                  </div>}
              {m.habitWorkflow.error && <p className="mt-2 text-amber-700">{m.habitWorkflow.error}</p>}
            </section>}
            {m.routineDraft && <section className="mt-2 rounded-lg border border-line bg-surface/70 p-3" aria-label="Routine draft preview">
              <strong className="block">Routine draft: {m.routineDraft.name}</strong>
              <ol className="mt-2 grid list-decimal gap-2 pl-5 text-xs">
                {m.routineDraft.preview.map(step => <li key={step.order}>
                  {step.description}<span className="block text-ink2">{step.risk} · {step.policy}</span>
                </li>)}
              </ol>
              {m.routineDraft.saved
                ? <p className="mt-2 text-emerald-600">Saved. You can manage or run it from Assistant settings.</p>
                : m.routineDraft.cancelled
                  ? <p className="mt-2 text-ink2">Draft cancelled; it was not saved.</p>
                  : <button type="button" className="chip r-md mt-3 min-h-10 px-3 font-semibold"
                  disabled={!!savingRoutine} onClick={() => void saveRoutineDraft(m)}>
                  {savingRoutine === (m.requestId ?? `${m.routineDraft.name}:${m.routineDraft.steps.length}`) ? "Saving routine…" : "Save routine"}
                </button>}
            </section>}
            {m.routineRun && <section className="mt-2 rounded-lg border border-line bg-surface/70 p-3" aria-label="Saved routine run preview">
              <strong className="block">Run routine: {m.routineRun.name}</strong>
              <p className="text-xs text-ink2">Saved version {m.routineRun.version} · review the exact steps before running</p>
              <ol className="mt-2 grid list-decimal gap-2 pl-5 text-xs">
                {m.routineRun.preview.map(step => <li key={step.order}>
                  {step.description}<span className="block text-ink2">{step.risk} · {step.policy}{Object.keys(step.input).length ? ` · ${JSON.stringify(step.input)}` : ""}</span>
                </li>)}
              </ol>
              {m.routineRun.status === "COMPLETED"
                ? <p className="mt-2 text-emerald-600">Completed. Refreshing saved task data.</p>
                : ["RUNNING", "AWAITING_APPROVAL"].includes(m.routineRun.status ?? "")
                  ? <p className="mt-2 text-ink2">Run status: {(m.routineRun.status ?? "").toLowerCase().replaceAll("_", " ")}. Check routine history in Assistant settings before retrying.</p>
                : <button type="button" className="chip r-md mt-3 inline-flex min-h-10 items-center gap-2 px-3 font-semibold"
                  disabled={!!runningRoutine}
                  onClick={() => void runRoutine(m)}>
                  <Play size={15} />{runningRoutine === `${m.routineRun.id}:${m.routineRun.requestId ?? ""}` ? "Running…" : ["PARTIALLY_COMMITTED", "FAILED"].includes(m.routineRun.status ?? "") ? "Review and resume run" : m.routineRun.status ? "Check this run" : "Run routine"}
                </button>}
              {m.routineRun.error && <p className="mt-2 text-rose-600">{m.routineRun.error}</p>}
            </section>}
            {m.famInvite && <section className="mt-2 rounded-lg border border-line bg-surface/70 p-3" aria-label="Fam invitation preview">
              <strong className="block">Invite to {m.famInvite.famName}</strong>
              <p className="mt-1 text-xs text-ink2">Send an invitation to @{m.famInvite.username}. They must accept before joining.</p>
              {m.famInvite.status === "sent" ? <p className="mt-2 text-emerald-600">Invitation sent.</p>
                : m.famInvite.status === "unknown" ? <p className="mt-2 text-amber-600">Outcome unknown. Check Fam invitations before retrying.</p>
                  : m.famInvite.status === "failed" ? <p className="mt-2 text-rose-600">The invite was not confirmed. Check the message above.</p>
                    : <button type="button" className="chip r-md mt-3 min-h-10 px-3 font-semibold"
                      disabled={!!sendingFamInvite} onClick={() => void sendFamInvite(m)}>
                      {sendingFamInvite === `${m.famInvite.famId}:${m.famInvite.username}` ? "Sending invite…" : "Send invite"}
                    </button>}
            </section>}
            {m.famGoal && <section className="mt-2 rounded-lg border border-line bg-surface/70 p-3" aria-label="Fam goal proposal">
              <strong className="block">Propose a goal for {m.famGoal.famName}</strong>
              <p className="mt-1 text-sm">{m.famGoal.description}</p>
              <p className="mt-1 text-xs text-ink2">Target: {m.famGoal.targetValue} · Fam members vote before it becomes active.</p>
              {m.famGoal.status === "submitted" ? <p className="mt-2 text-emerald-600">Goal proposal submitted for voting.</p>
                : m.famGoal.status === "unknown" ? <p className="mt-2 text-amber-600">Outcome unknown. Check Fam goals before retrying.</p>
                  : m.famGoal.status === "failed" ? <p className="mt-2 text-rose-600">The proposal was not confirmed. Check the message above.</p>
                    : <button type="button" className="chip r-md mt-3 min-h-10 px-3 font-semibold"
                      disabled={!!sendingFamGoal} onClick={() => void submitFamGoal(m)}>
                      {sendingFamGoal === `${m.famGoal.famId}:${m.famGoal.description}` ? "Submitting proposal…" : "Propose goal"}
                    </button>}
            </section>}
            {m.famGoalVote && <section className="mt-2 rounded-lg border border-line bg-surface/70 p-3" aria-label="Fam goal vote confirmation">
              <strong className="block">{m.famGoalVote.approve ? "Approve" : "Oppose"} goal in {m.famGoalVote.famName}</strong>
              <p className="mt-1 text-sm">{m.famGoalVote.description}</p>
              <p className="mt-1 text-xs text-ink2">Target: {m.famGoalVote.targetValue}{m.famGoalVote.approve ? " · Your vote could activate this goal if enough members approve." : ""}</p>
              {m.famGoalVote.status === "submitted" ? <p className="mt-2 text-emerald-600">Vote recorded{m.famGoalVote.activated ? "; goal activated." : "."}</p>
                : m.famGoalVote.status === "unknown" ? <p className="mt-2 text-amber-600">Outcome unknown. Check Fam goals before retrying.</p>
                  : m.famGoalVote.status === "failed" ? <p className="mt-2 text-rose-600">Vote was not confirmed. Check the message above.</p>
                    : <button type="button" className="chip r-md mt-3 min-h-10 px-3 font-semibold"
                      disabled={!!sendingFamGoalVote} onClick={() => void submitFamGoalVote(m)}>
                      {sendingFamGoalVote === m.famGoalVote.goalId ? "Submitting vote…" : `Confirm ${m.famGoalVote.approve ? "approval" : "opposition"}`}
                    </button>}
            </section>}
            {m.famGoalContribution && <section className="mt-2 rounded-lg border border-line bg-surface/70 p-3" aria-label="Fam goal contribution confirmation">
              <strong className="block">Contribute to {m.famGoalContribution.famName} goal</strong>
              <p className="mt-1 text-sm">{m.famGoalContribution.description}</p>
              <p className="mt-1 text-xs text-ink2">Add {m.famGoalContribution.amount} · progress {m.famGoalContribution.currentValue} → {m.famGoalContribution.projectedValue} of {m.famGoalContribution.targetValue}{m.famGoalContribution.projectedValue >= m.famGoalContribution.targetValue ? " · completes the goal" : ""}</p>
              {m.famGoalContribution.status === "submitted" ? <p className="mt-2 text-emerald-600">Contribution recorded{m.famGoalContribution.completed ? "; goal completed." : "."}</p>
                : m.famGoalContribution.status === "unknown" ? <div className="mt-2"><p className="text-amber-600">Outcome unknown. Retry with the same saved operation ID to safely recover its receipt.</p><button type="button" className="chip r-md mt-2 min-h-10 px-3 font-semibold" disabled={!!sendingFamContribution} onClick={() => void contributeToFamGoal(m)}>Retry safely</button></div>
                  : m.famGoalContribution.status === "failed" ? <p className="mt-2 text-rose-600">Contribution was not confirmed. Check the message above.</p>
                    : <button type="button" className="chip r-md mt-3 min-h-10 px-3 font-semibold"
                      disabled={!!sendingFamContribution} onClick={() => void contributeToFamGoal(m)}>
                      {sendingFamContribution === `goal:${m.famGoalContribution.goalId}` ? "Contributing…" : "Confirm contribution"}
                    </button>}
            </section>}
            {m.famChallenge && <section className="mt-2 rounded-lg border border-line bg-surface/70 p-3" aria-label="Fam challenge preview">
              <strong className="block">Challenge {m.famChallenge.opponentName} in {m.famChallenge.famName}</strong>
              <p className="mt-1 text-sm">{m.famChallenge.metric} · target {m.famChallenge.target}</p>
              {m.famChallenge.status === "sent" ? <p className="mt-2 text-emerald-600">Challenge sent; they must accept or decline.</p>
                : m.famChallenge.status === "unknown" ? <p className="mt-2 text-amber-600">Outcome unknown. Check Fam challenges before retrying.</p>
                  : m.famChallenge.status === "failed" ? <p className="mt-2 text-rose-600">Challenge was not confirmed. Check the message above.</p>
                    : <button type="button" className="chip r-md mt-3 min-h-10 px-3 font-semibold"
                      disabled={!!sendingFamChallenge} onClick={() => void sendFamChallenge(m)}>
                      {sendingFamChallenge === `${m.famChallenge.famId}:${m.famChallenge.opponentId}` ? "Sending challenge…" : "Send challenge"}
                    </button>}
            </section>}
            {m.famChallengeResponse && <section className="mt-2 rounded-lg border border-line bg-surface/70 p-3" aria-label="Fam challenge response confirmation">
              <strong className="block">{m.famChallengeResponse.action === "accept" ? "Accept" : "Decline"} challenge in {m.famChallengeResponse.famName}</strong>
              <p className="mt-1 text-sm">{m.famChallengeResponse.challengerName}: {m.famChallengeResponse.metric} · target {m.famChallengeResponse.target}</p>
              {m.famChallengeResponse.status === "resolved" ? <p className="mt-2 text-emerald-600">Your response was recorded.</p>
                : m.famChallengeResponse.status === "unknown" ? <p className="mt-2 text-amber-600">Outcome unknown. Check the challenge in Fam before trying again.</p>
                  : m.famChallengeResponse.status === "failed" ? <p className="mt-2 text-rose-600">Response was not confirmed. Check the message above.</p>
                    : <button type="button" className="chip r-md mt-3 min-h-10 px-3 font-semibold"
                      disabled={!!respondingFamChallenge} onClick={() => void respondToFamChallenge(m)}>
                      {respondingFamChallenge === m.famChallengeResponse.challengeId ? "Sending response…" : `Confirm ${m.famChallengeResponse.action}`}
                    </button>}
            </section>}
            {m.famChallengeContribution && <section className="mt-2 rounded-lg border border-line bg-surface/70 p-3" aria-label="Fam challenge contribution confirmation">
              <strong className="block">Contribute to {m.famChallengeContribution.metric} in {m.famChallengeContribution.famName}</strong>
              <p className="mt-1 text-xs text-ink2">Your progress {m.famChallengeContribution.currentValue} → {m.famChallengeContribution.projectedValue} of {m.famChallengeContribution.target} · other member {m.famChallengeContribution.otherValue} of {m.famChallengeContribution.target} · add {m.famChallengeContribution.amount}</p>
              <p className="mt-1 text-xs text-ink2">Reaching the target resolves the challenge and may award its configured reward.</p>
              {m.famChallengeContribution.status === "submitted" ? <p className="mt-2 text-emerald-600">Contribution recorded{m.famChallengeContribution.completed ? "; challenge completed." : "."}</p>
                : m.famChallengeContribution.status === "unknown" ? <div className="mt-2"><p className="text-amber-600">Outcome unknown. Retry with the same saved operation ID to safely recover its receipt.</p><button type="button" className="chip r-md mt-2 min-h-10 px-3 font-semibold" disabled={!!sendingFamContribution} onClick={() => void contributeToFamChallenge(m)}>Retry safely</button></div>
                  : m.famChallengeContribution.status === "failed" ? <p className="mt-2 text-rose-600">Contribution was not confirmed. Check the message above.</p>
                    : <button type="button" className="chip r-md mt-3 min-h-10 px-3 font-semibold"
                      disabled={!!sendingFamContribution} onClick={() => void contributeToFamChallenge(m)}>
                      {sendingFamContribution === `challenge:${m.famChallengeContribution.challengeId}` ? "Contributing…" : "Confirm contribution"}
                    </button>}
            </section>}
            {m.reminder && !m.reminder.cancelled && <button type="button" className="chip r-md mt-2 min-h-10 px-3 text-xs text-rosy"
              onClick={() => void cancelReminderFromChat(m)}>{m.reminder.deviceCancelled ? "Retry reminder sync" : "Cancel on this device"}</button>}
            {m.reminderList?.map(reminder => <div key={reminder.id} className="mt-2 rounded-lg border border-line px-2.5 py-2 text-xs">
              <strong className="block">{reminder.title}</strong>
              <span className="text-ink2">{reminderDaysLabel(reminder.repeatDays) ? `Every ${reminderDaysLabel(reminder.repeatDays)} · ${new Date(reminder.scheduledAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : new Date(reminder.scheduledAt).toLocaleString()} · {reminder.status.toLowerCase().replaceAll("_", " ")}{reminder.lastAction ? ` · ${reminder.lastAction}${reminder.snoozedUntil ? ` until ${new Date(reminder.snoozedUntil).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : ""}` : ""}</span>
              {reminder.deviceId && reminder.notificationId && !reminder.cancelled && <button type="button" className="chip r-md mt-2 min-h-9 px-2.5 text-rosy"
                onClick={() => void cancelListedReminder(m, reminder)}>{reminder.deviceCancelled ? "Retry reminder sync" : "Cancel on this device"}</button>}
              {reminder.cancelled && <span className="ml-2 text-ink2">{reminder.otherDevicesScheduled ? "Cancelled here · still scheduled on another device" : "Cancelled here"}</span>}
            </div>)}
            {m.offer && <button type="button" className="chip r-md my-1 min-h-11 px-3 text-left"
              disabled={voiceState === "thinking"} onClick={() => { if (m.offer) void sendMessage(m.offer.label); }}>
              {m.offer.label}
            </button>}
            {m.role === "assistant" && m.requestId && m.issue && <button type="button" className="chip r-md mt-2 min-h-9 px-2.5 text-xs"
              onClick={() => void checkWorkflowStatus(m)}>Check action status</button>}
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
            {m.bulkMoveSummary && <section className="mt-2 rounded-lg border border-line bg-surface/70 p-3" aria-label="Bulk task move review">
              <strong className="block">Move {m.bulkMoveSummary.included.length} task{m.bulkMoveSummary.included.length === 1 ? "" : "s"} to {new Date(m.bulkMoveSummary.targetDate).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}</strong>
              {m.bulkMoveSummary.included.length > 0 && <div className="mt-2"><span className="text-xs font-semibold text-ink2">Included</span>
                <ul className="mt-1 list-inside list-disc text-sm">{m.bulkMoveSummary.included.slice(0, 20).map(task => <li key={task.id}>{task.title}</li>)}</ul>
                {m.bulkMoveSummary.included.length > 20 && <p className="text-xs text-ink3">And {m.bulkMoveSummary.included.length - 20} more.</p>}
              </div>}
              {m.bulkMoveSummary.excluded.length > 0 && <div className="mt-2"><span className="text-xs font-semibold text-ink2">Left unchanged</span>
                <ul className="mt-1 list-inside list-disc text-sm">{m.bulkMoveSummary.excluded.slice(0, 20).map(task => <li key={task.id}>{task.title} — {task.reason === "excluded-title" ? "excluded by your instruction" : task.reason === "due-today" ? "due today" : "deadline has passed"}</li>)}</ul>
                {m.bulkMoveSummary.excluded.length > 20 && <p className="text-xs text-ink3">And {m.bulkMoveSummary.excluded.length - 20} more.</p>}
              </div>}
            </section>}
            {m.approvals?.filter(action => !action.applied).map(action => (
              <div key={action.approvalId} className="mt-2">
                <ApprovalChanges changes={action.changes} />
                <button type="button" className="underline disabled:opacity-60" disabled={!!approving || !!action.stale}
                  onClick={() => void approve(action.approvalId)}>{action.stale ? "Superseded by your newer request" : approving === action.approvalId ? "Applying changes…" : "Approve changes"}</button>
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
            <input type="checkbox" checked={sessionSyncEnabled} disabled={!sessionSyncLoaded} onChange={event => void changeSessionSync(event.target.checked)} /> Sync saved chats across devices
          </label>
          <p className="px-3 pb-2 text-[11px] text-ink3">Chat text is stored on GitGud servers without end-to-end encryption. Turning sync off deletes server copies; this device keeps its local chats.</p>
          <label className="flex items-center gap-2 px-3 py-2 text-xs">
            <input type="checkbox" checked={followUp} onChange={event => setFollowUpEnabled(event.target.checked)} /> Listen for follow-ups after spoken replies
          </label>
          <label className="flex items-center justify-between gap-2 px-3 py-2 text-xs">Follow-up listening timeout
            <select className="chip r-md min-h-9 px-2" value={followUpTimeout} onChange={event => setFollowUpTimeout(normalizeFollowUpTimeout(Number(event.target.value)))}>
              {FOLLOW_UP_TIMEOUTS.map(timeout => <option key={timeout} value={timeout}>{timeout / 60_000} min</option>)}
            </select>
          </label>
          <label className="flex items-center justify-between gap-2 px-3 py-2 text-xs">Stop listening after
            <select className="chip r-md min-h-9 px-2" value={recognitionTimeoutMs} onChange={event => setRecognitionTimeoutMs(normalizeRecognitionTimeout(Number(event.target.value)))}>
              {RECOGNITION_TIMEOUTS_MS.map(timeout => <option key={timeout} value={timeout}>{timeout / 1000} sec</option>)}
            </select>
          </label>
          <label className="flex items-center justify-between gap-2 px-3 py-2 text-xs">Silence before sending
            <select className="chip r-md min-h-9 px-2" value={silenceTimeoutMs} onChange={event => setSilenceTimeoutMs(normalizeSilenceTimeout(Number(event.target.value)))}>
              {SILENCE_TIMEOUTS_MS.map(timeout => <option key={timeout} value={timeout}>{timeout / 1000} sec</option>)}
            </select>
          </label>
          {onlineAI && <div className="grid grid-cols-2 gap-2 px-3 pb-2">
            <label>Available from <input type="time" value={availableFrom} onChange={e => setAvailableFrom(e.target.value)} /></label>
            <label>Available until <input type="time" value={availableUntil} onChange={e => setAvailableUntil(e.target.value)} /></label>
          </div>}
        </div>
      </details>}
      {!embedded && <label className="flex items-center gap-2 px-3 py-2 text-xs">
        <input type="checkbox" checked={sessionSyncEnabled} disabled={!sessionSyncLoaded} onChange={event => void changeSessionSync(event.target.checked)} /> Sync saved chats across devices
      </label>}
      {!embedded && <p className="px-3 pb-2 text-[11px] text-ink3">Chat text is stored on GitGud servers without end-to-end encryption. Turning sync off deletes server copies; this device keeps its local chats.</p>}
      {!embedded && <label className="flex items-center gap-2 px-3 py-2 text-xs">
        <input type="checkbox" checked={followUp} onChange={event => setFollowUpEnabled(event.target.checked)} /> Listen for follow-ups after spoken replies
      </label>}
      {!embedded && <label className="flex items-center justify-between gap-2 px-3 py-2 text-xs">Follow-up listening timeout
        <select className="chip r-md min-h-9 px-2" value={followUpTimeout} onChange={event => setFollowUpTimeout(normalizeFollowUpTimeout(Number(event.target.value)))}>
          {FOLLOW_UP_TIMEOUTS.map(timeout => <option key={timeout} value={timeout}>{timeout / 60_000} min</option>)}
        </select>
      </label>}
      {!embedded && <label className="flex items-center justify-between gap-2 px-3 py-2 text-xs">Stop listening after
        <select className="chip r-md min-h-9 px-2" value={recognitionTimeoutMs} onChange={event => setRecognitionTimeoutMs(normalizeRecognitionTimeout(Number(event.target.value)))}>
          {RECOGNITION_TIMEOUTS_MS.map(timeout => <option key={timeout} value={timeout}>{timeout / 1000} sec</option>)}
        </select>
      </label>}
      {!embedded && <label className="flex items-center justify-between gap-2 px-3 py-2 text-xs">Silence before sending
        <select className="chip r-md min-h-9 px-2" value={silenceTimeoutMs} onChange={event => setSilenceTimeoutMs(normalizeSilenceTimeout(Number(event.target.value)))}>
          {SILENCE_TIMEOUTS_MS.map(timeout => <option key={timeout} value={timeout}>{timeout / 1000} sec</option>)}
        </select>
      </label>}
      {wakeAvailable && <details className="px-3 py-2 text-xs">
        <summary>“Skar” · {wakeState === "preparing" ? "Preparing" : wakeState === "reconnecting" ? "Reconnecting" : wakeState === "listening" ? "Listening" : wakeEnabled ? "Enabled" : "Off"}</summary>
        {wakeState === "reconnecting" && <p role="status" className="my-2 text-ink2">Background listening hit a microphone error. Skar is retrying automatically.</p>}
        <p className="my-2 text-ink2">Choose GitGud as your Android digital assistant once. The first use downloads a 41 MB offline model. Say “Skar” while your phone is unlocked to open the assistant and talk.</p>
        <button type="button" className="chip r-md min-h-11 px-3" onClick={() => void toggleWake()}>
          {wakeEnabled ? "Turn off hands-free Skar" : "Enable hands-free Skar"}
        </button>
        {wakeEnabled && ["model_error", "unavailable"].includes(wakeState) && <button type="button" className="chip r-md min-h-11 px-3" onClick={() => void retryWake()}>Retry background listening</button>}
        {(wakeError || ["model_error", "unavailable", "notifications_off"].includes(wakeState)) && <p role="alert" className="mt-2 text-rosy">
          {wakeError || (wakeState === "model_error" ? "Could not prepare the offline model. Connect to the internet and try again." :
            wakeState === "notifications_off" ? "Enable GitGud’s background listening and wake phrase notifications in Android settings." :
            "Could not access background listening on this device.")}
        </p>}
      </details>}
      <label className="flex items-center gap-2 px-3 py-2 text-xs">
        <input type="checkbox" checked={onlineAI} onChange={event => void setOnlineAIEnabled(event.target.checked)} /> Use online AI for other requests
      </label>
      {onlineAIError && <p role="alert" className="px-3 text-xs text-rosy">{onlineAIError}</p>}
      <OpenRouterSettings key={userId} userId={userId} onChange={setOnlineAI} />
      {!embedded && onlineAI && <details className="px-3 py-2 text-xs"><summary>Available hours today</summary>
        <label>From <input type="time" value={availableFrom} onChange={e => setAvailableFrom(e.target.value)} /></label>
        <label> until <input type="time" value={availableUntil} onChange={e => setAvailableUntil(e.target.value)} /></label>
      </details>}
      </div>, settingsContainer) : <div className="contents">
        <label className="flex items-center gap-2 px-3 py-2 text-xs"><input type="checkbox" checked={followUp} onChange={event => setFollowUpEnabled(event.target.checked)} /> Listen for follow-ups after spoken replies</label>
        <label className="flex items-center justify-between gap-2 px-3 py-2 text-xs">Follow-up listening timeout
          <select className="chip r-md min-h-9 px-2" value={followUpTimeout} onChange={event => setFollowUpTimeout(normalizeFollowUpTimeout(Number(event.target.value)))}>
            {FOLLOW_UP_TIMEOUTS.map(timeout => <option key={timeout} value={timeout}>{timeout / 60_000} min</option>)}
          </select>
        </label>
        <label className="flex items-center justify-between gap-2 px-3 py-2 text-xs">Stop listening after
          <select className="chip r-md min-h-9 px-2" value={recognitionTimeoutMs} onChange={event => setRecognitionTimeoutMs(normalizeRecognitionTimeout(Number(event.target.value)))}>
            {RECOGNITION_TIMEOUTS_MS.map(timeout => <option key={timeout} value={timeout}>{timeout / 1000} sec</option>)}
          </select>
        </label>
        <label className="flex items-center justify-between gap-2 px-3 py-2 text-xs">Silence before sending
          <select className="chip r-md min-h-9 px-2" value={silenceTimeoutMs} onChange={event => setSilenceTimeoutMs(normalizeSilenceTimeout(Number(event.target.value)))}>
            {SILENCE_TIMEOUTS_MS.map(timeout => <option key={timeout} value={timeout}>{timeout / 1000} sec</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 px-3 py-2 text-xs"><input type="checkbox" checked={sessionSyncEnabled} disabled={!sessionSyncLoaded} onChange={event => void changeSessionSync(event.target.checked)} /> Sync saved chats across devices</label>
        <p className="px-3 pb-2 text-[11px] text-ink3">When enabled, chat text is stored with your GitGud account. Turning sync off deletes those server copies.</p>
        <label className="flex items-center gap-2 px-3 py-2 text-xs"><input type="checkbox" checked={onlineAI} onChange={event => void setOnlineAIEnabled(event.target.checked)} /> Use online AI for other requests</label>
        {onlineAIError && <p role="alert" className="px-3 text-xs text-rosy">{onlineAIError}</p>}
        <OpenRouterSettings key={userId} userId={userId} onChange={setOnlineAI} />
      </div>)}
      <div className="field-chat-draft-tools">
        <span role="status">{chatNotice}</span>
        <button type="button" title="Copy draft" aria-label="Copy draft" disabled={!input} onClick={() => void copyText(input)}><Copy size={15} /></button>
        <button type="button" title="Paste into draft" aria-label="Paste into draft" onClick={() => void pasteDraft()}><ClipboardPaste size={16} /></button>
      </div>
      <input ref={documentInput} type="file" className="hidden" accept="image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf"
        onChange={event => void selectTimetableDocument(event.currentTarget.files?.[0])} />
      {timetableDocument && <div className="flex items-center gap-2 px-3 py-1 text-xs text-ink2" role="status">
        <Paperclip size={14} /><span className="min-w-0 flex-1 truncate">{timetableDocument.name} · {timetableDocument.extraction === "on-device-ocr" ? "read on device" : "text extracted locally"}</span>
        <button type="button" aria-label="Remove timetable attachment" title="Remove attachment" onClick={() => setTimetableDocument(null)}><X size={14} /></button>
      </div>}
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
          onClick={() => documentInput.current?.click()}
          disabled={voiceState === "thinking" || extractingDocument}
          className="rounded-lg p-2"
          aria-label="Attach timetable image or PDF"
          title="Attach timetable image or PDF"
        >
          <Paperclip className="h-4 w-4" />
        </button>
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
        {voiceState === "thinking" && <button type="button" title="Cancel request" aria-label="Cancel request"
          onClick={() => void cancelOnlineRequest()}><X size={16} /></button>}
        <button
          type="submit"
          disabled={voiceState === "thinking" || voiceState === "listening" || extractingDocument}
          className="rounded-lg p-2"
          title="Send"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
