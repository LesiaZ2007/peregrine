import { ideasByMonth } from '@/lib/ideas';
import CompareView from '@/components/CompareView';

export const metadata = { title: 'Compare · Peregrine' };

export default function ComparePage() {
  return <CompareView ideas={ideasByMonth()} />;
}
