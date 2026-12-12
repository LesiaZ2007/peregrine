import { describe, expect, it } from 'vitest';
import { InputError, cleanSpec, trustedToday } from '@/lib/validate';

const TODAY = '2026-11-01';
const origin = { label: 'Madrid', lat: 40.4, lon: -3.7, cc: 'ES', airports: ['MAD'] };

describe('input validation', () => {
  it('accepts a normal spec and clamps numbers', () => {
    const s = cleanSpec({ origins: [origin], travellers: 99, limit: 9999, maxLegHours: -4, when: { kind: 'weekends', nightsMax: 500 } }, TODAY);
    expect(s.travellers).toBe(9);
    expect(s.limit).toBe(100);
    expect(s.maxLegHours).toBe(0);
    expect(s.when.nightsMax).toBe(30);
  });
  it('rejects impossible dates and bad ranges', () => {
    const w = (when: object) => () => cleanSpec({ origins: [origin], when: { kind: 'window', ...when } }, TODAY);
    expect(w({ from: '2026-02-31', to: '2026-12-01' })).toThrow(InputError);
    expect(w({ from: '2026-10-01', to: '2026-10-20' })).toThrow(/over/);
    expect(cleanSpec({ origins: [origin], when: { kind: 'window', from: '2026-10-01', to: '2026-12-01' } }, TODAY).when.from).toBe(TODAY);
    expect(w({ from: '2026-11-02', to: '2028-01-01' })).toThrow(InputError);
    expect(w({ from: '2026-12-05', to: '2026-12-01' })).toThrow(/before/);
    expect(w({ from: '2026-11-02', to: '2026-12-01' })).not.toThrow();
  });
  it('caps home bases', () => {
    expect(() => cleanSpec({ origins: Array.from({ length: 11 }, () => origin) }, TODAY)).toThrow(InputError);
  });
  it('trusts the client date only within a day of UTC', () => {
    const utc = new Date('2026-11-01T12:00:00Z');
    expect(trustedToday('2026-10-31', utc)).toBe('2026-10-31');
    expect(trustedToday('2026-10-20', utc)).toBe('2026-11-01');
    expect(trustedToday('nonsense', utc)).toBe('2026-11-01');
  });
});
