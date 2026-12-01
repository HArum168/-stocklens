'use client';
import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/components/Providers';

export default function ChatBubble() {
  const { t, lang } = useApp();
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState([]); // {role:'user'|'assistant', content, sql?, rows?}
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const bodyRef = useRef(null);

  useEffect(() => { if (bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight; }, [msgs, open, busy]);

  async function send(q) {
    const question = (q ?? text).trim();
    if (!question || busy) return;
    const next = [...msgs, { role: 'user', content: question }];
    setMsgs(next); setText(''); setBusy(true);
    try {
      const { data } = await supabase.auth.getSession();
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token || ''}` },
        body: JSON.stringify({ lang, messages: next.map(({ role, content }) => ({ role, content })) }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error([res.status, j.error, j.detail].filter(Boolean).join(' | '));
      setMsgs([...next, { role: 'assistant', content: j.answer, sql: j.sql, rows: j.rows }]);
    } catch (e) {
      setMsgs([...next, { role: 'assistant', content: `${t('chatError')}\n[${String(e.message || e).slice(0, 400)}]` }]);
    }
    setBusy(false);
  }

  if (!open) return <button className="chat-fab" onClick={() => setOpen(true)} aria-label={t('chat')}>💬</button>;

  return (
    <div className="chat-panel">
      <div className="chat-head">
        <span>💬 {t('chat')}</span>
        <button className="btn ghost small" onClick={() => setOpen(false)}>✕</button>
      </div>
      <div className="chat-body" ref={bodyRef}>
        <div className="msg bot">{t('chatHello')}</div>
        {msgs.map((m, i) => {
          const cols = m.rows?.[0] ? Object.keys(m.rows[0]) : [];
          return (
            <div key={i} className={`msg ${m.role === 'user' ? 'user' : 'bot'}`}>
              {m.content}
              {m.sql?.length > 0 && (
                <details><summary>{t('showSql')}</summary><pre>{m.sql.join('\n')}</pre></details>
              )}
              {cols.length > 0 && (
                <div className="tbl-wrap">
                  <table className="tbl">
                    <thead><tr>{cols.map((c) => <th key={c}>{c}</th>)}</tr></thead>
                    <tbody>{m.rows.map((r, k) => <tr key={k}>{cols.map((c) => <td key={c}>{r[c] == null ? '' : String(r[c])}</td>)}</tr>)}</tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })}
        {busy && <div className="msg bot muted">{t('thinking')}</div>}
      </div>
      {msgs.length === 0 && (
        <div className="examples">
          {['ex1', 'ex2', 'ex3'].map((k) => <button key={k} className="btn ghost small" onClick={() => send(t(k))}>{t(k)}</button>)}
        </div>
      )}
      <form className="chat-foot" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder={t('chatPlaceholder')} maxLength={500} />
        <button className="btn" disabled={busy}>{t('send')}</button>
      </form>
    </div>
  );
}
