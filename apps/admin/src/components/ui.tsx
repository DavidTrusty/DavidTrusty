'use client';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { ApiError } from '@/lib/client';
import { humanize, statusTone, type Tone } from '@/lib/format';

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="page-header">
      <div>
        <h1>{title}</h1>
        {subtitle ? <p className="muted">{subtitle}</p> : null}
      </div>
      {actions ? <div className="page-actions">{actions}</div> : null}
    </header>
  );
}

export function Card({ title, aside, children, flush, className, testId }: { title?: ReactNode; aside?: ReactNode; children: ReactNode; flush?: boolean; className?: string; testId?: string }) {
  return (
    <section className={`card${className ? ` ${className}` : ''}`} data-testid={testId}>
      {title || aside ? (
        <div className="card-head">
          {title ? <h2>{title}</h2> : <span />}
          {aside ? <div className="card-aside">{aside}</div> : null}
        </div>
      ) : null}
      <div className={flush ? 'card-body flush' : 'card-body'}>{children}</div>
    </section>
  );
}

export function Badge({ tone, children, title }: { tone: Tone; children: ReactNode; title?: string }) {
  return <span className={`badge tone-${tone}`} title={title}><span className="badge-dot" aria-hidden="true" />{children}</span>;
}
export function StatusBadge({ status }: { status: string }) {
  return <Badge tone={statusTone(status)}>{humanize(status)}</Badge>;
}
export function SimTag() {
  return <span className="tag-sim" title="Simulated payment: no issuer was contacted and no money moved." data-testid="simulated-tag">SIMULATED</span>;
}

export function Skeleton({ rows = 5, height = 16 }: { rows?: number; height?: number }) {
  return (
    <div className="skeleton-wrap" aria-busy="true" aria-label="Loading" data-testid="loading">
      {Array.from({ length: rows }, (_, i) => <div key={i} className="skeleton" style={{ height, width: `${92 - ((i * 13) % 35)}%` }} />)}
    </div>
  );
}

export function ErrorState({ error, onRetry, forbiddenHint }: { error: ApiError; onRetry?: () => void; forbiddenHint?: string }) {
  if (error.status === 403) {
    return (
      <div className="state" data-testid="forbidden-state">
        <div className="state-icon" aria-hidden="true">🔒</div>
        <h3>You don’t have access to this</h3>
        <p className="muted">{forbiddenHint ?? 'Your role does not permit this view. Ask an administrator if you need access.'}</p>
      </div>
    );
  }
  return (
    <div className="state state-error" role="alert" data-testid="error-state">
      <h3>Couldn’t load this data</h3>
      <p className="muted">{error.message} <span className="mono">({error.code})</span></p>
      {onRetry ? <button className="btn" onClick={onRetry}>Try again</button> : null}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="state" data-testid="empty-state">
      <h3>{title}</h3>
      {children ? <p className="muted">{children}</p> : null}
    </div>
  );
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'ok' | 'error'; children: ReactNode }) {
  return <div className={`notice notice-${tone}`} role={tone === 'error' ? 'alert' : 'status'}>{children}</div>;
}

export function Pagination({ offset, limit, total, count, onChange }: { offset: number; limit: number; total?: number; count: number; onChange: (offset: number) => void }) {
  const from = count === 0 ? 0 : offset + 1;
  const to = offset + count;
  const hasNext = total !== undefined ? to < total : count === limit;
  return (
    <div className="pagination">
      <span className="muted">{count === 0 ? 'No results' : `Showing ${from}–${to}${total !== undefined ? ` of ${total}` : ''}`}</span>
      <div className="row gap-s">
        <button className="btn btn-s" disabled={offset === 0} onClick={() => onChange(Math.max(0, offset - limit))}>Previous</button>
        <button className="btn btn-s" disabled={!hasNext} onClick={() => onChange(offset + limit)}>Next</button>
      </div>
    </div>
  );
}

export function Dialog({ open, title, onClose, children, footer }: { open: boolean; title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className="dialog" aria-labelledby={id} onClose={onClose} onCancel={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      {open ? (
        <div className="dialog-inner">
          <h2 id={id}>{title}</h2>
          <div className="dialog-body">{children}</div>
          {footer ? <div className="dialog-foot">{footer}</div> : null}
        </div>
      ) : null}
    </dialog>
  );
}

/**
 * A confirm dialog for an operational action that needs a typed reason/note.
 * `onConfirm` should throw (ApiError) on failure; the message is shown inline.
 */
export function ReasonDialog({ open, title, description, label = 'Reason', minLength = 5, maxLength = 300, confirmLabel, danger, onClose, onConfirm, optional }: {
  open: boolean; title: string; description?: ReactNode; label?: string; minLength?: number; maxLength?: number; confirmLabel: string; danger?: boolean; optional?: boolean;
  onClose: () => void; onConfirm: (reason: string) => Promise<void>;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (open) { setReason(''); setErr(null); setBusy(false); } }, [open]);
  const trimmed = reason.trim();
  const valid = optional ? trimmed.length <= maxLength : trimmed.length >= minLength && trimmed.length <= maxLength;
  const id = useId();
  async function go() {
    if (!valid || busy) return;
    setBusy(true); setErr(null);
    try { await onConfirm(trimmed); onClose(); }
    catch (e) { setErr(e instanceof Error ? e.message : 'The action failed.'); }
    finally { setBusy(false); }
  }
  return (
    <Dialog open={open} title={title} onClose={() => { if (!busy) onClose(); }}
      footer={<>
        <button className="btn" onClick={onClose} disabled={busy}>Cancel</button>
        <button className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={go} disabled={!valid || busy} data-testid="confirm-action">{busy ? 'Working…' : confirmLabel}</button>
      </>}>
      {description ? <div className="dialog-desc">{description}</div> : null}
      <label className="field" htmlFor={id}>
        <span className="field-label">{label}{optional ? ' (optional)' : ''}</span>
        <textarea id={id} rows={3} value={reason} maxLength={maxLength} onChange={(e) => setReason(e.target.value)} placeholder={optional ? '' : `At least ${minLength} characters`} />
        <span className="field-help">{optional ? 'Recorded in the audit log.' : `Required, ${minLength}–${maxLength} characters. Recorded in the audit log.`}</span>
      </label>
      {err ? <Notice tone="error">{err}</Notice> : null}
    </Dialog>
  );
}

export function KV({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="kv">
      {rows.map(([k, v]) => (
        <div key={k} className="kv-row"><dt>{k}</dt><dd>{v ?? '—'}</dd></div>
      ))}
    </dl>
  );
}

export function RoleHint({ allowed, needs }: { allowed: boolean; needs: string }) {
  if (allowed) return null;
  return <span className="muted small" data-testid="role-hint">Read-only for your role — requires {needs}.</span>;
}
