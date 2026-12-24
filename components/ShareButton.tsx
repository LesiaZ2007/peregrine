'use client';
import { useEffect, useRef, useState } from 'react';

interface Props {
  /** makes the link; asked only when pressed */
  link: () => string | Promise<string>;
  /** what the phone's share sheet calls it */
  title: string;
  /** what the link gives away, in a few words */
  tells?: string;
  className?: string;
  label?: string;
}

/** Shares a link: the phone's own share sheet on touch screens, the clipboard elsewhere. */
export default function ShareButton({ link, title, tells, className, label = 'Share' }: Props) {
  const [said, setSaid] = useState<{ copied: boolean; url?: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const say = (s: { copied: boolean; url?: string }) => {
    setSaid(s);
    clearTimeout(timer.current);
    if (s.copied) timer.current = setTimeout(() => setSaid(null), 5000);
  };
  async function share() {
    let url = '';
    try {
      url = await link();
      if (navigator.share && window.matchMedia('(pointer: coarse)').matches) {
        await navigator.share({ title, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      say({ copied: true });
    } catch (e) {
      if ((e as Error).name === 'AbortError') return; // they closed the share sheet
      say({ copied: false, url });
    }
  }
  return (
    <>
      <button type="button" className={className} onClick={() => void share()}>{label}</button>
      {said && (
        <span className="share-said" role="status">
          {said.copied ? <span><b>Link copied.</b> {tells}</span> : said.url ? <>
            <span><b>Copy this link.</b> {tells}</span>
            <input className="input" readOnly value={said.url} aria-label="Link to share" onFocus={(e) => e.target.select()} />
          </> : <span><b>That didn’t work.</b> Try again.</span>}
          {!said.copied && <button type="button" className="btn lt" onClick={() => setSaid(null)}>Close</button>}
        </span>
      )}
    </>
  );
}
