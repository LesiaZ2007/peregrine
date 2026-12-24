import { describe, expect, it } from 'vitest';
import { firstLine, isPhoto, matchPage, pickOutings, pickSights, rescued, shortKind, shortName, starterPlan } from '@/lib/wiki';

const town = { name: 'Prague', lat: 50.0865, lon: 14.415 };
let id = 0;
const page = (title: string, description: string, lat = 50.087, lon = 14.42, src = 'https://x/500px-a.jpg') =>
  ({ pageid: ++id, index: id, title, description, thumbnail: { source: src }, coordinates: [{ lat, lon }] });

describe('sights from Wikipedia', () => {
  it('keeps places to see and leaves out events, offices and the town itself', () => {
    const got = pickSights([
      page('Prague', 'Capital and largest city of the Czech Republic'), page('Prague Castle', 'Historic building in the Czech Republic'),
      page('2023 Prague shootings', 'Mass murder in the Czech Republic'), page('Battle of Prague (1648)', '1648 battle near the Charles Bridge'),
      page('Charles University', 'Oldest and largest university in the Czech Republic'), page('Charles Bridge', 'Medieval stone arch bridge across the Vltava river in Prague, Czechia'),
      page('Vienna State Opera', 'Opera house in Vienna'), page('Flag tower', 'Tower in Prague', 50, 14, 'https://x/a.svg.png'),
    ], town);
    expect(got.map((s) => s.name)).toEqual(['Prague Castle', 'Charles Bridge', 'Vienna State Opera']);
    expect(got[1].text).toBe('Medieval stone arch bridge across the Vltava river.');
  });
  it('does not fill the list with churches', () => {
    expect(pickSights(Array.from({ length: 9 }, (_, i) => page(`Church ${i}`, 'Church in Prague, Czech Republic')), town)).toHaveLength(3);
  });
  it('shortens names and descriptions', () => {
    expect(shortName('St. Peter’s Church, Riga', 'Riga')).toBe('St. Peter’s Church');
    expect(shortName('National Theatre (Prague)', 'Prague')).toBe('National Theatre');
    expect(shortKind('Neighborhood of Prague, Czechia', 'Prague')).toBe('Neighborhood.');
    expect(shortKind('Art museum', 'Prague')).toBe('Art museum.');
  });
});

describe('photos', () => {
  it('leaves out maps, logos and drawings', () => {
    expect(isPhoto('https://upload.wikimedia.org/a/Rialto_Bridge.jpg/500px-Rialto_Bridge.jpg')).toBe(true);
    for (const f of ['Dorsoduro.png', 'x.svg/500px-x.svg.png', 'Venice_map.jpg', 'Museum-logo.jpg']) expect(isPhoto(`https://upload.wikimedia.org/a/${f}`), f).toBe(false);
  });
});

describe('sights without a short description', () => {
  it('keeps the ones whose name says what they are', () => {
    const page = (pageid: number, title: string, description?: string) => ({ pageid, title, index: pageid, description, thumbnail: { source: 'https://upload.wikimedia.org/a.jpg' }, coordinates: [{ lat: 40.66, lon: 16.6 }] });
    const got = pickSights([page(1, 'Sassi di Matera', 'UNESCO World Heritage Site in Basilicata, Italy'), page(2, 'Castello Tramontano'), page(3, 'Someone Else')], { name: 'Matera', lat: 40.67, lon: 16.6 });
    expect(got.map((s) => s.name)).toEqual(['Sassi di Matera', 'Castello Tramontano']);
  });
});

describe('first lines', () => {
  it('starts at what the place is', () => {
    expect(firstLine("The Doge's Palace (Italian: Palazzo Ducale) is a palace built in Venetian Gothic style, and one of the main landmarks of Venice.")).toBe('A palace built in Venetian Gothic style, and one of the main landmarks of Venice.');
    expect(firstLine('Something happened here.')).toBeNull();
  });
  it('ends long ones at a natural break', () => {
    const t = firstLine(`X is a square ${'in the old town '.repeat(6)}, and ${'more words '.repeat(12)}`)!;
    expect(t.length).toBeLessThan(132);
    expect(t).toMatch(/town\s?\.$/);
  });
  it('keeps a description that would end mid-sentence', () => {
    expect(shortKind('Enclosed bay in which the city of Venice, Italy is situated', 'Venice')).toBe('Enclosed bay in which the city of Venice, Italy is situated.');
  });
});

describe('starter plan', () => {
  const sights = pickSights([page('Old Museum', 'Museum in Prague'), page('Main Square', 'Square in Prague'), page('Big Castle', 'Castle in Prague')], town);
  it('puts places that never shut in the evening', () => {
    const got = starterPlan(sights, ['Friday evening', 'Saturday morning', 'Saturday afternoon'], town);
    expect(got[0]).toMatchObject({ when: 'Friday evening', title: 'Main Square' });
    expect(new Set(got.map((s) => s.title)).size).toBe(3);
  });
  it('spreads a short list over a long stay', () => {
    expect(starterPlan(sights, ['a morning', 'b morning', 'c morning', 'd morning', 'e morning', 'f morning'], town).map((s) => s.when)).toEqual(['a morning', 'c morning', 'e morning']);
  });
});

describe('a photo for a stop', () => {
  const reply = (p: ReturnType<typeof page>, from?: string) => ({ query: { pages: [p], redirects: from ? [{ from, to: p.title }] : [] } });
  it('follows local names to the article', () => {
    const s = { when: '', title: 'Staroměstské náměstí', text: '', lat: 50.0875, lon: 14.421 };
    expect(matchPage(s, town, reply(page('Old Town Square', 'Historic square'), 'Staroměstské náměstí'))?.title).toBe('Old Town Square');
  });
  it('refuses a namesake somewhere else', () => {
    const s = { when: '', title: 'Rialto', text: '' };
    expect(matchPage({ ...s, lat: 50.08, lon: 14.42 }, town, reply(page('Rialto', 'Area in Venice', 45.43, 12.33)))).toBeNull();
    expect(matchPage(s, town, reply(page('Rialto', 'Area in Venice', 45.43, 12.33)))).toBeNull();
  });
  it('pins a stop the map missed, but not from the photo of a neighbor', () => {
    const s = { when: '', title: 'A', text: '', lost: true };
    expect(rescued(s, { src: '', page: '', lat: 1, lon: 2 })).toMatchObject({ lat: 1, lon: 2, lost: undefined });
    expect(rescued(s, { src: '', page: '', beside: 'B' })).toBe(s);
  });
});

describe('pickOutings', () => {
  it('keeps towns and sights out of town, with a photo', () => {
    const l = pickOutings([
      page('Karlštejn', 'Market town in Central Bohemia', 49.939, 14.188),
      page('Smíchov', 'District of Prague', 49.99, 14.2),
      page('Old Town, Prague', 'Medieval town', 50.087, 14.42),
      page('Kladno', 'City in the Czech Republic', 50.147, 14.103, 'https://x/500px-coat_of_arms.svg.png'),
      page('Battle of White Mountain', 'Battle near a village', 49.95, 14.2),
      page('Vienna', 'Capital city', 48.2, 16.37),
    ], town);
    expect(l.map((s) => s.name)).toEqual(['Karlštejn']);
  });
});
