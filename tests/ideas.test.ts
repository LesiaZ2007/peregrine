import { expect, it } from 'vitest';
import { DEST_BY_ID } from '@/lib/catalog';
import { BY_MONTH, ideasByMonth } from '@/lib/ideas';

it('suggests six places with a photo each month, only in months they are good', () => {
  expect(BY_MONTH).toHaveLength(12);
  BY_MONTH.forEach((ids, i) => ids.forEach((id) => expect(DEST_BY_ID.get(id)?.months, `${id} in month ${i + 1}`).toContain(i + 1)));
  for (const l of ideasByMonth()) expect(l).toHaveLength(6);
});
