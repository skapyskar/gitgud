"use client";

import React, { useEffect, useState } from "react";
import { Cloud, CloudOff, RefreshCw, AlertTriangle, X } from "lucide-react";
import {
  getSyncStatus,
  resolveConflict,
  synchronizeNow,
  type SyncStatusSnapshot,
} from "@/lib/offline/syncEngine";
import { setActiveOfflineUserId } from "./taskApi";

export default function SyncStatusBadge({ userId }: { userId: string }) {
  const [status, setStatus] = useState<SyncStatusSnapshot | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [showConflicts, setShowConflicts] = useState(false);

  const refresh = async () => {
    try {
      const s = await getSyncStatus(userId);
      setStatus(s);
    } catch {
      // IndexedDB unavailable in restricted contexts
    }
  };

  const handleSync = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      const s = await synchronizeNow(userId);
      setStatus(s);
      setSyncError(null);
      if (s.conflicts.length > 0) setShowConflicts(true);
    } catch (error) {
      setSyncError(error instanceof Error ? error.message : "Synchronization failed");
    } finally {
      setSyncing(false);
    }
  };

  const handleResolve = async (clientMutationId: string, resolution: "keep_server" | "force_local") => {
    const s = await resolveConflict(userId, clientMutationId, resolution);
    setStatus(s);
    if (s.conflicts.length === 0) setShowConflicts(false);
  };

  useEffect(() => {
    setActiveOfflineUserId(userId);
    void refresh();
    void handleSync();

    const onOnline = () => void handleSync();
    const onOffline = () => void refresh();
    const onSyncUpdated = () => void refresh();
    const onVisibility = () => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        void handleSync();
      }
    };

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("gitgud:sync-updated", onSyncUpdated);
    document.addEventListener("visibilitychange", onVisibility);
    const timer = window.setInterval(() => void handleSync(), 30_000);

    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("gitgud:sync-updated", onSyncUpdated);
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearInterval(timer);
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
            ? "Offline for >10 minutes. Changes are saved locally and will sync when reconnected."
            : syncError ? "Sync failed" : hasConflict
              ? "Click to resolve sync conflicts"
              : status.lastSyncAt
                ? `Last synced: ${new Date(status.lastSyncAt).toLocaleTimeString()}`
                : "Click to synchronize")
        }
        className="fixed top-3 right-3 z-40 flex items-center gap-1.5 rounded-full border border-white/15 bg-black/60 px-3 py-1.5 text-xs font-medium text-white/90 backdrop-blur-md transition hover:bg-black/80"
      >
        {syncing ? (
          <RefreshCw className="h-3.5 w-3.5 animate-spin text-sky-400" />
        ) : hasConflict || status.delayedWarning ? (
          <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
        ) : isOffline ? (
          <CloudOff className="h-3.5 w-3.5 text-rose-400" />
        ) : (
          <Cloud className="h-3.5 w-3.5 text-emerald-400" />
        )}
        <span>
          {syncing
            ? "Syncing..."
            : syncError ? "Sync failed" : hasConflict
              ? `Conflict (${status.conflicts.length})`
              : status.delayedWarning
                ? `Offline >10m (${status.pendingCount})`
                : isOffline
                  ? `Offline (${status.pendingCount})`
                  : status.pendingCount > 0
                    ? `Pending (${status.pendingCount})`
                    : "Synced"}
        </span>
      </button>

      {showConflicts && status.conflicts.length > 0 && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-white/15 bg-zinc-950 p-4 text-white shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold">Sync Conflict Resolution</h3>
              <button type="button" onClick={() => setShowConflicts(false)} className="text-white/60 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex max-h-72 flex-col gap-3 overflow-y-auto text-xs">
              {status.conflicts.map((c) => (
                <div key={c.clientMutationId} className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3">
                  <p className="font-medium text-amber-200">{c.operation} — {c.entityId}</p>
                  <p>{c.lastError}</p>
                  <p className="mt-1 text-white/70">Local title: {String(c.payload.title ?? "(unchanged)")}</p>
                  <p className="text-white/70">Server title: {String(c.conflictServerTask?.title ?? "(unknown)")}</p>
                  <div className="mt-2.5 flex gap-2">
                    <button
                      type="button"
                      onClick={() => void handleResolve(c.clientMutationId, "keep_server")}
                      className="rounded-lg bg-white/10 px-2.5 py-1 hover:bg-white/20"
                    >
                      Keep Server
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleResolve(c.clientMutationId, "force_local")}
                      className="rounded-lg bg-amber-600 px-2.5 py-1 font-medium hover:bg-amber-500"
                    >
                      Force Local
                    </button>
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
