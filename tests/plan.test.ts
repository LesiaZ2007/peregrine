import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { POST } from '@/app/api/plan/route';
import { cleanItems, keepSpots, planSlots, savePlan } from '@/lib/plan';

const SLOTS = ['Friday evening', 'Saturday morning'];

describe('plan slots', () => {
  it('covers only the parts of the day you are there', () => {
    // Friday 8 Jan 2027: arrive 16:00, leave Sunday 16:00
    expect(planSlots('2027-01-08', 16, 64)).toEqual(['Friday evening', 'Saturday morning', 'Saturday afternoon', 'Saturday evening', 'Sunday morning', 'Sunday afternoon']);
  });
  it('always leaves something to plan', () => {
    expect(planSlots('2027-01-08', 11, 12)).toEqual(['Friday afternoon']);
  });
});

describe('plan checks', () => {
  it('drops unknown slots, repeats and broken stops, and sorts by day', () => {
    const got = cleanItems([
      { when: 'Saturday morning', title: 'Market', text: 'Go.' }, { when: 'Monday morning', title: 'Late', text: '' },
      { when: 'Friday evening', title: 'Old Town', text: 'Walk.' }, { when: 'Friday evening', title: 'market', text: '' }, null, { when: 'Friday evening' },
    ], SLOTS);
    expect(got.map((s) => s.title)).toEqual(['Old Town', 'Market']);
    expect(cleanItems('nope', SLOTS)).toEqual([]);
  });
  it('keeps map spots for stops that stayed', () => {
    const got = keepSpots([{ when: 'a', title: 'market', text: '' }, { when: 'a', title: 'New', text: '' }], [{ when: 'a', title: 'Market', text: '', lat: 1, lon: 2 }]);
    expect(got[0]).toMatchObject({ lat: 1, lon: 2 });
    expect(got[1].lat).toBeUndefined();
  });
  it('saves, clears and drops the oldest', () => {
    let all = {};
    for (let i = 0; i < 45; i++) all = savePlan(all, `k${i}`, [], `2027-01-01T00:00:${String(i).padStart(2, '0')}Z`);
    expect(Object.keys(all)).toHaveLength(40);
    expect(all).not.toHaveProperty('k0');
    expect(savePlan(all, 'k44', null)).not.toHaveProperty('k44');
  });
});

describe('plan route', () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
  const call = (body: unknown) => POST(new Request('http://x/api/plan', { method: 'POST', body: JSON.stringify(body) }));
  const reply = (stops: unknown) => vi.fn(async () => Response.json({ choices: [{ message: { content: JSON.stringify({ stops }) } }] }));

  it('says so when there is no key, and refuses bad requests', async () => {
    vi.stubEnv('GROQ_API_KEY', '');
    expect((await call({})).status).toBe(503);
    vi.stubEnv('GROQ_API_KEY', 'test');
    expect((await call({ place: 'Dresden', slots: ['Someday'] })).status).toBe(400);
    expect((await call({ place: 'Dresden', slots: SLOTS, act: 'more' })).status).toBe(400);
  });
  it('returns new ideas only, for the slot asked about', async () => {
    vi.stubEnv('GROQ_API_KEY', 'test');
    vi.stubGlobal('fetch', reply([{ when: SLOTS[0], title: 'Old Town', text: 'x' }, { when: SLOTS[0], title: 'River walk', text: 'x' }, { when: SLOTS[1], title: 'Zoo', text: 'x' }]));
    const r = await call({ place: 'Dresden', slots: SLOTS, act: 'more', title: 'Old Town', when: SLOTS[0], items: [{ when: SLOTS[0], title: 'Old Town', text: 'x' }] });
    expect((await r.json()).items.map((s: { title: string }) => s.title)).toEqual(['River walk']);
  });
  it('reports an unusable answer as an error', async () => {
    vi.stubEnv('GROQ_API_KEY', 'test');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', reply([]));
    expect((await call({ place: 'Dresden', slots: SLOTS })).status).toBe(502);
  });
});
