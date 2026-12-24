import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { POST } from '@/app/api/plan/route';
import { findSpot } from '@/lib/providers/spots';
import { cleanItems, keepSpots, planSlots, sameName, savePlan, withSpots } from '@/lib/plan';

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
  it('matches map names, but not lookalikes', () => {
    expect(sameName('Großer Garten', 'Grosser Garten')).toBe(true);
    expect(sameName('Zwinger Palace', 'Zwinger')).toBe(true);
    expect(sameName('Zwinger', 'Aparthotel am Zwinger')).toBe(false);
    expect(sameName('Döhlen Forest Loop', 'Döhlener Straße')).toBe(false);
    expect(sameName('Kraków', 'Krakow')).toBe(true);
    expect(sameName('', 'x')).toBe(false);
  });
  it('takes only real numbers as spots', () => {
    const a = { when: 'x', title: 'A', text: '' };
    expect(withSpots([a], [{ title: 'A', lat: 1, lon: 2 }])[0]).toMatchObject({ lat: 1, lon: 2 });
    expect(withSpots([a], [{ title: 'A', lost: true }])[0].lost).toBe(true);
    expect(withSpots([a], [{ title: 'A', lat: '1' }])[0]).toEqual(a);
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
  it('offers only ideas that are on the map', async () => {
    vi.stubEnv('GROQ_API_KEY', 'test');
    const stops = [{ when: SLOTS[0], title: 'Fake Loop', text: 'x', map: 'Fake Loop' }, { when: SLOTS[0], title: 'Big Garden', text: 'x', map: 'Großer Garten' }];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (String(url).includes('groq')
      ? Response.json({ choices: [{ message: { content: JSON.stringify({ stops }) } }] })
      : Response.json([{ type: 'PLACE', name: 'Großer Garten', lat: 51.04, lon: 13.76 }, { type: 'PLACE', name: 'Fake Loop', lat: 10, lon: 10 }]))));
    const r = await call({ place: 'Dresden', slots: SLOTS, act: 'more', title: 'Zwinger', when: SLOTS[0], lat: 51.05, lon: 13.74 });
    expect((await r.json()).items).toEqual([{ when: SLOTS[0], title: 'Big Garden', text: 'x', lat: 51.04, lon: 13.76 }]);
  });
  it('reports an unusable answer as an error', async () => {
    vi.stubEnv('GROQ_API_KEY', 'test');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', reply([]));
    expect((await call({ place: 'Dresden', slots: SLOTS })).status).toBe(502);
  });
});

describe('finding a spot', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const near = { lat: 51.34, lon: 12.37 };
  const hits = (list: object[]) => vi.stubGlobal('fetch', vi.fn(async () => Response.json(list)));
  it('prefers the place itself to a shop named after it', async () => {
    hits([{ type: 'PLACE', name: 'Galata art', category: 'carpet_14', lat: 51.34, lon: 12.37 }, { type: 'PLACE', name: 'Galata', category: 'quarter', lat: 51.36, lon: 12.37 }]);
    expect(await findSpot('Galata', 'Leipzig', near)).toEqual({ lat: 51.36, lon: 12.37 });
  });
  it('does not take another town’s market square', async () => {
    hits([{ type: 'PLACE', name: 'Marktplatz', category: 'square', lat: 51.38, lon: 12.5 }]);
    expect(await findSpot('Marktplatz', 'Leipzig', near)).toBeNull();
  });
  it('only looks far away for trips out of town', async () => {
    hits([{ type: 'PLACE', name: 'Giardini Pubblici', category: 'park', lat: 51.34, lon: 13.2 }]);
    expect(await findSpot('Giardini Pubblici', 'Leipzig', near)).toBeNull();
    expect(await findSpot('Giardini Pubblici', 'Leipzig', near, true)).toEqual({ lat: 51.34, lon: 13.2 });
  });
  it('picks the town itself for a trip, not a closer café named after it', async () => {
    hits([{ type: 'PLACE', name: 'Quiosque Sintra', category: 'cafe_16', lat: 51.39, lon: 12.37 }, { type: 'PLACE', name: 'Sintra', category: 'town', lat: 51.34, lon: 12.7 }]);
    expect(await findSpot('Sintra', 'Leipzig', near, true)).toEqual({ lat: 51.34, lon: 12.7 });
  });
  it('takes the town for a day trip, not a street or a stop in this town named after it', async () => {
    hits([{ type: 'ADDRESS', name: 'Orvieto', category: '', lat: 51.42, lon: 12.37 }, { type: 'STOP', name: 'Orvieto', category: '', lat: 51.345, lon: 12.375 }, { type: 'PLACE', name: 'Orvieto', category: 'town', lat: 51.34, lon: 12.9 }]);
    expect(await findSpot('Orvieto', 'Leipzig', near, true, 8)).toEqual({ lat: 51.34, lon: 12.9 });
  });
  it('says it could not ask when the service is down', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 500 })));
    expect(await findSpot('Somewhere', 'Leipzig', near)).toBeUndefined();
  });
});
