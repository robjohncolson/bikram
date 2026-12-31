import { poses } from '../data';
import { getAllZone2Sessions, loadZone2Prefs } from '../zone2';
import type { Zone2Session } from '../zone2';
import { buildLlmContextMarkdown } from './llmExport';
import { getAllCardHits } from './practiceDb';
import type { CardHit } from './types';

export const LIVE_LOG_STORAGE_KEY = 'bikram-llm-live-log-v1';

export interface LiveLogState {
  token: string;
  writeKey: string;
  url: string;
  autoUpdate: boolean;
  publishedAt: string;
  updatedAt: string;
}

export function liveLogHitLabel(hit: CardHit): string {
  if (hit.poseOrder === 0 || hit.poseId === 'nadi-shodhana') {
    return hit.segments[0]?.label || 'Card 0 · Nadi Shodhana';
  }
  const pose = poses.find((p) => p.id === hit.poseId);
  return pose ? `#${hit.poseOrder} ${pose.englishName}` : `Card #${hit.poseOrder}`;
}

function randomHex(byteCount: number): string {
  const bytes = new Uint8Array(byteCount);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function liveLogUrlForToken(token: string, origin = defaultOrigin()): string {
  return `${origin.replace(/\/$/, '')}/api/log/${token}.md`;
}

function defaultOrigin(): string {
  if (typeof location !== 'undefined' && location.origin) return location.origin;
  return 'https://bikram-chi.vercel.app';
}

export function loadLiveLogState(): LiveLogState | null {
  try {
    const raw = localStorage.getItem(LIVE_LOG_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LiveLogState>;
    if (
      typeof parsed.token !== 'string' ||
      typeof parsed.writeKey !== 'string' ||
      typeof parsed.url !== 'string'
    ) {
      return null;
    }
    return {
      token: parsed.token,
      writeKey: parsed.writeKey,
      url: parsed.url,
      autoUpdate: parsed.autoUpdate !== false,
      publishedAt: typeof parsed.publishedAt === 'string' ? parsed.publishedAt : '',
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
    };
  } catch {
    return null;
  }
}

export function saveLiveLogState(state: LiveLogState | null): void {
  try {
    if (!state) localStorage.removeItem(LIVE_LOG_STORAGE_KEY);
    else localStorage.setItem(LIVE_LOG_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // storage optional
  }
}

export function buildAllSessionsMarkdown(
  hits: readonly CardHit[],
  zone2Sessions: readonly Zone2Session[] = [],
): string {
  return buildLlmContextMarkdown(hits, {
    scopeLabel: 'All sessions',
    labelForHit: liveLogHitLabel,
    zone2Sessions,
    zone2WeeklyTarget: loadZone2Prefs().weeklyTarget,
  });
}

async function putLiveLog(
  state: LiveLogState,
  hits: readonly CardHit[],
  fetchImpl: typeof fetch,
): Promise<LiveLogState> {
  const zone2Sessions = await getAllZone2Sessions().catch(() => [] as Zone2Session[]);
  const markdown = buildAllSessionsMarkdown(hits, zone2Sessions);
  const res = await fetchImpl(`/api/log/${state.token}`, {
    method: 'PUT',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${state.writeKey}`,
    },
    body: JSON.stringify({
      writeKey: state.writeKey,
      markdown,
      sessionCount: hits.length + zone2Sessions.length,
    }),
  });
  if (res.status === 503) {
    throw new Error('Live log storage is not configured on the server yet.');
  }
  if (!res.ok) {
    throw new Error('Could not publish the live log link.');
  }
  const next: LiveLogState = {
    ...state,
    url: liveLogUrlForToken(state.token),
    updatedAt: new Date().toISOString(),
  };
  saveLiveLogState(next);
  return next;
}

export async function publishLiveLog(
  hits: readonly CardHit[],
  fetchImpl: typeof fetch = fetch,
): Promise<LiveLogState> {
  const existing = loadLiveLogState();
  const now = new Date().toISOString();
  const state: LiveLogState = existing ?? {
    token: randomHex(16),
    writeKey: randomHex(32),
    url: '',
    autoUpdate: true,
    publishedAt: now,
    updatedAt: now,
  };
  const published = await putLiveLog(
    { ...state, url: liveLogUrlForToken(state.token), publishedAt: state.publishedAt || now },
    hits,
    fetchImpl,
  );
  return published;
}

export async function syncLiveLogFromDevice(
  fetchImpl: typeof fetch = fetch,
): Promise<LiveLogState | null> {
  const state = loadLiveLogState();
  if (!state) return null;
  const hits = await getAllCardHits();
  return putLiveLog(state, hits, fetchImpl);
}

export async function stopLiveLog(fetchImpl: typeof fetch = fetch): Promise<void> {
  const state = loadLiveLogState();
  if (!state) return;
  try {
    const res = await fetchImpl(`/api/log/${state.token}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${state.writeKey}` },
    });
    if (!res.ok && res.status !== 404) {
      throw new Error('Could not stop sharing the live log.');
    }
    saveLiveLogState(null);
  } catch (err) {
    if (err instanceof Error) throw err;
    throw new Error('Could not stop sharing the live log.', { cause: err });
  }
}

export function setLiveLogAutoUpdate(autoUpdate: boolean): LiveLogState | null {
  const state = loadLiveLogState();
  if (!state) return null;
  const next = { ...state, autoUpdate };
  saveLiveLogState(next);
  return next;
}

let syncTimer: ReturnType<typeof setTimeout> | null = null;

export function scheduleLiveLogSync(): void {
  const state = loadLiveLogState();
  if (!state?.autoUpdate) return;
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncTimer = null;
    void syncLiveLogFromDevice().catch(() => {
      // Keep the local log usable if the live copy cannot refresh.
    });
  }, 1500);
}
