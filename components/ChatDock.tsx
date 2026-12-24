'use client';
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { DEFAULT_SPEC } from '@/lib/spec';
import { K, useStored } from '@/lib/store';
import { useDialogFocus } from '@/lib/useDialogFocus';
import type { SearchSpec } from '@/lib/types';
import MiniMarkdown from './MiniMarkdown';

/** The server refuses messages longer than this. */
const MAX_CONTENT = 4000;

interface Msg { role: 'user' | 'assistant'; content: string; patch?: Partial<SearchSpec> | null; used?: string[] }
const EMPTY: Msg[] = [];

/** Lets a page ask a question for you ("Plan my weekend in Porto"). */
export interface ChatRef { ask: (text: string) => void }

/** Floating assistant. `context` is rebuilt by each page from what's on screen. */
export default function ChatDock({ context, prompts, onApply, open: openProp, onOpenChange, ref }: {
  ref?: Ref<ChatRef>;
  context: () => string; prompts: string[]; onApply?: (patch: Partial<SearchSpec>) => void;
  /** optional: let the page open and close it  */
  open?: boolean; onOpenChange?: (open: boolean) => void;
}) {
  const [openSelf, setOpenSelf] = useState(false);
  const open = openProp ?? openSelf;
  const setOpen = (v: boolean) => { setOpenSelf(v); onOpenChange?.(v); };
  const [msgs, setMsgs] = useStored<Msg[]>('pg:chat', EMPTY);
  const [spec] = useStored<SearchSpec>(K.spec, DEFAULT_SPEC);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(0);
  const [notice, setNotice] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLElement>(null);
  // a floating dock, not a modal: focus goes in and comes back, but Tab is not trapped
  useDialogFocus(box, { fallback: '.chat-fab', active: open, trap: false });

  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [msgs, open, busy]);

  async function ask(text: string) {
    const content = text.trim();
    if (!content || busy) return;
    if (content.length > MAX_CONTENT) {
      setNotice(`That message is ${content.length - MAX_CONTENT} characters too long. Please shorten it to ${MAX_CONTENT} or fewer.`);
      return;
    }
    setNotice('');
    const next = [...msgs, { role: 'user' as const, content }].slice(-30);
    setMsgs(next);
    setQ('');
    setBusy(true);
    try {
      const send = () => fetch('/api/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ // long old answers (tables, charts) are cut so a long history never makes the server refuse a new turn
        messages: next.map(({ role, content: c }) => ({ role, content: c.slice(0, MAX_CONTENT) })), context: context(), spec }),
      });
      let r = await send();
      let j = await r.json();
      // the free AI plan refills every minute: wait it out once, counting down, then ask again
      if (r.status === 429 && typeof j.retryAfter === 'number' && j.retryAfter <= 60) {
        for (let s = Math.ceil(j.retryAfter); s > 0; s--) {
          setWaiting(s);
          await new Promise((ok) => setTimeout(ok, 1000));
        }
        setWaiting(0);
        r = await send();
        j = await r.json();
      }
      setMsgs([...next, { role: 'assistant', content: r.ok ? j.reply || '(no answer)' : j.message ?? 'Something went wrong.', patch: r.ok ? j.patch : null, used: r.ok ? j.used : undefined }]);
    } catch {
      setMsgs([...next, { role: 'assistant', content: 'Could not reach the assistant.' }]);
    } finally {
      setBusy(false);
    }
  }

  useImperativeHandle(ref, () => ({ ask: (text) => { setOpen(true); void ask(text); } }));

  if (!open) {
    return (
      <button className="chat-fab" onClick={() => setOpen(true)} aria-label="Ask Peregrine">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 4h14v9H8l-4 3v-3H3Z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /></svg>
        Ask
      </button>
    );
  }
  return (
    <section className="chat" aria-label="Trip assistant" tabIndex={-1} ref={box}>
      <header>
        <b>Ask Peregrine</b>
        <span className="muted">compares what’s on screen</span>
        <button className="btn small ghost" onClick={() => setMsgs([])} title="Clear the conversation">Clear</button>
        <button className="btn small" onClick={() => setOpen(false)}>Close</button>
      </header>
      <div className="chat-log" role="log" aria-live="polite" aria-relevant="additions">
        {!msgs.length && (
          <div className="chat-empty">
            <p>Ask about your results, stars or compare list. For example:</p>
            <div className="chat-prompts">
              {prompts.map((p) => <button key={p} className="tag" onClick={() => ask(p)}>{p}</button>)}
            </div>
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={`chat-msg ${m.role}`}>
            {m.used?.length ? <div className="chat-used">{m.used.join(' · ')}</div> : null}
            {m.role === 'assistant' ? <MiniMarkdown text={m.content} /> : <p>{m.content}</p>}
            {m.patch && (
              <div className="chat-patch">
                <code>{JSON.stringify(m.patch)}</code>
                {onApply ? (
                  <button className="btn small primary" onClick={() => onApply(m.patch!)}>Apply these settings</button>
                ) : (
                  <span className="muted">Open the planner to apply settings.</span>
                )}
              </div>
            )}
          </div>
        ))}
        {busy && (
          <div className="chat-msg assistant muted">
            {waiting > 0 ? `The free AI plan is busy for a moment. Trying again in ${waiting} s…` : 'Looking things up…'}
          </div>
        )}
        <div ref={end} />
      </div>
      <form className="chat-in" onSubmit={(e) => { e.preventDefault(); ask(q); }}>
        <input className="input" value={q} onChange={(e) => { setQ(e.target.value); if (notice) setNotice(''); }} placeholder="Which is better value, Porto or Seville?" aria-label="Message" />
        <button className="btn primary" disabled={busy || !q.trim()}>Send</button>
      </form>
      {notice && <p className="chat-foot" role="alert">{notice}</p>}
      <p className="chat-foot muted">Answers come from an AI model (free Groq tier) reading your results. Check prices before booking.</p>
    </section>
  );
}
