/**
 * Vercel Serverless Function: POST /api/remedial
 * Proxies post-class remedial evaluations to DeepSeek using the server-side
 * DEEPSEEK_API_KEY env var. Returns 503 if no key is configured so the client
 * cleanly falls back to deterministic muscle-matching.
 */
const ENDPOINT = 'https://api.deepseek.com/chat/completions';

interface ReqLike {
  method?: string;
  body?: unknown;
}

interface ResLike {
  status(code: number): ResLike;
  json(body: unknown): void;
  setHeader(name: string, value: string): void;
}

function isValidMessages(messages: unknown): messages is { role: 'system' | 'user'; content: string }[] {
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > 6) return false;
  let totalChars = 0;
  for (const m of messages) {
    if (!m || typeof m !== 'object') return false;
    const msg = m as { role?: unknown; content?: unknown };
    if ((msg.role !== 'system' && msg.role !== 'user') || typeof msg.content !== 'string') return false;
    totalChars += msg.content.length;
  }
  return totalChars <= 30_000;
}

export default async function handler(req: ReqLike, res: ResLike) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const key = process.env.DEEPSEEK_API_KEY;
  if (!key) {
    res.status(503).json({ error: 'DEEPSEEK_API_KEY not configured' });
    return;
  }

  const payload =
    typeof req.body === 'string'
      ? (() => {
          try {
            return JSON.parse(req.body);
          } catch {
            return null;
          }
        })()
      : req.body;

  const messages = payload && typeof payload === 'object' ? (payload as { messages?: unknown }).messages : undefined;
  if (!isValidMessages(messages)) {
    res.status(400).json({ error: 'Invalid messages payload' });
    return;
  }

  try {
    const upstream = await fetch(ENDPOINT, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model: process.env.DEEPSEEK_MODEL || 'deepseek-chat',
        messages,
        temperature: 0.5,
        max_tokens: 900,
        response_format: { type: 'json_object' },
      }),
    });

    if (!upstream.ok) {
      res.status(502).json({ error: `Upstream DeepSeek error (${upstream.status})` });
      return;
    }

    const data = (await upstream.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = data.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) {
      res.status(502).json({ error: 'Empty DeepSeek response' });
      return;
    }

    res.status(200).json({ content });
  } catch {
    res.status(502).json({ error: 'Failed to contact DeepSeek' });
  }
}
