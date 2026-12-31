import { describe, expect, it } from 'vitest';
import { handleLiveLogRequest, sha256Hex } from './logHandler';
import { createMemoryLiveLogStore } from './liveLogStore';

const TOKEN = 'a'.repeat(32);
const WRITE_KEY = 'b'.repeat(64);
const OTHER_KEY = 'c'.repeat(64);

function request(method: string, path: string, init: RequestInit = {}): Request {
  return new Request(`https://bikram-chi.vercel.app${path}`, { method, ...init });
}

describe('live log API', () => {
  it('rejects a short or non-hex token', async () => {
    const store = createMemoryLiveLogStore(new Map());
    const res = await handleLiveLogRequest(request('GET', '/api/log/not-a-token.md'), store);
    expect(res.status).toBe(400);
  });

  it('returns 404 for an unpublished token', async () => {
    const store = createMemoryLiveLogStore(new Map());
    const res = await handleLiveLogRequest(request('GET', `/api/log/${TOKEN}.md`), store);
    expect(res.status).toBe(404);
  });

  it('publishes markdown and serves it as uncached plain text', async () => {
    const store = createMemoryLiveLogStore(new Map());
    const put = await handleLiveLogRequest(
      request('PUT', `/api/log/${TOKEN}`, {
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${WRITE_KEY}`,
        },
        body: JSON.stringify({
          writeKey: WRITE_KEY,
          markdown: '# Personal Yoga & Breathwork Biomarker Log\n',
          sessionCount: 2,
        }),
      }),
      store,
    );
    expect(put.status).toBe(201);

    const get = await handleLiveLogRequest(request('GET', `/api/log/${TOKEN}.md`), store);
    expect(get.status).toBe(200);
    expect(get.headers.get('content-type')).toBe('text/markdown; charset=utf-8');
    expect(get.headers.get('cache-control')).toBe('no-store');
    expect(get.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(await get.text()).toContain('Personal Yoga & Breathwork Biomarker Log');

    const stored = await store.get(TOKEN);
    expect(stored?.writeKeyHash).toBe(await sha256Hex(WRITE_KEY));
    expect(stored?.writeKeyHash).not.toBe(WRITE_KEY);
  });

  it('refuses an overwrite from a different write key', async () => {
    const store = createMemoryLiveLogStore(new Map());
    await handleLiveLogRequest(
      request('PUT', `/api/log/${TOKEN}`, {
        headers: { 'content-type': 'application/json', authorization: `Bearer ${WRITE_KEY}` },
        body: JSON.stringify({ markdown: 'first', sessionCount: 1 }),
      }),
      store,
    );
    const hijack = await handleLiveLogRequest(
      request('PUT', `/api/log/${TOKEN}`, {
        headers: { 'content-type': 'application/json', authorization: `Bearer ${OTHER_KEY}` },
        body: JSON.stringify({ markdown: 'hijacked', sessionCount: 1 }),
      }),
      store,
    );
    expect(hijack.status).toBe(401);
    const get = await handleLiveLogRequest(request('GET', `/api/log/${TOKEN}`), store);
    expect(await get.text()).toBe('first');
  });

  it('updates with the matching write key and deletes on stop sharing', async () => {
    const store = createMemoryLiveLogStore(new Map());
    await handleLiveLogRequest(
      request('PUT', `/api/log/${TOKEN}`, {
        headers: { 'content-type': 'application/json', authorization: `Bearer ${WRITE_KEY}` },
        body: JSON.stringify({ markdown: 'first', sessionCount: 1 }),
      }),
      store,
    );
    const update = await handleLiveLogRequest(
      request('PUT', `/api/log/${TOKEN}`, {
        headers: { 'content-type': 'application/json', authorization: `Bearer ${WRITE_KEY}` },
        body: JSON.stringify({ markdown: 'second', sessionCount: 2 }),
      }),
      store,
    );
    expect(update.status).toBe(200);
    expect(await (await handleLiveLogRequest(request('GET', `/api/log/${TOKEN}.md`), store)).text()).toBe(
      'second',
    );

    const wrongDelete = await handleLiveLogRequest(
      request('DELETE', `/api/log/${TOKEN}`, {
        headers: { authorization: `Bearer ${OTHER_KEY}` },
      }),
      store,
    );
    expect(wrongDelete.status).toBe(401);

    const del = await handleLiveLogRequest(
      request('DELETE', `/api/log/${TOKEN}`, {
        headers: { authorization: `Bearer ${WRITE_KEY}` },
      }),
      store,
    );
    expect(del.status).toBe(200);
    const missing = await handleLiveLogRequest(request('GET', `/api/log/${TOKEN}.md`), store);
    expect(missing.status).toBe(404);
  });
});
