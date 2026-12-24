// Calls to Groq's free tier (OpenAI-compatible API), shared by the chat and the planner. Key: GROQ_API_KEY.
import 'server-only';
import { NextResponse } from 'next/server';
import { retryAfterSeconds } from './retryAfter';

const URL = 'https://api.groq.com/openai/v1/chat/completions';
// Groq's free tier allows ~8k tokens a minute per model, counting the prompt plus the reply allowance,
// so every request is kept small, and a busy model hands over to the next one (each has its own allowance).
const MODELS = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'];
/** wait this long at most for the per-minute allowance to refill before giving up */
const MAX_WAIT_S = 20;

export class RateLimited extends Error {
  constructor(public waitS: number) { super('rate_limited'); }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type ApiMsg = { role: string; content?: string | null; tool_calls?: { id: string; function: { name: string; arguments: string } }[]; tool_call_id?: string; name?: string };
export type Completion = { choices?: { message?: ApiMsg }[]; error?: { message?: string } };

/** One model call. A rate-limited model hands over to the next; if all are busy, wait briefly once. */
export async function complete(key: string, messages: ApiMsg[], replyTokens: number, extra: object = {}): Promise<Completion> {
  let shortest = Infinity;
  for (let attempt = 0; attempt < 2; attempt++) {
    for (const model of MODELS) {
      const res = await fetch(URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model, temperature: 0.3, max_completion_tokens: replyTokens, reasoning_effort: 'low', reasoning_format: 'hidden', messages, ...extra,
        }),
        signal: AbortSignal.timeout(60_000),
      });
      const j = (await res.json().catch(() => ({}))) as Completion;
      if (res.ok) return j;
      const message = j.error?.message ?? `Groq ${res.status}`;
      if (res.status !== 429) throw new Error(message);
      shortest = Math.min(shortest, retryAfterSeconds(res.headers.get('retry-after'), message));
    }
    if (attempt === 0 && shortest <= MAX_WAIT_S) await sleep(shortest * 1000 + 250);
    else break;
  }
  throw new RateLimited(shortest);
}

/** What to tell the browser when a call failed. Groq's own error text can include account details, so it stays in the server log. */
export function failed(e: unknown, who: string): NextResponse {
  if (e instanceof RateLimited) {
    const s = Math.ceil(e.waitS);
    return NextResponse.json(
      { error: 'rate_limited', retryAfter: s, message: `${who} is busy: the free AI plan only allows so much per minute. Try again in about ${s < 60 ? `${s} seconds` : `${Math.ceil(s / 60)} minutes`}.` },
      { status: 429, headers: { 'retry-after': String(s) } },
    );
  }
  console.error(`${who} upstream error:`, (e as Error).message);
  return NextResponse.json({ error: 'upstream', message: `${who} couldn’t answer just now. Try again in a moment.` }, { status: 502 });
}
