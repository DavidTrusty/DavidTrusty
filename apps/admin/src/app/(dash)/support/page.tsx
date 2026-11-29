'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useCan } from '@/components/me';
import { Card, Empty, ErrorState, Notice, PageHeader, RoleHint, Skeleton, StatusBadge } from '@/components/ui';
import { ApiError, api, useApi } from '@/lib/client';
import { dateTime, humanize } from '@/lib/format';
import { rolesFor } from '@/lib/roles';
import type { Ticket } from '@/lib/types';

const STATUSES = ['open', 'in_progress', 'resolved', 'closed'] as const;

export default function SupportPage() {
  const canReply = useCan('ticket.reply');
  const { data, error, loading, reload } = useApi<{ tickets: Ticket[] }>('tickets');
  const [selected, setSelected] = useState<string | null>(null);
  const current = data?.tickets.find((t) => t.id === selected) ?? data?.tickets[0] ?? null;
  return (
    <>
      <PageHeader title="Support" subtitle="Customer support tickets. Replies are sent to the customer in the app." actions={<RoleHint allowed={canReply} needs={rolesFor('ticket.reply')} />} />
      {loading ? <div className="card"><Skeleton rows={6} /></div> : null}
      {error ? <div className="card"><ErrorState error={error} onRetry={reload} /></div> : null}
      {data && data.tickets.length === 0 ? <div className="card"><Empty title="No support tickets">Tickets customers open from the app appear here.</Empty></div> : null}
      {data && data.tickets.length > 0 ? (
        <div className="support">
          <Card title="Tickets" aside={`${data.tickets.length}`} flush>
            <ul className="ticket-list">
              {data.tickets.map((t) => (
                <li key={t.id}>
                  <button className={`ticket-item${current?.id === t.id ? ' active' : ''}`} onClick={() => setSelected(t.id)} aria-current={current?.id === t.id}>
                    <div className="row gap-s" style={{ justifyContent: 'space-between' }}><span className="cell-main">{t.subject}</span><StatusBadge status={t.status} /></div>
                    <div className="sub muted small">{t.userName} · {humanize(t.category)} · {dateTime(t.updatedAt)}</div>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
          {current ? <Thread key={current.id} t={current} canReply={canReply} reload={reload} /> : null}
        </div>
      ) : null}
    </>
  );
}

function Thread({ t, canReply, reload }: { t: Ticket; canReply: boolean; reload: () => void }) {
  const [message, setMessage] = useState('');
  const [status, setStatus] = useState<(typeof STATUSES)[number]>('in_progress');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function send() {
    const m = message.trim();
    if (!m || busy) return;
    setBusy(true); setErr(null);
    try {
      await api(`tickets/${t.id}/reply`, { method: 'POST', body: { message: m, status } });
      setMessage('');
      reload();
    } catch (e) { setErr(e instanceof ApiError ? e.message : 'Reply failed.'); }
    finally { setBusy(false); }
  }
  return (
    <Card title={t.subject} aside={<><StatusBadge status={t.status} /><span>{t.userName}</span>{t.paymentId ? <Link href={`/transactions/${t.paymentId}`}>{t.paymentReference ?? 'Payment'}</Link> : null}</>}>
      <div className="thread" aria-label="Conversation">
        {t.messages.length === 0 ? <p className="muted">No messages yet.</p> : null}
        {t.messages.map((m, i) => (
          <div key={i} className={`msg ${m.authorType === 'admin' ? 'admin' : ''}`}>
            <div className="msg-meta">{m.authorType === 'admin' ? 'Support' : t.userName} · {dateTime(m.createdAt)}</div>
            {m.body}
          </div>
        ))}
      </div>
      <div className="stack" style={{ marginTop: 16, gap: 10 }}>
        <label className="field">
          <span className="field-label">Reply</span>
          <textarea rows={3} maxLength={2000} value={message} disabled={!canReply} onChange={(e) => setMessage(e.target.value)} placeholder={canReply ? 'Write a reply to the customer…' : 'Your role cannot reply to tickets.'} />
        </label>
        {err ? <Notice tone="error">{err}</Notice> : null}
        <div className="row gap-m" style={{ justifyContent: 'flex-end' }}>
          <label className="row gap-s"><span className="muted small">Set ticket status to</span>
            <select value={status} disabled={!canReply} onChange={(e) => setStatus(e.target.value as (typeof STATUSES)[number])}>{STATUSES.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}</select>
          </label>
          <button className="btn btn-primary" disabled={!canReply || busy || !message.trim()} onClick={send}>{busy ? 'Sending…' : 'Send reply'}</button>
        </div>
        <p className="muted small">The ticket status is changed together with a reply; the API has no status-only update.</p>
      </div>
    </Card>
  );
}
