import type { LiveLogRecord, LiveLogStore } from './liveLogStore.js';

export const LIVE_LOG_TOKEN_RE = /^[a-f0-9]{32}$/;
export const LIVE_LOG_WRITE_KEY_RE = /^[a-f0-9]{64}$/;
export const LIVE_LOG_MAX_MARKDOWN_CHARS = 1_500_000;
export const LIVE_LOG_MAX_BODY_CHARS = 1_600_000;

const MARKDOWN_HEADERS = {
  'content-type': 'text/markdown; charset=utf-8',
  'cache-control': 'no-store',
  'x-robots-tag': 'noindex, nofollow',
  'access-control-allow-origin': '*',
};

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

function markdownResponse(markdown: string, method: string): Response {
  return new Response(method === 'HEAD' ? null : markdown, {
    status: 200,
    headers: MARKDOWN_HEADERS,
  });
}

export function tokenFromRequest(request: Request): string | null {
  const url = new URL(request.url);
  const queryToken = url.searchParams.get('token');
  if (queryToken) return normalizeToken(queryToken);
  const parts = url.pathname.split('/').filter(Boolean);
  const last = parts[parts.length - 1] ?? '';
  if (last === 'log') return null;
  return normalizeToken(last);
}

function normalizeToken(raw: string): string | null {
  const token = raw.endsWith('.md') ? raw.slice(0, -3) : raw;
  return LIVE_LOG_TOKEN_RE.test(token) ? token : null;
}

function writeKeyFromRequest(request: Request, bodyKey?: unknown): string | null {
  const header = request.headers.get('authorization');
  if (header?.toLowerCase().startsWith('bearer ')) {
    const key = header.slice(7).trim();
    if (LIVE_LOG_WRITE_KEY_RE.test(key)) return key;
  }
  const alt = request.headers.get('x-write-key');
  if (alt && LIVE_LOG_WRITE_KEY_RE.test(alt.trim())) return alt.trim();
  if (typeof bodyKey === 'string' && LIVE_LOG_WRITE_KEY_RE.test(bodyKey)) return bodyKey;
  return null;
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function hashesEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i];
  return diff === 0;
}

async function readJsonBody(request: Request): Promise<unknown> {
  const raw = await request.text();
  if (!raw || raw.length > LIVE_LOG_MAX_BODY_CHARS) {
    throw new Error('invalid-body');
  }
  return JSON.parse(raw) as unknown;
}

function storeUnavailable(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return /BLOB_|No token|oidc|credentials|not configured/i.test(message);
}

export async function handleLiveLogRequest(
  request: Request,
  store: LiveLogStore,
): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'GET, HEAD, PUT, DELETE, OPTIONS',
        'access-control-allow-headers': 'authorization, content-type, x-write-key',
        'cache-control': 'no-store',
      },
    });
  }

  const token = tokenFromRequest(request);
  if (!token) {
    return json(400, { error: 'Invalid log token' });
  }

  try {
    if (request.method === 'GET' || request.method === 'HEAD') {
      const record = await store.get(token);
      if (!record) return json(404, { error: 'Log not found' });
      return markdownResponse(record.markdown, request.method);
    }

    if (request.method === 'PUT') {
      let payload: { writeKey?: unknown; markdown?: unknown; sessionCount?: unknown };
      try {
        payload = (await readJsonBody(request)) as {
          writeKey?: unknown;
          markdown?: unknown;
          sessionCount?: unknown;
        };
      } catch {
        return json(400, { error: 'Invalid JSON body' });
      }
      const writeKey = writeKeyFromRequest(request, payload.writeKey);
      if (!writeKey) return json(401, { error: 'Missing write key' });
      if (typeof payload.markdown !== 'string' || payload.markdown.length === 0) {
        return json(400, { error: 'Missing markdown' });
      }
      if (payload.markdown.length > LIVE_LOG_MAX_MARKDOWN_CHARS) {
        return json(413, { error: 'Markdown too large' });
      }

      const writeKeyHash = await sha256Hex(writeKey);
      const existing = await store.get(token);
      if (existing && !hashesEqual(existing.writeKeyHash, writeKeyHash)) {
        return json(401, { error: 'Write key does not match' });
      }

      const sessionCount =
        typeof payload.sessionCount === 'number' && Number.isFinite(payload.sessionCount)
          ? Math.max(0, Math.floor(payload.sessionCount))
          : 0;
      const record: LiveLogRecord = {
        writeKeyHash,
        markdown: payload.markdown,
        updatedAt: new Date().toISOString(),
        sessionCount,
      };
      await store.put(token, record);
      return json(existing ? 200 : 201, {
        ok: true,
        updatedAt: record.updatedAt,
        sessionCount: record.sessionCount,
      });
    }

    if (request.method === 'DELETE') {
      const writeKey = writeKeyFromRequest(request);
      if (!writeKey) return json(401, { error: 'Missing write key' });
      const existing = await store.get(token);
      if (!existing) return json(404, { error: 'Log not found' });
      const writeKeyHash = await sha256Hex(writeKey);
      if (!hashesEqual(existing.writeKeyHash, writeKeyHash)) {
        return json(401, { error: 'Write key does not match' });
      }
      await store.delete(token);
      return json(200, { ok: true });
    }

    return json(405, { error: 'Method not allowed' });
  } catch (err) {
    if (storeUnavailable(err)) {
      return json(503, { error: 'Live log storage is not configured' });
    }
    console.error('api/log error:', err);
    return json(502, { error: 'Live log request failed' });
  }
}
