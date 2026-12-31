import type { Zone2Session } from './types';

const DB_NAME = 'bikram-zone2-v1';
const DB_VERSION = 1;
const STORE_NAME = 'sessions';

const memoryStore = new Map<string, Zone2Session>();
let dbPromise: Promise<IDBDatabase> | null = null;

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'sessionId' });
        store.createIndex('byWeekKey', 'weekKey', { unique: false });
        store.createIndex('byEndedAt', 'endedAt', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('Failed to open Zone 2 IndexedDB'));
    };
  });
  return dbPromise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Zone 2 IndexedDB request failed'));
  });
}

function sortSessions(sessions: Zone2Session[]): Zone2Session[] {
  return [...sessions].sort((a, b) => a.endedAt - b.endedAt || a.startedAt - b.startedAt);
}

export function isZone2Session(value: unknown): value is Zone2Session {
  if (typeof value !== 'object' || value === null) return false;
  const s = value as Record<string, unknown>;
  return (
    typeof s.sessionId === 'string' &&
    s.sessionId.length > 0 &&
    s.track === 'prescriptive_zone2' &&
    typeof s.startedAt === 'number' &&
    typeof s.endedAt === 'number' &&
    typeof s.weekKey === 'string'
  );
}

/** Upsert by sessionId so a pause/resume or double save cannot duplicate a session. */
export async function upsertZone2Session(session: Zone2Session): Promise<void> {
  if (!hasIndexedDb()) {
    memoryStore.set(session.sessionId, session);
    return;
  }
  const db = await openDb();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  await reqToPromise(tx.objectStore(STORE_NAME).put(session));
}

export async function getAllZone2Sessions(): Promise<Zone2Session[]> {
  if (!hasIndexedDb()) {
    return sortSessions([...memoryStore.values()]);
  }
  const db = await openDb();
  const tx = db.transaction(STORE_NAME, 'readonly');
  const all = (await reqToPromise(tx.objectStore(STORE_NAME).getAll())) as Zone2Session[];
  return sortSessions(all.filter(isZone2Session));
}

export async function deleteZone2Session(sessionId: string): Promise<void> {
  if (!hasIndexedDb()) {
    memoryStore.delete(sessionId);
    return;
  }
  const db = await openDb();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  await reqToPromise(tx.objectStore(STORE_NAME).delete(sessionId));
}

export async function clearAllZone2Sessions(): Promise<void> {
  if (!hasIndexedDb()) {
    memoryStore.clear();
    return;
  }
  const db = await openDb();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  await reqToPromise(tx.objectStore(STORE_NAME).clear());
}
