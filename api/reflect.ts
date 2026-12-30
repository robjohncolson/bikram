const DEEPSEEK_ENDPOINT = 'https://api.deepseek.com/chat/completions';
const MAX_BODY_CHARS = 24_000;

const SYSTEM_PROMPT =
  "You are a quiet, observant yoga and pranayama teacher writing a brief field note for a practitioner who just finished a session. Write 2 to 3 calm, concrete sentences in second person ('you'). Ground every observation strictly in the numbers provided (duration, heart rate, settling delta, HRV RMSSD, RSA/coherence, breath rate, nostril balance, breath pauses, or shifts compared with recent sessions). Never invent metrics not present in the JSON. Never give medical advice, diagnoses, scores, grades, streak language, targets, or cheerleading. Treat partial or early checkouts as complete, honest practice. Plain prose only — no bullet points, markdown, or headings.";

export async function POST(request: Request): Promise<Response> {
  const key = process.env.DEEPSEEK_API_KEY;
  if (!key) {
    return Response.json({ error: 'DEEPSEEK_API_KEY not configured' }, { status: 503 });
  }

  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    return Response.json({ error: 'Could not read request body' }, { status: 400 });
  }
  if (!rawText || rawText.length > MAX_BODY_CHARS) {
    return Response.json({ error: 'Invalid request body size' }, { status: 400 });
  }

  let payload: { session?: unknown; recent?: unknown };
  try {
    payload = JSON.parse(rawText) as { session?: unknown; recent?: unknown };
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  if (!payload || typeof payload.session !== 'object' || payload.session === null) {
    return Response.json({ error: 'Missing session summary' }, { status: 400 });
  }
  const recent = Array.isArray(payload.recent) ? payload.recent.slice(-5) : [];
  const model = process.env.DEEPSEEK_MODEL || 'deepseek-chat';

  try {
    const upstream = await fetch(DEEPSEEK_ENDPOINT, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          {
            role: 'user',
            content: JSON.stringify({ session: payload.session, recent }),
          },
        ],
        temperature: 0.4,
        max_tokens: 180,
      }),
      signal: AbortSignal.timeout(15_000),
    });

    if (!upstream.ok) {
      console.error('api/reflect error: upstream status', upstream.status);
      return Response.json({ error: `DeepSeek error ${upstream.status}` }, { status: 502 });
    }

    const data = (await upstream.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = data.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) {
      console.error('api/reflect error: empty response content');
      return Response.json({ error: 'Empty reflection response' }, { status: 502 });
    }

    return Response.json({ note: content.trim(), model });
  } catch (err) {
    const isTimeout = err instanceof DOMException && err.name === 'TimeoutError';
    console.error('api/reflect error:', err);
    return Response.json(
      { error: isTimeout ? 'Reflection timed out' : 'Reflection request failed' },
      { status: isTimeout ? 504 : 502 },
    );
  }
}
