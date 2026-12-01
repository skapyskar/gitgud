"use client";

import React, { useEffect, useState } from "react";
import { Cloud, CloudOff, RefreshCw, AlertTriangle } from "lucide-react";
import { getSyncStatus, synchronizeNow, type SyncStatusSnapshot } from "@/lib/offline/syncEngine";
import { setActiveOfflineUserId } from "./taskApi";

export default function SyncStatusBadge({ userId }: { userId: string }) {
  const [status, setStatus] = useState<SyncStatusSnapshot | null>(null);
  const [syncing, setSyncing] = useState(false);

  const refresh = async () => {
    try {
      const s = await getSyncStatus(userId);
      setStatus(s);
    } catch {
      // IndexedDB unavailable in some restricted contexts
    }
  };

  const handleSync = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      const s = await synchronizeNow(userId);
      setStatus(s);
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    setActiveOfflineUserId(userId);
    void refresh();

    const onOnline = () => void handleSync();
    const onOffline = () => void refresh();
    const onVisibility = () => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        void handleSync();
      }
    };

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVisibility);
    const timer = window.setInterval(() => void refresh(), 30_000);

    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  if (!status) return null;

  const isOffline = status.state === "offline" || status.state === "delayed_warning";
  const hasConflict = status.state === "conflict";

  return (
    <button
      type="button"
      onClick={() => void handleSync()}
      title={
        status.delayedWarning
          ? "Offline for >10 minutes. Changes are saved locally and will sync when reconnected."
          : status.lastSyncAt
            ? `Last synced: ${new Date(status.lastSyncAt).toLocaleTimeString()}`
            : "Click to synchronize"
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
          : hasConflict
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
  );
}
