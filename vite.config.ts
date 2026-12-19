import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import { configDefaults } from 'vitest/config';
import react from '@vitejs/plugin-react';

const DEEPSEEK_ENDPOINT = 'https://api.deepseek.com/chat/completions';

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

function localApiPlugin(): Plugin {
  return {
    name: 'bikram-local-api',
    configureServer(server) {
      server.middlewares.use('/api/remedial', (req, res, next) => {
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
            const payload = (await readJsonBody(req)) as { messages?: unknown };
            if (!Array.isArray(payload?.messages) || payload.messages.length === 0) {
              sendJson(res, 400, { error: 'Invalid messages payload' });
              return;
            }
            const upstream = await fetch(DEEPSEEK_ENDPOINT, {
              method: 'POST',
              headers: {
                'content-type': 'application/json',
                authorization: `Bearer ${key}`,
              },
              body: JSON.stringify({
                model: process.env.DEEPSEEK_MODEL || env.DEEPSEEK_MODEL || 'deepseek-chat',
                messages: payload.messages,
                temperature: 0.5,
                max_tokens: 900,
                response_format: { type: 'json_object' },
              }),
            });
            if (!upstream.ok) {
              sendJson(res, 502, { error: `DeepSeek error ${upstream.status}` });
              return;
            }
            const data = (await upstream.json()) as { choices?: { message?: { content?: string } }[] };
            const content = data.choices?.[0]?.message?.content;
            if (typeof content !== 'string' || !content.trim()) {
              sendJson(res, 502, { error: 'Empty response' });
              return;
            }
            sendJson(res, 200, { content });
          } catch {
            sendJson(res, 500, { error: 'Local remedial proxy failed' });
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
  test: {
    // agent worktrees (.claude/worktrees/*) carry whole copies of the repo
    exclude: [...configDefaults.exclude, '.claude/**', 'dist/**'],
  },
});
