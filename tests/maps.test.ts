import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DESTINATIONS } from '@/lib/data/destinations';
import { MAP_IDS } from '@/lib/data/guideIds';

describe('street maps', () => {
  it('has a file for every listed place, and lists every file', () => {
    const files = readdirSync('public/guides').filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
    expect(files.sort()).toEqual([...MAP_IDS].sort());
  });

  it('is centered on the place it belongs to', () => {
    for (const id of MAP_IDS) {
      const d = DESTINATIONS.find((x) => x.id === id);
      expect(d, id).toBeDefined();
      const file = `public/guides/${id}.json`;
      expect(existsSync(file), file).toBe(true);
      const [lat, lon, km] = JSON.parse(readFileSync(file, 'utf8')).c;
      const off = Math.hypot((lat - d!.lat) * 111.2, (lon - d!.lon) * 111.2 * Math.cos((lat * Math.PI) / 180));
      expect(off, `${id} is ${off.toFixed(1)} km off`).toBeLessThan(Math.max(3, km));
    }
  });
});
