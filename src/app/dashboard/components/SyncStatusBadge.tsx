"use client";

import React, { useEffect, useRef, useState } from "react";
import { Cloud, CloudOff, RefreshCw, AlertTriangle, X } from "lucide-react";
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

  const handleSync = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      const s = await synchronizeNow(userId);
      setStatus(s);
      setSyncError(null);
      if (s.conflicts.some(conflict => !announced.current.has(conflict.clientMutationId))) setShowConflicts(true);
      announced.current = new Set(s.conflicts.map(conflict => conflict.clientMutationId));
    } catch (error) {
      setSyncError(error instanceof Error ? error.message : "Synchronization failed");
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
    // Keep cross-device updates reasonably fresh without polling the server twice
    // per minute on every open dashboard. Reconnect, visibility, mutation and
    // explicit-sync events still trigger an immediate reconciliation.
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible" && navigator.onLine) void handleSync();
      else void refresh();
    }, 60_000);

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
