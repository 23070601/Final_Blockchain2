import { useEffect, useRef, useState } from 'react';
import { shortHash } from './format';
import { useI18n } from './i18n';

export const Icon = ({ name, fill, className = '' }) => <span aria-hidden="true" className={`icon ${fill ? 'icon-fill' : ''} ${className}`}>{name}</span>;

const BTN = {
  primary: 'bg-primary text-on-primary hover:bg-primary-hover border-primary',
  accent: 'bg-accent text-white hover:brightness-95 border-accent',
  secondary: 'bg-surface text-on-surface border-border-strong hover:bg-surface-subtle',
  danger: 'bg-state-deleted text-white border-state-deleted hover:brightness-95',
  dangerOutline: 'bg-surface text-state-deleted-text border-state-deleted hover:bg-state-deleted-bg',
  success: 'bg-status-approved text-white border-status-approved hover:brightness-95',
  ghost: 'bg-transparent text-on-surface-muted border-transparent hover:bg-surface-subtle'
};
export function Button({ variant = 'secondary', icon, loading, disabled, children, className = '', size = 'md', title, ...rest }) {
  const pad = size === 'sm' ? 'px-3 py-1.5 text-[13px]' : 'px-4 py-2.5 text-sm';
  return (
    <button type="button" title={title} disabled={disabled || loading} {...rest}
      className={`inline-flex items-center justify-center gap-2 rounded-md border font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${pad} ${BTN[variant]} ${className}`}>
      {loading ? <span className="icon spin">progress_activity</span> : icon && <Icon name={icon} className="!text-[18px]" />}
      {children}
    </button>
  );
}

export const Card = ({ title, subtitle, action, children, className = '', pad = true }) => (
  <section className={`bg-surface border border-border rounded-lg ${className}`}>
    {(title || action) && (
      <header className="flex items-center justify-between gap-3 px-5 pt-4 pb-3 border-b border-border">
        <div>
          <h2 className="text-[15px] font-semibold text-on-surface">{title}</h2>
          {subtitle && <p className="text-xs text-on-surface-muted mt-0.5">{subtitle}</p>}
        </div>
        {action}
      </header>
    )}
    <div className={pad ? 'p-5' : ''}>{children}</div>
  </section>
);

export const PageHeader = ({ title, subtitle, actions }) => (
  <div className="flex items-start justify-between gap-4 mb-6">
    <div>
      <h1 className="text-[26px] leading-9 font-bold tracking-tight text-on-surface">{title}</h1>
      {subtitle && <p className="text-on-surface-muted mt-1">{subtitle}</p>}
    </div>
    <div className="flex items-center gap-2 shrink-0">{actions}</div>
  </div>
);

/* ---------- Tags (always icon + text, never colour alone) ---------- */
const TAGS = {
  UNCHANGED: ['Unchanged', 'check_circle', 'bg-state-unchanged-bg text-state-unchanged'],
  MODIFIED: ['Modified', 'edit_note', 'bg-state-modified-bg text-state-modified-text'],
  TIMESTOMPED: ['Timestomped', 'schedule', 'bg-state-timestomped-bg text-state-timestomped-text'],
  ADDED: ['Added', 'add_circle', 'bg-state-added-bg text-state-added-text'],
  DELETED: ['Deleted', 'delete', 'bg-state-deleted-bg text-state-deleted-text'],
  LOW: ['Low', 'arrow_downward', 'bg-state-unchanged-bg text-state-unchanged'],
  MEDIUM: ['Medium', 'remove', 'bg-status-medium-bg text-status-medium-text'],
  HIGH: ['High', 'priority_high', 'bg-state-modified-bg text-state-modified-text'],
  CRITICAL: ['Critical', 'gpp_maybe', 'bg-status-critical text-white'],
  DRAFT: ['Draft', 'edit', 'bg-state-unchanged-bg text-state-unchanged'],
  PROPOSED: ['Awaiting approval', 'hourglass_top', 'bg-status-warning-bg text-status-warning-text'],
  APPROVED: ['Approved', 'verified', 'bg-status-approved-bg text-status-approved-text'],
  REJECTED: ['Rejected', 'cancel', 'bg-state-deleted-bg text-state-deleted-text'],
  SUPERSEDED: ['Superseded', 'history', 'bg-state-unchanged-bg text-state-unchanged'],
  OPEN: ['Open', 'error', 'bg-state-deleted-bg text-state-deleted-text'],
  ACKNOWLEDGED: ['Acknowledged', 'visibility', 'bg-status-warning-bg text-status-warning-text'],
  RESOLVED: ['Resolved', 'build_circle', 'bg-state-added-bg text-state-added-text'],
  CLOSED: ['Closed', 'task_alt', 'bg-status-approved-bg text-status-approved-text'],
  CLEAN: ['Clean', 'verified_user', 'bg-status-approved-bg text-status-approved-text'],
  TAMPERED: ['Tampering detected', 'gpp_bad', 'bg-state-deleted-bg text-state-deleted-text'],
  INTACT: ['Intact', 'verified_user', 'bg-status-approved-bg text-status-approved-text'],
  NO_BASELINE: ['No baseline', 'help', 'bg-state-unchanged-bg text-state-unchanged'],
  NOT_SCANNED: ['Not scanned yet', 'help', 'bg-state-unchanged-bg text-state-unchanged'],
  VALID: ['Valid', 'check_circle', 'bg-status-approved-bg text-status-approved-text']
};
export function Tag({ kind, label, small }) {
  const { tagLabel } = useI18n();
  const [, icon, cls] = TAGS[kind] || [kind, 'label', 'bg-state-unchanged-bg text-state-unchanged'];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full font-medium whitespace-nowrap ${small ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'} ${cls}`}>
      <Icon name={icon} fill className="!text-[14px]" />{label || tagLabel(kind)}
    </span>
  );
}
export const STATE_DOT = { UNCHANGED: 'bg-state-unchanged', MODIFIED: 'bg-state-modified', TIMESTOMPED: 'bg-state-timestomped', ADDED: 'bg-state-added', DELETED: 'bg-state-deleted' };
export const STATE_LABEL = { UNCHANGED: 'Unchanged', MODIFIED: 'Modified', TIMESTOMPED: 'Timestomped', ADDED: 'Added', DELETED: 'Deleted' };

/* ---------- Hash / id display ---------- */
export function Mono({ children, className = '', nowrap, ...rest }) {
  return <span {...rest} className={`font-mono text-[12.5px] ${nowrap ? 'whitespace-nowrap' : 'break-all'} ${className}`}>{children}</span>;
}
export function CopyValue({ value, short, label }) {
  const { t } = useI18n();
  const [ok, setOk] = useState(false);
  if (!value) return <span className="text-on-surface-muted">—</span>;
  return (
    <span className="inline-flex items-center gap-1.5 max-w-full">
      <Mono title={value}>{short ? shortHash(value, short, 6) : value}</Mono>
      <button type="button" aria-label={t('common.copy', { label: label || t('common.value') })} className="text-on-surface-muted hover:text-primary shrink-0"
        onClick={() => { navigator.clipboard?.writeText(value); setOk(true); setTimeout(() => setOk(false), 1200); }}>
        <Icon name={ok ? 'check' : 'content_copy'} className="!text-[15px]" />
      </button>
    </span>
  );
}

/* ---------- Layout helpers ---------- */
export const Spinner = ({ label }) => {
  const { t } = useI18n();
  return <div className="flex items-center justify-center gap-2 py-16 text-on-surface-muted"><span className="icon spin">progress_activity</span>{label || t('common.loading')}</div>;
};
export const EmptyState = ({ icon = 'inbox', title, children, action }) => (
  <div className="flex flex-col items-center text-center py-14 px-6">
    <div className="w-14 h-14 rounded-full bg-surface-subtle border border-border flex items-center justify-center mb-4"><Icon name={icon} className="!text-[28px] text-on-surface-muted" /></div>
    <h3 className="font-semibold text-on-surface">{title}</h3>
    {children && <p className="text-on-surface-muted mt-1 max-w-md">{children}</p>}
    {action && <div className="mt-4">{action}</div>}
  </div>
);
export const ErrorBox = ({ error, onRetry }) => {
  const { t, errText } = useI18n();
  return (
    <div role="alert" className="flex items-start gap-3 rounded-lg border border-state-deleted bg-state-deleted-bg text-state-deleted-text px-4 py-3">
      <Icon name="error" fill />
      <div className="flex-1"><div className="font-semibold">{t('common.errorTitle')}</div><div className="text-sm">{errText(error)}{error?.details?.rawMessage && error.details.rawMessage !== errText(error) ? ` (${error.details.rawMessage})` : ''}</div></div>
      {onRetry && <Button size="sm" onClick={onRetry}>{t('common.retry')}</Button>}
    </div>
  );
};
export const Alert = ({ tone = 'info', icon, title, children }) => {
  const c = { info: 'border-primary/30 bg-primary-container text-primary', warn: 'border-status-warning/40 bg-status-warning-bg text-status-warning-text', danger: 'border-state-deleted/40 bg-state-deleted-bg text-state-deleted-text', ok: 'border-status-approved/30 bg-status-approved-bg text-status-approved-text' }[tone];
  return (
    <div className={`flex items-start gap-3 rounded-lg border px-4 py-3 ${c}`}>
      <Icon name={icon || { info: 'info', warn: 'warning', danger: 'gpp_maybe', ok: 'check_circle' }[tone]} fill />
      <div className="text-sm">{title && <div className="font-semibold">{title}</div>}{children}</div>
    </div>
  );
};
export const Stat = ({ label, value, icon, tone = 'primary', hint }) => {
  const t = { primary: 'bg-primary-container text-primary', danger: 'bg-state-deleted-bg text-state-deleted', warn: 'bg-status-warning-bg text-status-warning', ok: 'bg-status-approved-bg text-status-approved', accent: 'bg-accent-container text-accent-text' }[tone];
  return (
    <div className="bg-surface border border-border rounded-lg p-5 flex items-center gap-4">
      <div className={`w-11 h-11 rounded-lg flex items-center justify-center ${t}`}><Icon name={icon} fill /></div>
      <div><div className="text-[28px] leading-8 font-bold text-on-surface">{value}</div><div className="text-[13px] text-on-surface-muted">{label}</div>{hint && <div className="text-xs text-on-surface-muted">{hint}</div>}</div>
    </div>
  );
};
export const KV = ({ label, children, className = '' }) => (
  <div className={className}><dt className="text-xs text-on-surface-muted mb-0.5">{label}</dt><dd className="text-sm text-on-surface break-words">{children ?? '—'}</dd></div>
);

/* ---------- Forms ---------- */
const field = 'w-full rounded-md border border-border-strong bg-surface px-3 py-2.5 text-sm text-on-surface placeholder:text-on-surface-muted/70 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:bg-surface-subtle';
export const Field = ({ label, hint, error, children, required }) => (
  <label className="block">
    <span className="block text-[13px] font-medium text-on-surface mb-1.5">{label}{required && <span className="text-state-deleted"> *</span>}</span>
    {children}
    {hint && !error && <span className="block text-xs text-on-surface-muted mt-1">{hint}</span>}
    {error && <span className="block text-xs text-state-deleted-text mt-1">{error}</span>}
  </label>
);
export const Input = (p) => <input {...p} className={`${field} ${p.className || ''}`} />;
export const Select = ({ children, ...p }) => <select {...p} className={`${field} ${p.className || ''}`}>{children}</select>;
export const Textarea = (p) => <textarea rows={3} {...p} className={`${field} ${p.className || ''}`} />;
export function Switch({ checked, onChange, label, disabled }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${checked ? 'bg-accent' : 'bg-border-strong'}`}>
      <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-[22px]' : 'translate-x-0.5'}`} />
    </button>
  );
}
export function Tabs({ tabs, value, onChange }) {
  return (
    <div role="tablist" className="flex gap-1 border-b border-border">
      {tabs.map((t) => (
        <button key={t.value} role="tab" aria-selected={value === t.value} onClick={() => onChange(t.value)}
          className={`px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors ${value === t.value ? 'border-primary text-primary' : 'border-transparent text-on-surface-muted hover:text-on-surface'}`}>
          {t.label}{t.count !== undefined && <span className={`ml-2 rounded-full px-2 py-0.5 text-xs ${value === t.value ? 'bg-primary-container text-primary' : 'bg-state-unchanged-bg text-on-surface-muted'}`}>{t.count}</span>}
        </button>
      ))}
    </div>
  );
}
export function Pagination({ total, limit, offset, onChange }) {
  const { t } = useI18n();
  if (total <= limit) return null;
  const page = Math.floor(offset / limit), pages = Math.ceil(total / limit);
  return (
    <div className="flex items-center justify-between px-5 py-3 border-t border-border text-sm text-on-surface-muted">
      <span>{t('common.showing', { from: offset + 1, to: Math.min(total, offset + limit), total })}</span>
      <div className="flex gap-2">
        <Button size="sm" disabled={page === 0} onClick={() => onChange((page - 1) * limit)} icon="chevron_left">{t('common.previous')}</Button>
        <Button size="sm" disabled={page >= pages - 1} onClick={() => onChange((page + 1) * limit)}>{t('common.next')}<Icon name="chevron_right" className="!text-[18px]" /></Button>
      </div>
    </div>
  );
}

/* ---------- Overlays ---------- */
function useEscape(onClose) {
  useEffect(() => {
    const on = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [onClose]);
}
export function Modal({ title, onClose, children, footer, width = 'max-w-lg' }) {
  const { t } = useI18n();
  useEscape(onClose);
  const ref = useRef(null);
  useEffect(() => { ref.current?.focus(); }, []);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className={`relative w-full ${width} bg-surface rounded-lg shadow-2xl slide-in focus:outline-none`}>
        <header className="flex items-center justify-between px-6 py-4 border-b border-border"><h2 className="text-lg font-semibold">{title}</h2>
          <button aria-label={t('common.close')} onClick={onClose} className="text-on-surface-muted hover:text-on-surface"><Icon name="close" /></button></header>
        <div className="px-6 py-5">{children}</div>
        {footer && <footer className="flex justify-end gap-2 px-6 py-4 border-t border-border bg-surface-subtle rounded-b-lg">{footer}</footer>}
      </div>
    </div>
  );
}
export function Drawer({ title, onClose, children, footer, width = 'w-[460px]' }) {
  const { t } = useI18n();
  useEscape(onClose);
  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 bg-black/30" onClick={onClose} />
      <aside role="dialog" aria-modal="true" aria-label={title} className={`absolute right-0 top-0 h-full ${width} max-w-full bg-surface shadow-2xl flex flex-col slide-in`}>
        <header className="flex items-center justify-between px-6 h-16 border-b border-border shrink-0"><h2 className="text-lg font-semibold">{title}</h2>
          <button aria-label={t('common.close')} onClick={onClose} className="text-on-surface-muted hover:text-on-surface"><Icon name="close" /></button></header>
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer && <footer className="flex justify-end gap-2 px-6 py-4 border-t border-border bg-surface-subtle shrink-0">{footer}</footer>}
      </aside>
    </div>
  );
}
export function Confirm({ title, children, confirmLabel, variant = 'primary', busy, onConfirm, onClose }) {
  const { t } = useI18n();
  return (
    <Modal title={title} onClose={onClose} footer={<><Button onClick={onClose}>{t('common.cancel')}</Button><Button variant={variant} loading={busy} onClick={onConfirm}>{confirmLabel || t('common.confirm')}</Button></>}>
      <div className="text-sm text-on-surface">{children}</div>
    </Modal>
  );
}

export function Steps({ steps, current }) {
  return (
    <ol className="flex items-start w-full">
      {steps.map((s, i) => {
        const done = i < current, active = i === current;
        return (
          <li key={s.label} className="flex-1 relative">
            {i > 0 && <div className={`absolute top-4 -left-1/2 w-full h-0.5 ${i <= current ? 'bg-accent' : 'bg-border'}`} />}
            <div className="relative flex flex-col items-center text-center">
              <div className={`w-8 h-8 rounded-full flex items-center justify-center border-2 z-10 ${done ? 'bg-accent border-accent text-white' : active ? 'bg-surface border-primary text-primary' : 'bg-surface border-border-strong text-on-surface-muted'}`}>
                {done ? <Icon name="check" className="!text-[18px]" /> : <span className="text-xs font-semibold">{i + 1}</span>}
              </div>
              <div className={`mt-2 text-[13px] font-medium ${active ? 'text-primary' : done ? 'text-on-surface' : 'text-on-surface-muted'}`}>{s.label}</div>
              {s.sub && <div className="text-xs text-on-surface-muted mt-0.5 px-2">{s.sub}</div>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function JsonView({ value }) {
  return <pre className="bg-[#0f172a] text-[#e2e8f0] rounded-md p-4 text-xs leading-5 overflow-auto max-h-72 font-mono">{JSON.stringify(value, null, 2)}</pre>;
}
