const DEEPSEEK_ENDPOINT = 'https://api.deepseek.com/chat/completions';
const MAX_BODY_CHARS = 24_000;

const TECHNICAL_SYSTEM_PROMPT =
  "You are a quiet, perceptive yoga and pranayama teacher writing a brief field note for a practitioner who also teaches statistics. Write 2 to 3 calm, concrete sentences in second person ('you'). Lead with what actually happened in plain English while staying strictly faithful to each metric's plainMeaning — never contradict it (for example, if plainMeaning calls a small RSA swing modest coupling, never claim the heart began riding the breath wave). Within-session HR drift is descriptive only: never claim statistical significance or quote a p-value for a single sit's HR trace. Cite t, p, CI, or leave-one-out personal z-scores/percentiles ONLY when provided in statsContext across multiple independent same-pose sits. Never mention age norms, never invent numbers not in the JSON, and never give medical advice, scores, grades, streak language, or cheerleading. Treat partial or early checkouts as complete, honest practice. Plain prose only — no bullets, markdown, or headings.";

const PLAIN_SYSTEM_PROMPT =
  "You are a warm, encouraging everyday yoga and breathing coach writing for a beginner or family member trying the app. Write 2 to 3 short, friendly plain-English sentences in second person ('you'). Start by clearly telling them how the session went in everyday terms (for example, a strong calming session, a good steady rhythm, solid effort and quick recovery, or a gentle warm-up). Never use statistical or technical jargon — do NOT mention z-scores, p-values, t-tests, R², RSA, RMSSD, coherence, or standard deviations. Translate any heart-rate or breath numbers into simple human meaning, give one gentle practical tip for next time, never invent numbers not in the JSON, and never give medical advice. Treat early checkouts kindly as honest practice. Plain prose only — no bullets, markdown, or headings.";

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

  let payload: { session?: unknown; recent?: unknown; statsContext?: unknown; style?: unknown };
  try {
    payload = JSON.parse(rawText) as {
      session?: unknown;
      recent?: unknown;
      statsContext?: unknown;
      style?: unknown;
    };
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  if (!payload || typeof payload.session !== 'object' || payload.session === null) {
    return Response.json({ error: 'Missing session summary' }, { status: 400 });
  }
  const recent = Array.isArray(payload.recent) ? payload.recent.slice(-5) : [];
  const model = process.env.DEEPSEEK_MODEL || 'deepseek-chat';
  const systemPrompt = payload.style === 'plain' ? PLAIN_SYSTEM_PROMPT : TECHNICAL_SYSTEM_PROMPT;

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
          { role: 'system', content: systemPrompt },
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
