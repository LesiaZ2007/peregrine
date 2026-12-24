import Link from 'next/link';
import { Mark } from '@/components/icons';

export const metadata = {
  title: 'Page not found · Peregrine',
};

/** Custom 404. */
export default function NotFound() {
  return (
    <div className="page" style={{ minHeight: 'calc(100dvh - 54px)', alignContent: 'center', maxWidth: 640 }}>
      <div className="empty" style={{ display: 'grid', gap: 16, justifyItems: 'center', padding: '48px 28px', background: 'var(--paper-2)' }}>
        <Mark className="brand-mark" />
        <h1 style={{ fontSize: '1.85rem', margin: 0 }}>This page isn’t on the map</h1>
        <p className="muted" style={{ margin: 0, maxWidth: '42ch', lineHeight: 1.55 }}>
          The link may be old or mistyped. Plan a trip from your home town, or look at a weekend demo from Prague.
        </p>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center', marginTop: 6 }}>
          <Link href="/" className="btn primary">
            Open planner
          </Link>
          <Link href="/demo" className="btn">
            Try Prague demo
          </Link>
          <a href="https://lastivka.dev/guide/peregrine/" className="btn ghost" rel="noopener">
            Back to Lastivka ↗
          </a>
        </div>
      </div>
    </div>
  );
}
