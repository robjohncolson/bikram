import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import { configDefaults } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { handleLiveLogRequest } from './api/logHandler.js';
import { createMemoryLiveLogStore } from './api/liveLogStore.js';

const DEEPSEEK_ENDPOINT = 'https://api.deepseek.com/chat/completions';
const REFLECT_SYSTEM_PROMPT =
  "You are a quiet, perceptive yoga and pranayama teacher writing a brief field note for a practitioner who also teaches statistics. Write 2 to 3 calm, concrete sentences in second person ('you'). Lead with what actually happened in plain English while staying strictly faithful to each metric's plainMeaning — never contradict it (for example, if plainMeaning calls a small RSA swing modest coupling, never claim the heart began riding the breath wave). Within-session HR drift is descriptive only: never claim statistical significance or quote a p-value for a single sit's HR trace. Cite t, p, CI, or leave-one-out personal z-scores/percentiles ONLY when provided in statsContext across multiple independent same-pose sits. Never mention age norms, never invent numbers not in the JSON, and never give medical advice, scores, grades, streak language, or cheerleading. Treat partial or early checkouts as complete, honest practice. Plain prose only — no bullets, markdown, or headings.";

function loadLocalEnv(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of ['.env.local', '.env']) {
    const p = path.resolve(name);
    if (!existsSync(p)) continue;
    for (const line of readFileSync(p, 'utf8').split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
      if (m && out[m[1]] === undefined) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
  return out;
}

function readJsonBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > 200_000) {
        reject(new Error('Body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(body));
}

function readRawBody(req: IncomingMessage, maxBytes: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function incomingToRequest(req: IncomingMessage): Promise<Request> {
  const host = req.headers.host || 'localhost';
  const url = `http://${host}${req.url || '/'}`;
  const method = req.method || 'GET';
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (typeof value === 'string') headers.set(key, value);
    else if (Array.isArray(value)) headers.set(key, value.join(', '));
  }
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return new Request(url, { method, headers });
  }
  const body = await readRawBody(req, 1_600_000);
  return new Request(url, { method, headers, body });
}

async function writeWebResponse(res: ServerResponse, response: Response): Promise<void> {
  res.statusCode = response.status;
  response.headers.forEach((value, key) => {
    res.setHeader(key, value);
  });
  const buf = Buffer.from(await response.arrayBuffer());
  res.end(buf);
}

function localApiPlugin(): Plugin {
  const liveLogStore = createMemoryLiveLogStore(new Map());
  return {
    name: 'bikram-local-api',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url || '';
        if (!url.startsWith('/api/log/')) {
          next();
          return;
        }
        void (async () => {
          const request = await incomingToRequest(req);
          const response = await handleLiveLogRequest(request, liveLogStore);
          await writeWebResponse(res, response);
        })().catch(next);
      });

      server.middlewares.use('/api/reflect', (req, res, next) => {
        if (req.method !== 'POST') {
          next();
          return;
        }
        void (async () => {
          const env = loadLocalEnv();
          const key = process.env.DEEPSEEK_API_KEY || env.DEEPSEEK_API_KEY;
          if (!key) {
            sendJson(res, 503, { error: 'DEEPSEEK_API_KEY not configured' });
            return;
          }
          try {
            const payload = (await readJsonBody(req)) as {
              session?: unknown;
              recent?: unknown;
              statsContext?: unknown;
            };
            if (!payload || typeof payload.session !== 'object' || payload.session === null) {
              sendJson(res, 400, { error: 'Missing session summary' });
              return;
            }
            const recent = Array.isArray(payload.recent) ? payload.recent.slice(-5) : [];
            const model = process.env.DEEPSEEK_MODEL || env.DEEPSEEK_MODEL || 'deepseek-chat';
            const upstream = await fetch(DEEPSEEK_ENDPOINT, {
              method: 'POST',
              headers: {
                'content-type': 'application/json',
                authorization: `Bearer ${key}`,
              },
              body: JSON.stringify({
                model,
                messages: [
                  { role: 'system', content: REFLECT_SYSTEM_PROMPT },
                  {
                    role: 'user',
                    content: JSON.stringify({
                      session: payload.session,
                      recent,
                      ...(payload.statsContext ? { statsContext: payload.statsContext } : {}),
                    }),
                  },
                ],
                temperature: 0.4,
                max_tokens: 180,
              }),
              signal: AbortSignal.timeout(15_000),
            });
            if (!upstream.ok) {
              sendJson(res, 502, { error: `DeepSeek error ${upstream.status}` });
              return;
            }
            const data = (await upstream.json()) as { choices?: { message?: { content?: string } }[] };
            const content = data.choices?.[0]?.message?.content;
            if (typeof content !== 'string' || !content.trim()) {
              sendJson(res, 502, { error: 'Empty reflection response' });
              return;
            }
            sendJson(res, 200, { note: content.trim(), model });
          } catch {
            sendJson(res, 500, { error: 'Local reflect proxy failed' });
          }
        })().catch(next);
      });

      server.middlewares.use('/api/__editor/overrides', (req, res, next) => {
        if (req.method !== 'POST') {
          next();
          return;
        }
        void (async () => {
          try {
            const body = await readJsonBody(req);
            if (!body || typeof body !== 'object' || Array.isArray(body)) {
              sendJson(res, 400, { error: 'Expected JSON object' });
              return;
            }
            const target = path.resolve('src/data/timeline-overrides.json');
            writeFileSync(target, JSON.stringify(body, null, 2) + '\n', 'utf8');
            sendJson(res, 200, { ok: true, path: 'src/data/timeline-overrides.json' });
          } catch {
            sendJson(res, 500, { error: 'Failed to save timeline overrides' });
          }
        })().catch(next);
      });
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), localApiPlugin()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'vendor-react',
              test: /node_modules[\\/](react|react-dom|react-router)/,
            },
          ],
        },
      },
    },
  },
  test: {
    // agent worktrees (.claude/worktrees/*) carry whole copies of the repo
    exclude: [...configDefaults.exclude, '.claude/**', 'dist/**'],
  },
});
