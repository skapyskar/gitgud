"use client";

export interface OutboxMutation {
  clientMutationId: string;
  operation: "CREATE_TASK" | "UPDATE_TASK" | "DELETE_TASK" | "COMPLETE_TASK" | "UNCOMPLETE_TASK";
  entityType: "TASK";
  entityId?: string;
  payload: Record<string, unknown>;
  createdAt: number;
  retries: number;
  nextRetryAt?: number;
  lastError?: string;
  conflictServerTask?: Record<string, unknown>;
}

const DB_PREFIX = "gitgud_offline_";
const DB_VERSION = 1;

function openUserDb(userId: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is not available"));
      return;
    }
    const req = indexedDB.open(`${DB_PREFIX}${userId}`, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("tasks")) db.createObjectStore("tasks", { keyPath: "id" });
      if (!db.objectStoreNames.contains("dayLogs")) db.createObjectStore("dayLogs", { keyPath: "id" });
      if (!db.objectStoreNames.contains("outbox")) db.createObjectStore("outbox", { keyPath: "clientMutationId" });
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: "key" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore<T>(
  userId: string,
  storeName: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const db = await openUserDb(userId);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    const req = fn(store);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => db.close();
  });
}

export async function getOutbox(userId: string): Promise<OutboxMutation[]> {
  const rows = await withStore<OutboxMutation[]>(userId, "outbox", "readonly", (s) => s.getAll());
  return (rows ?? []).sort((a, b) => a.createdAt - b.createdAt);
}

export async function putOutboxMutation(userId: string, mut: OutboxMutation): Promise<void> {
  await withStore(userId, "outbox", "readwrite", (s) => s.put(mut));
}

export async function removeOutboxMutation(userId: string, clientMutationId: string): Promise<void> {
  await withStore(userId, "outbox", "readwrite", (s) => s.delete(clientMutationId));
}

export async function getMeta<T = unknown>(userId: string, key: string): Promise<T | null> {
  const row = await withStore<{ key: string; value: T } | undefined>(userId, "meta", "readonly", (s) => s.get(key));
  return row ? row.value : null;
}

export async function setMeta<T = unknown>(userId: string, key: string, value: T): Promise<void> {
  await withStore(userId, "meta", "readwrite", (s) => s.put({ key, value }));
}

export async function putTasks(userId: string, tasks: Array<Record<string, unknown>>): Promise<void> {
  if (tasks.length === 0) return;
  const db = await openUserDb(userId);
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("tasks", "readwrite");
    const store = tx.objectStore("tasks");
    for (const t of tasks) store.put(t);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteLocalTasks(userId: string, taskIds: string[]): Promise<void> {
  if (taskIds.length === 0) return;
  const db = await openUserDb(userId);
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("tasks", "readwrite");
    const store = tx.objectStore("tasks");
    for (const id of taskIds) store.delete(id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => reject(tx.error);
  });
}

export async function getLocalTasks(userId: string): Promise<Array<Record<string, unknown>>> {
  return (await withStore<Array<Record<string, unknown>>>(userId, "tasks", "readonly", (s) => s.getAll())) ?? [];
}

export async function putDayLogs(userId: string, dayLogs: Array<Record<string, unknown>>): Promise<void> {
  if (dayLogs.length === 0) return;
  const db = await openUserDb(userId);
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("dayLogs", "readwrite");
    const store = tx.objectStore("dayLogs");
    for (const d of dayLogs) store.put(d);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => reject(tx.error);
  });
}

export async function getLocalDayLogs(userId: string): Promise<Array<Record<string, unknown>>> {
  return (await withStore<Array<Record<string, unknown>>>(userId, "dayLogs", "readonly", (s) => s.getAll())) ?? [];
}

export async function clearAccountData(userId: string): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(`${DB_PREFIX}${userId}`);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}
