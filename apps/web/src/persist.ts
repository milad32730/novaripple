const DB_NAME = "novaripple";
const STORE = "projects";
const KEY = "current";

export interface PersistResult {
  ok: boolean;
  fallback: boolean;
  message?: string;
}

let memory: string | null = null;
let warned = false;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB unavailable"));
  });
}

export async function saveProjectJson(json: string): Promise<PersistResult> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(json, KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("save failed"));
    });
    return { ok: true, fallback: false };
  } catch {
    memory = json;
    return {
      ok: true,
      fallback: true,
      message: warned ? undefined : "IndexedDB is unavailable. The project is kept in memory for this session only.",
    };
  } finally {
    warned = true;
  }
}

export async function loadProjectJson(): Promise<{ json: string | null; fallback: boolean; message?: string }> {
  try {
    const db = await openDb();
    const json = await new Promise<string | null>((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const request = tx.objectStore(STORE).get(KEY);
      request.onsuccess = () => resolve((request.result as string | undefined) ?? null);
      request.onerror = () => reject(request.error ?? new Error("load failed"));
    });
    return { json, fallback: false };
  } catch {
    return {
      json: memory,
      fallback: true,
      message: "IndexedDB is unavailable. Using in-memory storage for this session.",
    };
  }
}
