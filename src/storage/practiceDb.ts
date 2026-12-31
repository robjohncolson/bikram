import type { CardHit, ExportEnvelope } from './types';

const DB_NAME = 'bikram-observatory-v1';
const DB_VERSION = 1;
const STORE_NAME = 'cardHits';

const memoryStore = new Map<string, CardHit>();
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
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('byDateKey', 'dateKey', { unique: false });
        store.createIndex('byPoseId', 'poseId', { unique: false });
        store.createIndex('byStartedAt', 'startedAt', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('Failed to open IndexedDB'));
    };
  });
  return dbPromise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function sortByStartedAt(hits: CardHit[]): CardHit[] {
  return [...hits].sort((a, b) => a.startedAt - b.startedAt);
}

/** Local calendar date key (`YYYY-MM-DD`). */
export function localDateKey(epochMs: number = Date.now()): string {
  const d = new Date(epochMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export async function recordCardHit(hit: CardHit): Promise<void> {
  if (!hasIndexedDb()) {
    memoryStore.set(hit.id, hit);
    return;
  }
  const db = await openDb();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  await reqToPromise(tx.objectStore(STORE_NAME).put(hit));
}

export async function getAllCardHits(): Promise<CardHit[]> {
  if (!hasIndexedDb()) {
    return sortByStartedAt([...memoryStore.values()]);
  }
  const db = await openDb();
  const tx = db.transaction(STORE_NAME, 'readonly');
  const all = (await reqToPromise(tx.objectStore(STORE_NAME).getAll())) as CardHit[];
  return sortByStartedAt(all);
}

export async function getHitsByDateKey(dateKey: string): Promise<CardHit[]> {
  if (!hasIndexedDb()) {
    return sortByStartedAt([...memoryStore.values()].filter((h) => h.dateKey === dateKey));
  }
  const db = await openDb();
  const tx = db.transaction(STORE_NAME, 'readonly');
  const index = tx.objectStore(STORE_NAME).index('byDateKey');
  const hits = (await reqToPromise(index.getAll(dateKey))) as CardHit[];
  return sortByStartedAt(hits);
}

export async function getHitsByPoseId(poseId: string): Promise<CardHit[]> {
  if (!hasIndexedDb()) {
    return sortByStartedAt([...memoryStore.values()].filter((h) => h.poseId === poseId));
  }
  const db = await openDb();
  const tx = db.transaction(STORE_NAME, 'readonly');
  const index = tx.objectStore(STORE_NAME).index('byPoseId');
  const hits = (await reqToPromise(index.getAll(poseId))) as CardHit[];
  return sortByStartedAt(hits);
}

export async function deleteCardHit(id: string): Promise<void> {
  if (!hasIndexedDb()) {
    memoryStore.delete(id);
    return;
  }
  const db = await openDb();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  await reqToPromise(tx.objectStore(STORE_NAME).delete(id));
}

export async function clearAllCardHits(): Promise<void> {
  if (!hasIndexedDb()) {
    memoryStore.clear();
    return;
  }
  const db = await openDb();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  await reqToPromise(tx.objectStore(STORE_NAME).clear());
}

export async function exportCardHitsJson(): Promise<string> {
  const hits = await getAllCardHits();
  const envelope: ExportEnvelope = {
    version: 1,
    exportedAt: new Date().toISOString(),
    hits,
  };
  return JSON.stringify(envelope, null, 2);
}

function isValidCardHit(value: unknown): value is CardHit {
  if (typeof value !== 'object' || value === null) return false;
  const h = value as Record<string, unknown>;
  return (
    typeof h.id === 'string' &&
    h.id.length > 0 &&
    typeof h.runId === 'string' &&
    typeof h.dateKey === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(h.dateKey) &&
    typeof h.startedAt === 'number' &&
    Number.isFinite(h.startedAt) &&
    typeof h.completedAt === 'number' &&
    Number.isFinite(h.completedAt) &&
    typeof h.durationSec === 'number' &&
    Number.isFinite(h.durationSec) &&
    typeof h.poseId === 'string' &&
    h.poseId.length > 0 &&
    typeof h.poseOrder === 'number' &&
    Number.isInteger(h.poseOrder) &&
    h.poseOrder >= 0 &&
    (h.sets === 1 || h.sets === 2) &&
    (h.pace === 4 || h.pace === 6) &&
    (h.mode === 'card' || h.mode === 'ladder' || h.mode === 'class') &&
    Array.isArray(h.segments)
  );
}

export async function importCardHitsJson(raw: string): Promise<{ imported: number }> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('Invalid JSON file');
  }

  let candidates: unknown[];
  if (Array.isArray(parsed)) {
    candidates = parsed;
  } else if (
    typeof parsed === 'object' &&
    parsed !== null &&
    (parsed as Record<string, unknown>).version === 1 &&
    Array.isArray((parsed as Record<string, unknown>).hits)
  ) {
    candidates = (parsed as Record<string, unknown>).hits as unknown[];
  } else {
    throw new Error('Unsupported backup format');
  }

  const valid: CardHit[] = [];
  for (const item of candidates) {
    if (!isValidCardHit(item)) {
      throw new Error('Backup contains an invalid card hit record');
    }
    valid.push(item);
  }

  if (!hasIndexedDb()) {
    for (const hit of valid) memoryStore.set(hit.id, hit);
    return { imported: valid.length };
  }

  const db = await openDb();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  const store = tx.objectStore(STORE_NAME);
  await Promise.all(valid.map((hit) => reqToPromise(store.put(hit))));
  return { imported: valid.length };
}
