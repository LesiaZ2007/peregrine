// Per-IP rate limiting through a Workers Rate Limiting binding (RATE_LIMITER in wrangler.jsonc).
// Where the binding doesn't exist (Vercel, local dev) nothing is limited.
import 'server-only';
import { NextResponse } from 'next/server';

interface Limiter { limit(opts: { key: string }): Promise<{ success: boolean }> }

async function limiter(): Promise<Limiter | null> {
  try {
    const { getCloudflareContext } = await import('@opennextjs/cloudflare');
    const env = getCloudflareContext().env as { RATE_LIMITER?: Limiter };
    return env.RATE_LIMITER ?? null;
  } catch {
    return null;
  }
}

function clientIp(req: Request): string {
  return req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
}

/** Returns a 429 response when this client is over the limit, else null. */
export async function rateLimited(req: Request, scope: string): Promise<NextResponse | null> {
  const l = await limiter();
  if (!l) return null;
  try {
    const { success } = await l.limit({ key: `${scope}:${clientIp(req)}` });
    if (success) return null;
  } catch {
    return null;
  }
  return NextResponse.json(
    { error: 'rate_limited', retryAfter: 60, message: 'Easy there. That is a lot of searches in a short time. Please wait a minute and try again.' },
    { status: 429, headers: { 'retry-after': '60' } },
  );
}
