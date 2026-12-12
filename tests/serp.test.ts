import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

let searches = 0;
let accountLeft: number | 'down' = 200;

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-01T00:00:00Z'));
  process.env.SERPAPI_KEY = 'test-key';
  searches = 0;
  accountLeft = 200;
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (String(url).includes('account.json')) {
      if (accountLeft === 'down') throw new Error('offline');
      return new Response(JSON.stringify({ plan_searches_left: accountLeft, searches_per_month: 250 }));
    }
    searches++;
    return new Response(JSON.stringify({ destinations: [] }));
  }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('SerpApi cache and quota', () => {
  it('expires entries 24h after the real fetch, even when they were read in between', async () => {
    const { explore } = await import('@/lib/providers/serp');
    await explore('MAD', '2026-11-20', '2026-11-22');
    expect(searches).toBe(1);
    vi.setSystemTime(Date.now() + 20 * 3_600_000);
    expect((await explore('MAD', '2026-11-20', '2026-11-22')).cached).toBe(true);
    vi.setSystemTime(Date.now() + 5 * 3_600_000); // 25h after the fetch, 5h after the last read
    expect((await explore('MAD', '2026-11-20', '2026-11-22')).cached).toBe(false);
    expect(searches).toBe(2);
  });

  it('makes no search below the reserve, or when the allowance is unknown', async () => {
    accountLeft = 10;
    let mod = await import('@/lib/providers/serp');
    await expect(mod.explore('MAD', '2026-11-20', '2026-11-22')).rejects.toThrow(/reserve/);
    vi.resetModules();
    accountLeft = 'down';
    mod = await import('@/lib/providers/serp');
    await expect(mod.explore('MAD', '2026-11-20', '2026-11-22')).rejects.toThrow(/reserve/);
    expect(searches).toBe(0);
  });
});
