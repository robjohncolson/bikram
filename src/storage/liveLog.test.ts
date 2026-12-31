import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAllZone2Sessions } from '../zone2/store';
import {
  LIVE_LOG_STORAGE_KEY,
  loadLiveLogState,
  publishLiveLog,
  saveLiveLogState,
  stopLiveLog,
} from './liveLog';
import type { CardHit } from './types';

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear() {
      data.clear();
    },
    getItem(key) {
      return data.get(key) ?? null;
    },
    key(index) {
      return [...data.keys()][index] ?? null;
    },
    removeItem(key) {
      data.delete(key);
    },
    setItem(key, value) {
      data.set(key, value);
    },
  };
}

const hit: CardHit = {
  id: 'ns-1',
  runId: 'ns-1',
  dateKey: '2026-12-31',
  startedAt: 1,
  completedAt: 2,
  durationSec: 60,
  poseId: 'nadi-shodhana',
  poseOrder: 0,
  sets: 1,
  pace: 6,
  mode: 'card',
  segments: [],
};

describe('liveLog client', () => {
  beforeEach(async () => {
    vi.stubGlobal('localStorage', memoryStorage());
    vi.stubGlobal('location', { origin: 'https://bikram-chi.vercel.app' });
    await clearAllZone2Sessions();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('publishes all-session markdown and stores the unguessable URL locally', async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toMatch(/^\/api\/log\/[a-f0-9]{32}$/);
      expect(init?.method).toBe('PUT');
      const body = JSON.parse(String(init?.body)) as { markdown: string; sessionCount: number };
      expect(body.sessionCount).toBe(1);
      expect(body.markdown).toContain('Scope:** All sessions');
      expect(body.markdown).toContain('Card 0 · Nadi Shodhana');
      return new Response(JSON.stringify({ ok: true }), { status: 201 });
    }) as unknown as typeof fetch;

    const state = await publishLiveLog([hit], fetchImpl);
    expect(state.token).toMatch(/^[a-f0-9]{32}$/);
    expect(state.writeKey).toMatch(/^[a-f0-9]{64}$/);
    expect(state.url).toBe(`https://bikram-chi.vercel.app/api/log/${state.token}.md`);
    expect(loadLiveLogState()?.url).toBe(state.url);
    expect(localStorage.getItem(LIVE_LOG_STORAGE_KEY)).toContain(state.token);
  });

  it('clears local sharing state after stop sharing', async () => {
    saveLiveLogState({
      token: 'a'.repeat(32),
      writeKey: 'b'.repeat(64),
      url: `https://bikram-chi.vercel.app/api/log/${'a'.repeat(32)}.md`,
      autoUpdate: true,
      publishedAt: '2026-12-31T00:00:00.000Z',
      updatedAt: '2026-12-31T00:00:00.000Z',
    });
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 })) as unknown as typeof fetch;
    await stopLiveLog(fetchImpl);
    expect(loadLiveLogState()).toBeNull();
  });
});
