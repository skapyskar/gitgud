"use client";

import React, { useEffect, useRef, useState } from "react";
import { Cloud, CloudOff, RefreshCw, AlertTriangle, X } from "lucide-react";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  canReapplyConflict,
  getSyncStatus,
  resolveConflict,
  synchronizeNow,
  type SyncStatusSnapshot,
} from "@/lib/offline/syncEngine";
import { setActiveOfflineUserId } from "./taskApi";

export default function SyncStatusBadge({ userId, inline = false }: { userId: string; inline?: boolean }) {
  const [status, setStatus] = useState<SyncStatusSnapshot | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [showConflicts, setShowConflicts] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [resolutionError, setResolutionError] = useState("");
  const announced = useRef(new Set<string>());

  const refresh = async () => {
    try {
      const s = await getSyncStatus(userId);
      setStatus(s);
    } catch {
      // IndexedDB unavailable in restricted contexts
    }
  };

  const handleSync = async (requestFreshAfterCurrent = false) => {
    if (syncing && !requestFreshAfterCurrent) return;
    setSyncing(true);
    try {
      const s = await synchronizeNow(userId, requestFreshAfterCurrent);
      setStatus(s);
      setSyncError(null);
      if (s.conflicts.some(conflict => !announced.current.has(conflict.clientMutationId))) setShowConflicts(true);
      announced.current = new Set(s.conflicts.map(conflict => conflict.clientMutationId));
      return true;
    } catch (error) {
      setSyncError(error instanceof Error ? error.message : "Synchronization failed");
      return false;
    } finally {
      setSyncing(false);
    }
  };

  const handleResolve = async (clientMutationId: string, resolution: "keep_server" | "force_local") => {
    setResolving(true);
    setResolutionError("");
    try {
      const s = await resolveConflict(userId, clientMutationId, resolution);
      setStatus(s);
      if (s.conflicts.length === 0) setShowConflicts(false);
    } catch (error) {
      setResolutionError(error instanceof Error ? error.message : "Could not update sync status.");
      await refresh();
    } finally {
      setResolving(false);
    }
  };

  useEffect(() => {
    setActiveOfflineUserId(userId);
    void refresh();
    void handleSync();
    let realtime: SupabaseClient | null = null;
    let realtimeChannel: ReturnType<SupabaseClient["channel"]> | null = null;
    let tokenRefresh: number | undefined;
    let reconnectTimer: number | undefined;
    let fallbackTimer: number | undefined;
    let coalesceTimer: number | undefined;
    let realtimeReady = false;
    let disposed = false;
    let connectingRealtime = false;
    let reconnectAttempt = 0;

    const scheduleRealtimeReconnect = () => {
      if (disposed || reconnectTimer !== undefined) return;
      const delay = Math.min(60_000, 1000 * (2 ** Math.min(reconnectAttempt++, 6)));
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = undefined;
        if (realtimeChannel && realtime) {
          const oldChannel = realtimeChannel;
          realtimeChannel = null;
          void realtime.removeChannel(oldChannel);
        }
        void connectRealtime();
      }, delay);
    };

    const queueAuthoritativeSync = () => {
      if (disposed || coalesceTimer !== undefined) return;
      coalesceTimer = window.setTimeout(() => {
        coalesceTimer = undefined;
        void handleSync(true);
      }, 125);
    };

    const setRealtimeReady = (ready: boolean) => {
      if (realtimeReady === ready || disposed) return;
      realtimeReady = ready;
      if (fallbackTimer !== undefined) window.clearInterval(fallbackTimer);
      // Retain a slow reconciliation fallback for missed events and SDK outages.
      // A connected private channel reduces that safety poll to once every five minutes.
      fallbackTimer = window.setInterval(() => {
        if (document.visibilityState === "visible" && navigator.onLine) void handleSync();
        else void refresh();
      }, realtimeReady ? 5 * 60_000 : 60_000);
    };

    const connectRealtime = async () => {
      if (disposed || connectingRealtime) return;
      connectingRealtime = true;
      try {
        const response = await fetch("/api/sync/realtime-token", {
          headers: { "X-GitGud-Account": userId }, cache: "no-store",
        });
        if (!response.ok) { scheduleRealtimeReconnect(); return; }
        const config = await response.json() as { enabled?: boolean; url?: string; anonKey?: string; token?: string; expiresAt?: number };
        if (disposed || !config.enabled || !config.url || !config.anonKey || !config.token || !config.expiresAt) return;
        if (!realtime) realtime = createClient(config.url, config.anonKey, {
          auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        });
        await realtime.realtime.setAuth(config.token);
        if (disposed) return;
        if (!realtimeChannel) {
          realtimeChannel = realtime.channel(`user:${userId}`, {
            config: { private: true, broadcast: { ack: false, self: false } },
          }).on("broadcast", { event: "sync-invalidate" }, queueAuthoritativeSync);
          realtimeChannel.subscribe((status) => {
            if (status === "SUBSCRIBED") {
              if (reconnectTimer !== undefined) window.clearTimeout(reconnectTimer);
              reconnectTimer = undefined;
              reconnectAttempt = 0;
              setRealtimeReady(true);
              // Catch changes committed between the first pull and subscription.
              queueAuthoritativeSync();
            } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
              setRealtimeReady(false);
              scheduleRealtimeReconnect();
            }
          });
        }
        if (tokenRefresh !== undefined) window.clearTimeout(tokenRefresh);
        tokenRefresh = window.setTimeout(() => { void connectRealtime(); }, Math.max(15_000, config.expiresAt - Date.now() - 60_000));
      } catch {
        // Realtime is an optimization. Existing authenticated pull/reconnect paths remain authoritative.
        scheduleRealtimeReconnect();
      } finally {
        connectingRealtime = false;
      }
    };
    void connectRealtime();
    fallbackTimer = window.setInterval(() => {
      if (document.visibilityState === "visible" && navigator.onLine) void handleSync();
      else void refresh();
    }, 60_000);

    const onOnline = () => { void handleSync(); if (!realtimeReady) void connectRealtime(); };
    const onOffline = () => void refresh();
    const onSyncUpdated = () => void refresh();
    const onVisibility = () => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        void handleSync();
        if (!realtimeReady) void connectRealtime();
      }
    };

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("gitgud:sync-updated", onSyncUpdated);
    document.addEventListener("visibilitychange", onVisibility);
    // One bounded polling fallback remains for missed events and disabled Realtime.
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("gitgud:sync-updated", onSyncUpdated);
      document.removeEventListener("visibilitychange", onVisibility);
      disposed = true;
      if (tokenRefresh !== undefined) window.clearTimeout(tokenRefresh);
      if (reconnectTimer !== undefined) window.clearTimeout(reconnectTimer);
      if (fallbackTimer !== undefined) window.clearInterval(fallbackTimer);
      if (coalesceTimer !== undefined) window.clearTimeout(coalesceTimer);
      if (realtimeChannel && realtime) void realtime.removeChannel(realtimeChannel);
      if (realtime) void realtime.removeAllChannels();
      setActiveOfflineUserId(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  if (!status) return null;

  const isOffline = status.state === "offline" || status.state === "delayed_warning";
  const hasConflict = status.state === "conflict";

  return (
    <>
      <button
        type="button"
        onClick={() => (hasConflict ? setShowConflicts(true) : void handleSync())}
        title={syncError ?? (
          status.delayedWarning
            ? "Changes are saved on this device and will sync when you reconnect."
            : hasConflict
              ? "Click to resolve sync conflicts"
              : status.lastSyncAt
                ? `Last synced: ${new Date(status.lastSyncAt).toLocaleTimeString()}`
                : "Click to synchronize")
        }
        className={(inline ? "" : "fixed top-[calc(env(safe-area-inset-top)+0.75rem)] right-3 z-40 ") + "field-sync-badge flex items-center gap-1.5 min-h-11 rounded-full border border-line px-3 py-1.5 text-xs font-medium text-ink"}
      >
        {syncing ? (
          <RefreshCw className="h-3.5 w-3.5 motion-safe:animate-spin text-hab" />
        ) : syncError ? (
          <AlertTriangle className="h-3.5 w-3.5 text-rosy" />
        ) : hasConflict || status.delayedWarning ? (
          <AlertTriangle className="h-3.5 w-3.5 text-gold" />
        ) : isOffline ? (
          <CloudOff className="h-3.5 w-3.5 text-ink3" />
        ) : (
          <Cloud className={`h-3.5 w-3.5 ${status.pendingCount > 0 ? "text-hab" : "text-acc"}`} />
        )}
        <span>
          {syncing
            ? "Syncing..."
            : syncError ? "Sync failed" : hasConflict
              ? `Conflict (${status.conflicts.length})`
              : status.delayedWarning
                ? `Saved offline (${status.pendingCount})`
                : isOffline
                  ? `Offline (${status.pendingCount})`
                  : status.pendingCount > 0
                    ? `Pending (${status.pendingCount})`
                    : "Synced"}
        </span>
      </button>

      {showConflicts && (
        <div className="field-overlay fixed inset-0 z-50 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="sync-heading" className="field-sync-dialog w-full max-w-md r-lg border p-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 id="sync-heading" className="text-base font-semibold">Review sync changes</h3>
              <button type="button" onClick={() => setShowConflicts(false)} aria-label="Close sync changes" className="grid h-11 w-11 place-items-center r-md text-ink2 hover:text-ink">
                <X className="h-4 w-4" />
              </button>
            </div>
            {resolutionError && <p role="alert" className="mb-3 text-sm text-rosy">{resolutionError}</p>}
            <div className="flex max-h-72 flex-col gap-3 overflow-y-auto text-xs">
              {status.conflicts.map((c) => (
                <div key={c.clientMutationId} className="r-md border border-line p-3">
                  <p className="font-medium text-gold">{c.rejected ? "Change rejected" : "Changed on another device"}</p>
                  <p>{c.lastError}</p>
                  <p className="mt-1 text-ink2">Local title: {String(c.payload.title ?? "(unchanged)")}</p>
                  <p className="text-ink2">Server title: {String(c.conflictServerTask?.title ?? "(unknown)")}</p>
                  <div className="mt-2.5 flex gap-2">
                    <button
                      type="button"
                      onClick={() => void handleResolve(c.clientMutationId, "keep_server")}
                      disabled={resolving}
                      className="chip chip-hover min-h-11 r-md px-3 disabled:opacity-50"
                    >
                      {c.rejected ? "Discard change" : "Keep Server"}
                    </button>
                    {canReapplyConflict(c) && <button
                      type="button" disabled={resolving}
                      onClick={() => void handleResolve(c.clientMutationId, "force_local")}
                      className="grad-primary min-h-11 r-md px-3 font-semibold disabled:opacity-50"
                    >
                      Reapply my change
                    </button>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
